"""CRUD de agencias, barrios, prospectos, rutas y parámetros; consulta de zonas y bitácora.

Controladores delgados: reciben, autorizan, delegan las reglas en `models.py` (o en `services/` si cruzan
entidades), auditan y confirman la transacción.
"""
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import ahora, get_db
from ..models import (
    Agencia,
    Barrio,
    BitacoraAuditoria,
    DetalleVisitaRuta,
    HojaRutaSemanal,
    IndicadorBarrio,
    ParametroAnalitico,
    PotencialSocio,
    ReglaDeNegocio,
    UbicacionOficialVivo,
    Usuario,
    ZonaComercial,
)
from ..schemas import (
    ActividadEconomica,
    AgenciaCrear,
    AgenciaEditar,
    AgenciaSalida,
    BarrioCrear,
    BarrioEditar,
    BarrioSalida,
    BitacoraSalida,
    EstadoProspecto,
    EstadoRuta,
    ParametroCrear,
    ParametroEditar,
    ParametroSalida,
    PotencialSocioCaptura,
    PotencialSocioEditar,
    PotencialSocioSalida,
    RutaCrear,
    RutaEditar,
    ZonaSalida,
)
from ..services.auditoria import Actor, auditar
from ..services.exportacion import ruta_a_xlsx
from ..services.motor_geoespacial import leer_parametros, recalcular_matriz
from ..services.rutas import activar_en_campo, asignar_paradas, crear_ruta, serializar_ruta
from ..services.seguimiento import nota_sin_senal
from ..services.seguridad import exigir_agencia, requiere
from ..services.territorio import ajustar_potenciales, barrio_mas_cercano, obtener

router = APIRouter(prefix="/api")


def _existe(db: Session, modelo, *condiciones) -> bool:
    return db.scalar(select(func.count()).select_from(modelo).where(*condiciones)) > 0


def _flush_unico(db: Session, mensaje: str) -> None:
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, mensaje) from None


def _aplicar(objeto, cambios: dict) -> str:
    """Aplica la edición y devuelve el detalle `campo: antes -> después` para la bitácora."""
    detalle = [f"{k}: {getattr(objeto, k)} -> {v}" for k, v in cambios.items() if getattr(objeto, k) != v]
    for campo, valor in cambios.items():
        setattr(objeto, campo, valor)
    return "; ".join(detalle) or "sin cambios"


# --- Zonas ----------------------------------------------------------------
@router.get("/zonas", response_model=list[ZonaSalida], tags=["Agencias"])
def listar_zonas(db: Session = Depends(get_db)):
    return db.scalars(select(ZonaComercial).order_by(ZonaComercial.codigo_zona)).all()


# --- Agencias -------------------------------------------------------------
@router.get("/agencias", response_model=list[AgenciaSalida], tags=["Agencias"])
def listar_agencias(zona_id: int | None = None, db: Session = Depends(get_db)):
    consulta = select(Agencia).order_by(Agencia.id)
    if zona_id is not None:
        consulta = consulta.where(Agencia.zona_id == zona_id)
    return db.scalars(consulta).all()


@router.get("/agencias/{id_}", response_model=AgenciaSalida, tags=["Agencias"])
def ver_agencia(id_: int, db: Session = Depends(get_db)):
    return obtener(db, Agencia, id_)


@router.post("/agencias", response_model=AgenciaSalida, status_code=201, tags=["Agencias"])
def crear_agencia(datos: AgenciaCrear, db: Session = Depends(get_db), actor: Actor = Depends(requiere("territorio:administrar"))):
    obtener(db, ZonaComercial, datos.zona_id)
    agencia = Agencia(**datos.model_dump())
    db.add(agencia)
    _flush_unico(db, "Ya existe una agencia con ese nombre")
    auditar(db, actor, "CREACION", "Agencia", f"{agencia.id}: {agencia.nombre_agencia}")
    db.commit()
    return agencia


@router.put("/agencias/{id_}", response_model=AgenciaSalida, tags=["Agencias"])
def editar_agencia(id_: int, datos: AgenciaEditar, db: Session = Depends(get_db), actor: Actor = Depends(requiere("territorio:administrar"))):
    agencia = obtener(db, Agencia, id_)
    if datos.zona_id is not None:
        obtener(db, ZonaComercial, datos.zona_id)
    detalle = _aplicar(agencia, datos.model_dump(exclude_unset=True))
    _flush_unico(db, "Ya existe una agencia con ese nombre")
    auditar(db, actor, "MODIFICACION", "Agencia", f"{id_}: {detalle}")
    db.commit()
    return agencia


