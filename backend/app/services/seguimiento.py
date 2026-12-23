"""Rastreo en vivo: ubicación, check-in GPS y recorrido simulado para demostraciones."""
import json
from datetime import datetime, timedelta
from functools import lru_cache
from itertools import accumulate
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..database import ahora
from ..geodesia import Punto, haversine_km
from ..models import DetalleVisitaRuta, HistorialTrackingOficial, HojaRutaSemanal, ReglaDeNegocio, UbicacionOficialVivo
from .auditoria import Actor, auditar
from .rutas import activar_en_campo, serializar_ruta
from .territorio import barrio_mas_cercano

PASOS_POR_TRAMO = 4
MAX_PUNTOS_HISTORIAL = 2000
DESFASE_RELOJ = timedelta(minutes=2)  # tolerancia entre el reloj del teléfono y el del servidor


def siguiente_parada(ruta: HojaRutaSemanal | None) -> DetalleVisitaRuta | None:
    return ruta.siguiente_parada if ruta else None


# --- Trazados viales ------------------------------------------------------
@lru_cache
def _trazados() -> dict[tuple[Punto, Punto], list[Punto]]:
    archivo = Path(__file__).resolve().parents[1] / "data" / "trazados.json"
    return {
        (tuple(t["origen"]), tuple(t["destino"])): [tuple(p) for p in t["puntos"]]
        for t in json.loads(archivo.read_text(encoding="utf-8"))
    }


def tramo_hacia(ruta: HojaRutaSemanal, parada: DetalleVisitaRuta) -> list[Punto]:
    """Geometría vial precalculada desde la parada anterior o, si no existe, una línea recta."""
    indice = ruta.visitas.index(parada)
    origen = (ruta.visitas[indice - 1].barrio if indice else ruta.agencia).punto
    destino = parada.barrio.punto
    return [origen, *_trazados().get((origen, destino), []), destino]


def trazado_planificado(ruta: HojaRutaSemanal) -> list[Punto]:
    return [punto for parada in ruta.visitas for punto in tramo_hacia(ruta, parada)]


def _interpolar(a: Punto, b: Punto, t: float) -> Punto:
    return (round(a[0] + (b[0] - a[0]) * t, 6), round(a[1] + (b[1] - a[1]) * t, 6))


def avanzar(linea: list[Punto], posicion: Punto) -> list[Punto]:
    """Puntos recorridos al avanzar un paso sobre `linea`; el último es el destino si se llegó.

    La posición se proyecta sobre la línea, de modo que el avance no necesita guardar estado.
    """
    segmentos = list(zip(linea, linea[1:]))
    largos = [haversine_km(a, b) for a, b in segmentos]
    inicios = [0.0, *accumulate(largos)]
    total = inicios[-1]

    proyecciones = []  # (distancia a la línea, kilómetro sobre la línea)
    for (a, b), largo, inicio in zip(segmentos, largos, inicios):
        dx, dy = b[0] - a[0], b[1] - a[1]
        norma = dx * dx + dy * dy
        t = ((posicion[0] - a[0]) * dx + (posicion[1] - a[1]) * dy) / norma if norma else 0.0
        t = min(1.0, max(0.0, t))
        proyecciones.append((haversine_km(posicion, _interpolar(a, b, t)), inicio + t * largo))
    minimo = min(d for d, _ in proyecciones)
    # En vías de ida y vuelta hay empates: se toma el km más avanzado para garantizar progreso.
    actual = max(km for d, km in proyecciones if d <= minimo + 0.002)

    paso = total / PASOS_POR_TRAMO
    objetivo = actual + paso
    if objetivo >= total - paso * 0.05:
        return [p for p, km in zip(linea[:-1], inicios) if km > actual] + [linea[-1]]
    recorridos = [p for p, km in zip(linea, inicios) if actual < km < objetivo]
    i = max(k for k, km in enumerate(inicios[:-1]) if km <= objetivo and largos[k] > 0)
    recorridos.append(_interpolar(*segmentos[i], (objetivo - inicios[i]) / largos[i]))
    return recorridos


