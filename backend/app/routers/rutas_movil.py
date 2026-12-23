from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import MODO_DEMO
from ..database import ahora, get_db
from ..models import Agencia, DetalleVisitaRuta, UbicacionOficialVivo
from ..schemas import CheckinEntrada, RutaOptima, UbicacionEntrada
from ..services.auditoria import Actor, auditar
from ..services.motor_geoespacial import indicadores_actuales, ordenar_vecino_mas_cercano, seleccionar_prioritarios
from ..services.rutas import crear_ruta, serializar_ruta
from ..services.seguimiento import (
    actualizar_ubicacion,
    registrar_checkin,
    reiniciar_recorrido,
    serializar_oficial,
    simular_paso,
)
from ..services.seguridad import exigir_agencia, exigir_oficial, obtener_actor, requiere
from ..services.territorio import obtener

router = APIRouter(prefix="/api")


@router.post("/rutas/generar-optima", status_code=201, tags=["Hojas de ruta"])
def generar_ruta_optima(
    datos: RutaOptima, db: Session = Depends(get_db), actor: Actor = Depends(requiere("rutas:planificar"))
) -> dict:
    """Barrios prioritarios según la Matriz 2x2, ordenados por vecino más cercano desde la agencia."""
    agencia = obtener(db, Agencia, datos.agencia_id)
    exigir_agencia(actor, agencia.id)
    filas = seleccionar_prioritarios(indicadores_actuales(db, agencia_id=agencia.id), datos.max_paradas)
    if not filas:
        raise HTTPException(422, f"La agencia {agencia.nombre_agencia} no tiene barrios con indicadores")
    orden = ordenar_vecino_mas_cercano((agencia.latitud, agencia.longitud), [b for b, _, _ in filas])
    ruta = crear_ruta(
        db,
        agencia,
        datos.oficial_credito,
        [(b.id, None) for b in orden],
        datos.fecha_inicio,
        "Generada automáticamente: prioridad Matriz 2x2 y vecino más cercano",
    )
    auditar(
        db, actor, "RUTA_OPTIMA", "HojaRutaSemanal",
        f"{ruta.codigo_ruta} para {ruta.oficial_credito}: {' -> '.join(b.nombre_barrio for b in orden)}",
    )
    db.commit()
    return serializar_ruta(ruta)


@router.get("/movil/en-vivo", tags=["Móvil y rastreo"])
def oficiales_en_vivo(agencia_id: int | None = None, db: Session = Depends(get_db)) -> dict:
    consulta = select(UbicacionOficialVivo).order_by(UbicacionOficialVivo.id)
    if agencia_id is not None:
        consulta = consulta.where(UbicacionOficialVivo.agencia_id == agencia_id)
    return {"servidor_hora": ahora(), "oficiales": [serializar_oficial(db, o) for o in db.scalars(consulta)]}


@router.post("/movil/ubicacion", tags=["Móvil y rastreo"])
def reportar_ubicacion(
    datos: UbicacionEntrada, db: Session = Depends(get_db), actor: Actor = Depends(requiere("campo:operar"))
) -> dict:
    oficial = obtener(db, UbicacionOficialVivo, datos.oficial_id)
    exigir_oficial(actor, oficial)
    actualizar_ubicacion(
        db, oficial, (datos.latitud, datos.longitud), datos.velocidad_kmh, datos.bateria_porcentaje
    )
    db.commit()
    return serializar_oficial(db, oficial)


@router.post("/movil/checkin", tags=["Móvil y rastreo"])
def hacer_checkin(
    datos: CheckinEntrada, db: Session = Depends(get_db), actor: Actor = Depends(requiere("campo:operar"))
) -> dict:
    """Marca la parada como VISITADO. Fuera de la geocerca se acepta, pero queda señalado."""
    oficial = obtener(db, UbicacionOficialVivo, datos.oficial_id)
    exigir_oficial(actor, oficial)
    visita = obtener(db, DetalleVisitaRuta, datos.detalle_visita_id)
    resultado = registrar_checkin(
        db, actor, oficial, visita, (datos.latitud, datos.longitud), datos.prospectos_captados, datos.observaciones_campo,
        capturado_en=datos.capturado_en, sin_senal=datos.sin_senal,
    )
    db.commit()
    return {"checkin": resultado, "ruta": serializar_ruta(visita.hoja_ruta)}


@router.post("/movil/simular-paso/{oficial_id}", tags=["Móvil y rastreo"])
def simular_paso_gps(
    oficial_id: int,
    reiniciar: bool = False,
    db: Session = Depends(get_db),
    actor: Actor = Depends(obtener_actor),
) -> dict:
    """DEMO: avanza un tramo GPS y hace check-in al llegar a cada barrio.

    `reiniciar=true` borra los check-ins de la ruta activa y devuelve al oficial a su agencia.
    Con GEOHEAT_MODO_DEMO=0 no está disponible.
    """
    if not MODO_DEMO:
        raise HTTPException(404, "El modo de demostración está desactivado")
    oficial = obtener(db, UbicacionOficialVivo, oficial_id)
    if reiniciar:
        reiniciar_recorrido(db, actor, oficial)
        resultado = {"evento": "REINICIADO", "barrio": oficial.barrio_actual, "checkin": None}
    else:
        resultado = simular_paso(db, actor, oficial)
    db.commit()
    return resultado | {"oficial": serializar_oficial(db, oficial)}