@router.delete("/agencias/{id_}", status_code=204, tags=["Agencias"])
def eliminar_agencia(id_: int, db: Session = Depends(get_db), actor: Actor = Depends(requiere("territorio:administrar"))):
    agencia = obtener(db, Agencia, id_)
    if any(_existe(db, m, m.agencia_id == id_) for m in (Barrio, HojaRutaSemanal, UbicacionOficialVivo, Usuario)):
        raise HTTPException(409, "La agencia tiene barrios, rutas, oficiales o usuarios asociados")
    db.delete(agencia)
    auditar(db, actor, "ELIMINACION", "Agencia", f"{id_}: {agencia.nombre_agencia}")
    db.commit()
    return Response(status_code=204)


# --- Barrios --------------------------------------------------------------
@router.get("/barrios", response_model=list[BarrioSalida], tags=["Barrios"])
def listar_barrios(
    agencia_id: int | None = None,
    canton: str | None = None,
    buscar: str | None = None,
    db: Session = Depends(get_db),
):
    consulta = select(Barrio).order_by(Barrio.id)
    if agencia_id is not None:
        consulta = consulta.where(Barrio.agencia_id == agencia_id)
    if canton:
        consulta = consulta.where(Barrio.canton == canton)
    if buscar:
        consulta = consulta.where(Barrio.nombre_barrio.icontains(buscar, autoescape=True))
    return db.scalars(consulta).all()


@router.get("/barrios/{id_}", response_model=BarrioSalida, tags=["Barrios"])
def ver_barrio(id_: int, db: Session = Depends(get_db)):
    return obtener(db, Barrio, id_)


@router.post("/barrios", response_model=BarrioSalida, status_code=201, tags=["Barrios"])
def crear_barrio(datos: BarrioCrear, db: Session = Depends(get_db), actor: Actor = Depends(requiere("territorio:administrar"))):
    obtener(db, Agencia, datos.agencia_id)
    barrio = Barrio(**datos.model_dump())
    db.add(barrio)
    _flush_unico(db, "Ya existe un barrio con ese código INEC")
    # Nace con un indicador en cero para aparecer de inmediato en el mapa y la matriz.
    periodo = IndicadorBarrio.periodo_por_defecto(db.scalar(select(func.max(IndicadorBarrio.periodo_corte))))
    db.add(IndicadorBarrio(barrio_id=barrio.id, periodo_corte=periodo))
    recalcular_matriz(db, barrio.id)
    auditar(db, actor, "CREACION", "Barrio", f"{barrio.id}: {barrio.nombre_barrio} ({barrio.canton})")
    db.commit()
    return barrio


@router.put("/barrios/{id_}", response_model=BarrioSalida, tags=["Barrios"])
def editar_barrio(id_: int, datos: BarrioEditar, db: Session = Depends(get_db), actor: Actor = Depends(requiere("territorio:administrar"))):
    barrio = obtener(db, Barrio, id_)
    if datos.agencia_id is not None:
        obtener(db, Agencia, datos.agencia_id)
    detalle = _aplicar(barrio, datos.model_dump(exclude_unset=True))
    _flush_unico(db, "Ya existe un barrio con ese código INEC")
    recalcular_matriz(db, id_)
    auditar(db, actor, "MODIFICACION", "Barrio", f"{id_}: {detalle}")
    db.commit()
    return barrio


@router.delete("/barrios/{id_}", status_code=204, tags=["Barrios"])
def eliminar_barrio(id_: int, db: Session = Depends(get_db), actor: Actor = Depends(requiere("territorio:administrar"))):
    barrio = obtener(db, Barrio, id_)
    if any(_existe(db, m, m.barrio_id == id_) for m in (PotencialSocio, DetalleVisitaRuta)):
        raise HTTPException(409, "El barrio tiene prospectos o visitas de ruta asociadas")
    db.delete(barrio)
    auditar(db, actor, "ELIMINACION", "Barrio", f"{id_}: {barrio.nombre_barrio}")
    db.commit()
    return Response(status_code=204)