# --- Operaciones ----------------------------------------------------------
def nota_sin_senal(momento: datetime) -> str:
    return f" - capturado sin señal el {momento:%d/%m a las %H:%M}"


def registrar_puntos(db: Session, oficial: UbicacionOficialVivo, puntos: list[Punto], momento: datetime | None = None) -> None:
    momento = momento or ahora()
    db.add_all(
        HistorialTrackingOficial(oficial_id=oficial.id, latitud=lat, longitud=lng, timestamp=momento)
        for lat, lng in puntos
    )
    oficial.latitud, oficial.longitud = puntos[-1]
    oficial.ultima_actualizacion = momento
    cercano = barrio_mas_cercano(db, *puntos[-1])
    oficial.barrio_actual = cercano[0].nombre_barrio if cercano and cercano[0].contiene(puntos[-1]) else "En tránsito"


def actualizar_ubicacion(
    db: Session, oficial: UbicacionOficialVivo, punto: Punto, velocidad: float, bateria: int | None
) -> None:
    registrar_puntos(db, oficial, [punto])
    oficial.velocidad_kmh = velocidad
    if bateria is not None:
        oficial.bateria_porcentaje = bateria
    parada = siguiente_parada(oficial.hoja_ruta_activa)
    if parada is None:
        oficial.estado_actividad = "DISPONIBLE"
        return
    dentro = parada.barrio.contiene(punto)
    parada.marcar_proximidad(dentro)
    oficial.estado_actividad = "EN_VISITA" if dentro else "EN_RUTA"


def registrar_checkin(
    db: Session,
    actor: Actor,
    oficial: UbicacionOficialVivo,
    visita: DetalleVisitaRuta,
    punto: Punto,
    prospectos: int,
    observaciones: str,
    simulado: bool = False,
    capturado_en: datetime | None = None,
    sin_senal: bool = False,
) -> dict:
    ruta = visita.hoja_ruta
    if ruta.oficial_credito != oficial.oficial_nombre:
        raise HTTPException(409, f"La ruta {ruta.codigo_ruta} no está asignada a {oficial.oficial_nombre}")
    metros = visita.distancia_checkin_metros(punto)
    dentro = metros <= visita.barrio.radio_metros
    resultado = {"detalle_visita_id": visita.id, "distancia_metros": metros, "dentro_geocerca": dentro}
    # Reenvío de una captura que sí llegó, pero cuya respuesta se perdió con la señal: no se duplica.
    if visita.es_reenvio(capturado_en, punto):
        return resultado
    momento = capturado_en or ahora()
    try:
        visita.registrar_checkin(momento, punto, prospectos, observaciones)
    except ReglaDeNegocio as error:
        raise HTTPException(409, str(error)) from None
    if ruta.estado != HojaRutaSemanal.EN_CURSO:
        activar_en_campo(db, ruta)
    # Una captura antigua no devuelve al oficial a donde estaba si ya reportó una posición posterior.
    if momento >= oficial.ultima_actualizacion - DESFASE_RELOJ:
        if (oficial.latitud, oficial.longitud) != punto:
            registrar_puntos(db, oficial, [punto], momento)
        oficial.velocidad_kmh = 0
        oficial.estado_actividad = "EN_VISITA"
    if ruta.completar_si_corresponde():
        oficial.estado_actividad = "DISPONIBLE"

    auditar(
        db,
        actor,
        "CHECKIN_SIMULADO" if simulado else "CHECKIN_GPS",
        "DetalleVisitaRuta",
        f"{oficial.oficial_nombre} en {visita.barrio.nombre_barrio} ({ruta.codigo_ruta}, parada "
        f"{visita.orden_secuencial}) a {metros} m del centroide{'' if dentro else ' - FUERA DE GEOCERCA'}"
        f"{nota_sin_senal(momento) if sin_senal else ''}",
    )
    return resultado