# --- Potenciales socios ---------------------------------------------------
@router.get("/potenciales-socios", response_model=list[PotencialSocioSalida], tags=["Potenciales socios"])
def listar_prospectos(
    barrio_id: int | None = None,
    agencia_id: int | None = None,
    estado: EstadoProspecto | None = None,
    actividad: ActividadEconomica | None = None,
    buscar: str | None = None,
    db: Session = Depends(get_db),
):
    consulta = select(PotencialSocio).order_by(PotencialSocio.fecha_registro.desc(), PotencialSocio.id.desc())
    if barrio_id is not None:
        consulta = consulta.where(PotencialSocio.barrio_id == barrio_id)
    if agencia_id is not None:
        consulta = consulta.join(Barrio).where(Barrio.agencia_id == agencia_id)
    if estado:
        consulta = consulta.where(PotencialSocio.estado_prospecto == estado.value)
    if actividad:
        consulta = consulta.where(PotencialSocio.actividad_economica == actividad.value)
    if buscar:
        campos = (PotencialSocio.nombre_completo, PotencialSocio.nombre_negocio, PotencialSocio.identificacion)
        consulta = consulta.where(or_(*(c.icontains(buscar, autoescape=True) for c in campos)))
    return db.scalars(consulta).all()


@router.get("/potenciales-socios/{id_}", response_model=PotencialSocioSalida, tags=["Potenciales socios"])
def ver_prospecto(id_: int, db: Session = Depends(get_db)):
    return obtener(db, PotencialSocio, id_)


@router.post("/potenciales-socios", response_model=PotencialSocioSalida, status_code=201, tags=["Potenciales socios"])
def crear_prospecto(datos: PotencialSocioCaptura, db: Session = Depends(get_db), actor: Actor = Depends(requiere("prospectos:registrar"))):
    existente = db.scalars(select(PotencialSocio).where(PotencialSocio.identificacion == datos.identificacion)).first()
    if existente:
        # Reenvío de una captura que sí llegó, pero cuya respuesta se perdió con la señal.
        if existente.es_reenvio_de(datos.capturado_en, actor.perfil.nombre_completo):
            return existente
        raise HTTPException(409, f"La identificación ya está registrada en el prospecto {existente.id}; actualice su ficha")
    if datos.barrio_id is not None:
        barrio = obtener(db, Barrio, datos.barrio_id)
    elif cercano := barrio_mas_cercano(db, datos.latitud, datos.longitud):
        barrio = cercano[0]
    else:
        raise HTTPException(422, "No hay barrios registrados para homologar el prospecto")
    exigir_agencia(actor, barrio.agencia_id)
    prospecto = PotencialSocio(**datos.model_dump(exclude={"barrio_id", "capturado_en", "sin_senal"}), barrio_id=barrio.id)
    prospecto.fecha_registro = datos.capturado_en or ahora()
    prospecto.registrado_por = actor.perfil.nombre_completo
    prospecto.actualizar_capacidad_pago(leer_parametros(db).factor_capacidad_pago)
    db.add(prospecto)
    _flush_unico(db, "La identificación ya está registrada")
    ajustar_potenciales(db, barrio.id, +1)
    auditar(db, actor, "CREACION", "PotencialSocio", f"{prospecto.id}: registrado en {barrio.nombre_barrio}{nota_sin_senal(prospecto.fecha_registro) if datos.sin_senal else ''}")
    db.commit()
    return prospecto


@router.put("/potenciales-socios/{id_}", response_model=PotencialSocioSalida, tags=["Potenciales socios"])
def editar_prospecto(
    id_: int, datos: PotencialSocioEditar, db: Session = Depends(get_db), actor: Actor = Depends(requiere("prospectos:editar"))
):
    prospecto = obtener(db, PotencialSocio, id_)
    exigir_agencia(actor, prospecto.barrio.agencia_id)
    barrio_anterior = prospecto.barrio_id
    if datos.barrio_id is not None:
        exigir_agencia(actor, obtener(db, Barrio, datos.barrio_id).agencia_id)
    cambios = datos.model_dump(exclude_unset=True)
    _aplicar(prospecto, cambios)
    prospecto.actualizar_capacidad_pago(leer_parametros(db).factor_capacidad_pago)
    _flush_unico(db, "La identificación ya está registrada en otro prospecto")
    if prospecto.barrio_id != barrio_anterior:
        ajustar_potenciales(db, barrio_anterior, -1)
        ajustar_potenciales(db, prospecto.barrio_id, +1)
    # Solo nombres de campo: la bitácora es inmutable y no debe retener datos personales (LOPDP).
    auditar(db, actor, "MODIFICACION", "PotencialSocio", f"{id_}: campos {', '.join(cambios) or 'ninguno'}")
    db.commit()
    return prospecto


@router.delete("/potenciales-socios/{id_}", status_code=204, tags=["Potenciales socios"])
def eliminar_prospecto(id_: int, db: Session = Depends(get_db), actor: Actor = Depends(requiere("prospectos:eliminar"))):
    prospecto = obtener(db, PotencialSocio, id_)
    db.delete(prospecto)
    ajustar_potenciales(db, prospecto.barrio_id, -1)
    auditar(db, actor, "ELIMINACION", "PotencialSocio", str(id_))
    db.commit()
    return Response(status_code=204)


# --- Rutas ----------------------------------------------------------------
@router.get("/rutas", tags=["Hojas de ruta"])
def listar_rutas(
    agencia_id: int | None = None,
    oficial: str | None = None,
    estado: EstadoRuta | None = None,
    db: Session = Depends(get_db),
) -> list[dict]:
    consulta = select(HojaRutaSemanal).order_by(HojaRutaSemanal.fecha_inicio.desc(), HojaRutaSemanal.id)
    if agencia_id is not None:
        consulta = consulta.where(HojaRutaSemanal.agencia_id == agencia_id)
    if oficial:
        consulta = consulta.where(HojaRutaSemanal.oficial_credito == oficial)
    if estado:
        consulta = consulta.where(HojaRutaSemanal.estado == estado.value)
    return [serializar_ruta(r) for r in db.scalars(consulta)]


@router.get("/rutas/{id_}", tags=["Hojas de ruta"])
def ver_ruta(id_: int, db: Session = Depends(get_db)) -> dict:
    return serializar_ruta(obtener(db, HojaRutaSemanal, id_))


@router.get("/rutas/{id_}/exportar", tags=["Hojas de ruta"])
def exportar_ruta(id_: int, db: Session = Depends(get_db)) -> Response:
    """Hoja de ruta en Excel, lista para imprimir y firmar en campo (RF-010)."""
    ruta = obtener(db, HojaRutaSemanal, id_)
    return Response(
        ruta_a_xlsx(ruta),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{ruta.codigo_ruta}.xlsx"'},
    )


@router.post("/rutas", status_code=201, tags=["Hojas de ruta"])
def crear_hoja_ruta(datos: RutaCrear, db: Session = Depends(get_db), actor: Actor = Depends(requiere("rutas:planificar"))) -> dict:
    agencia = obtener(db, Agencia, datos.agencia_id)
    exigir_agencia(actor, agencia.id)
    paradas = [(p.barrio_id, p.tipo_gestion) for p in datos.paradas]
    ruta = crear_ruta(db, agencia, datos.oficial_credito, paradas, datos.fecha_inicio, datos.observaciones)
    auditar(db, actor, "CREACION", "HojaRutaSemanal", f"{ruta.codigo_ruta} para {ruta.oficial_credito}")
    db.commit()
    return serializar_ruta(ruta)


@router.put("/rutas/{id_}", tags=["Hojas de ruta"])
def editar_ruta(
    id_: int, datos: RutaEditar, db: Session = Depends(get_db), actor: Actor = Depends(requiere("rutas:planificar"))
) -> dict:
    """Pasar `estado` a EN_CURSO convierte la ruta en la activa de su oficial."""
    ruta = obtener(db, HojaRutaSemanal, id_)
    exigir_agencia(actor, ruta.agencia_id)
    if not ruta.es_editable and (datos.paradas is not None or datos.oficial_credito is not None):
        raise HTTPException(409, "Solo se pueden cambiar paradas u oficial de una ruta PLANIFICADA")
    cambios = datos.model_dump(exclude_unset=True, exclude={"paradas", "estado"})
    detalle = _aplicar(ruta, cambios)
    if datos.paradas is not None:
        asignar_paradas(db, ruta, ruta.agencia, [(p.barrio_id, p.tipo_gestion) for p in datos.paradas])
        detalle += "; paradas: " + " -> ".join(v.barrio.nombre_barrio for v in ruta.visitas)
    if datos.estado is not None and datos.estado != ruta.estado:
        detalle += f"; estado: {ruta.estado} -> {datos.estado}"
        if datos.estado == HojaRutaSemanal.EN_CURSO:
            activar_en_campo(db, ruta)
        else:
            ruta.estado = datos.estado
    auditar(db, actor, "MODIFICACION", "HojaRutaSemanal", f"{ruta.codigo_ruta}: {detalle}")
    db.commit()
    return serializar_ruta(ruta)