def reiniciar_recorrido(db: Session, actor: Actor, oficial: UbicacionOficialVivo) -> None:
    """Devuelve al oficial a su agencia con la ruta activa sin visitas, para repetir la demostración."""
    ruta = oficial.hoja_ruta_activa
    if ruta is None:
        raise HTTPException(409, f"{oficial.oficial_nombre} no tiene una hoja de ruta activa")
    ruta.reiniciar_visitas()
    db.execute(delete(HistorialTrackingOficial).where(HistorialTrackingOficial.oficial_id == oficial.id))
    registrar_puntos(db, oficial, [ruta.agencia.punto])
    oficial.velocidad_kmh, oficial.estado_actividad, oficial.bateria_porcentaje = 0, "EN_RUTA", 100
    auditar(db, actor, "REINICIO_SIMULACION", "HojaRutaSemanal", f"{ruta.codigo_ruta} de {oficial.oficial_nombre}")


def simular_paso(db: Session, actor: Actor, oficial: UbicacionOficialVivo) -> dict:
    ruta = oficial.hoja_ruta_activa
    parada = siguiente_parada(ruta)
    if parada is None:
        oficial.velocidad_kmh, oficial.estado_actividad = 0, "DISPONIBLE"
        return {"evento": "SIN_PARADAS_PENDIENTES", "barrio": oficial.barrio_actual, "checkin": None}

    linea = tramo_hacia(ruta, parada)
    recorridos = avanzar(linea, (oficial.latitud, oficial.longitud))
    registrar_puntos(db, oficial, recorridos)
    oficial.bateria_porcentaje = max(5, oficial.bateria_porcentaje - 1)
    if recorridos[-1] != linea[-1]:
        parada.marcar_proximidad(False)
        oficial.velocidad_kmh, oficial.estado_actividad = 32, "EN_RUTA"
        return {"evento": "EN_TRANSITO", "barrio": parada.barrio.nombre_barrio, "checkin": None}

    captados = 1 + parada.orden_secuencial % 3
    checkin = registrar_checkin(
        db, actor, oficial, parada, linea[-1], captados, "Check-in de demostración", simulado=True
    )
    evento = "RUTA_COMPLETADA" if ruta.estado == HojaRutaSemanal.COMPLETADA else "CHECKIN"
    return {"evento": evento, "barrio": parada.barrio.nombre_barrio, "checkin": checkin}


def serializar_oficial(db: Session, oficial: UbicacionOficialVivo) -> dict:
    historial = db.execute(
        select(HistorialTrackingOficial.latitud, HistorialTrackingOficial.longitud, HistorialTrackingOficial.timestamp)
        .where(HistorialTrackingOficial.oficial_id == oficial.id)
        .order_by(HistorialTrackingOficial.id.desc())
        .limit(MAX_PUNTOS_HISTORIAL)
    ).all()[::-1]
    ruta = oficial.hoja_ruta_activa
    parada = siguiente_parada(ruta)
    return {
        "id": oficial.id,
        "oficial_nombre": oficial.oficial_nombre,
        "cargo": oficial.cargo,
        "agencia_id": oficial.agencia_id,
        "agencia": oficial.agencia.nombre_agencia,
        "latitud": oficial.latitud,
        "longitud": oficial.longitud,
        "velocidad_kmh": oficial.velocidad_kmh,
        "bateria_porcentaje": oficial.bateria_porcentaje,
        "estado_actividad": oficial.estado_actividad,
        "barrio_actual": oficial.barrio_actual,
        "ultima_actualizacion": oficial.ultima_actualizacion,
        "historial": [{"latitud": lat, "longitud": lng, "timestamp": t} for lat, lng, t in historial],
        "hoja_ruta": serializar_ruta(ruta) if ruta else None,
        "siguiente_parada_id": parada.id if parada else None,
        "trazado_planificado": trazado_planificado(ruta) if ruta else [],
    }