@router.delete("/rutas/{id_}", status_code=204, tags=["Hojas de ruta"])
def eliminar_ruta(id_: int, db: Session = Depends(get_db), actor: Actor = Depends(requiere("rutas:planificar"))):
    ruta = obtener(db, HojaRutaSemanal, id_)
    exigir_agencia(actor, ruta.agencia_id)
    if not ruta.es_editable:
        raise HTTPException(409, "Solo se puede eliminar una ruta PLANIFICADA; las ejecutadas se conservan para auditoría")
    db.delete(ruta)
    auditar(db, actor, "ELIMINACION", "HojaRutaSemanal", ruta.codigo_ruta)
    db.commit()
    return Response(status_code=204)


# --- Parámetros -----------------------------------------------------------
def _validar_parametro(clave: str, valor: float) -> None:
    try:
        ParametroAnalitico.validar_valor(clave, valor)
    except ReglaDeNegocio as error:
        raise HTTPException(422, str(error)) from None


@router.get("/parametros", response_model=list[ParametroSalida], tags=["Administración"])
def listar_parametros(db: Session = Depends(get_db)):
    return db.scalars(select(ParametroAnalitico).order_by(ParametroAnalitico.id)).all()


@router.get("/parametros/{id_}", response_model=ParametroSalida, tags=["Administración"])
def ver_parametro(id_: int, db: Session = Depends(get_db)):
    return obtener(db, ParametroAnalitico, id_)


@router.post("/parametros", response_model=ParametroSalida, status_code=201, tags=["Administración"])
def crear_parametro(datos: ParametroCrear, db: Session = Depends(get_db), actor: Actor = Depends(requiere("parametros:administrar"))):
    _validar_parametro(datos.clave_parametro, datos.valor_numerico)
    parametro = ParametroAnalitico(**datos.model_dump())
    db.add(parametro)
    _flush_unico(db, "Ya existe un parámetro con esa clave")
    auditar(db, actor, "CREACION", "ParametroAnalitico", f"{parametro.clave_parametro} = {parametro.valor_numerico}")
    db.commit()
    return parametro


@router.put("/parametros/{id_}", response_model=ParametroSalida, tags=["Administración"])
def editar_parametro(
    id_: int, datos: ParametroEditar, db: Session = Depends(get_db), actor: Actor = Depends(requiere("parametros:administrar"))
):
    """RF-013: el cambio reclasifica la Matriz 2x2 en la misma transacción."""
    parametro = obtener(db, ParametroAnalitico, id_)
    if datos.valor_numerico is not None:
        _validar_parametro(parametro.clave_parametro, datos.valor_numerico)
    detalle = _aplicar(parametro, datos.model_dump(exclude_unset=True))
    recalcular_matriz(db)
    auditar(db, actor, "MODIFICACION", "ParametroAnalitico", f"{parametro.clave_parametro}: {detalle}")
    db.commit()
    return parametro


@router.delete("/parametros/{id_}", status_code=204, tags=["Administración"])
def eliminar_parametro(id_: int, db: Session = Depends(get_db), actor: Actor = Depends(requiere("parametros:administrar"))):
    parametro = obtener(db, ParametroAnalitico, id_)
    if parametro.es_del_motor:
        raise HTTPException(409, "Es un parámetro del motor analítico: edítelo en lugar de eliminarlo")
    db.delete(parametro)
    auditar(db, actor, "ELIMINACION", "ParametroAnalitico", parametro.clave_parametro)
    db.commit()
    return Response(status_code=204)


# --- Bitácora (solo lectura) ----------------------------------------------
@router.get("/bitacora", response_model=list[BitacoraSalida], tags=["Administración"])
def consultar_bitacora(
    usuario: str | None = None,
    tipo_evento: str | None = None,
    entidad: str | None = None,
    limite: int = Query(100, ge=1, le=1000),
    desplazamiento: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    _: Actor = Depends(requiere("bitacora:ver")),
):
    consulta = select(BitacoraAuditoria).order_by(BitacoraAuditoria.id.desc())
    if usuario:
        consulta = consulta.where(BitacoraAuditoria.usuario_responsable == usuario)
    if tipo_evento:
        consulta = consulta.where(BitacoraAuditoria.tipo_evento == tipo_evento)
    if entidad:
        consulta = consulta.where(BitacoraAuditoria.entidad_afectada == entidad)
    return db.scalars(consulta.offset(desplazamiento).limit(limite)).all()
