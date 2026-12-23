from datetime import date, timedelta

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import ahora
from ..models import Agencia, DetalleVisitaRuta, HojaRutaSemanal, UbicacionOficialVivo
from .motor_geoespacial import cartera_objetivo, distancia_recorrido_km, indicadores_actuales, leer_parametros


def asignar_paradas(db: Session, ruta: HojaRutaSemanal, agencia: Agencia, paradas: list[tuple[int, str | None]]) -> None:
    """Reemplaza las visitas de la ruta y recalcula su distancia y cartera objetivo."""
    ids = [barrio_id for barrio_id, _ in paradas]
    if len(set(ids)) != len(ids):
        raise HTTPException(422, "Una hoja de ruta no puede repetir barrios")
    filas = {f[0].id: f for f in indicadores_actuales(db, agencia_id=agencia.id)}
    if ajenos := [i for i in ids if i not in filas]:
        raise HTTPException(422, f"Barrios que no pertenecen a la agencia {agencia.nombre_agencia}: {ajenos}")
    p = leer_parametros(db)
    ruta.visitas = [
        DetalleVisitaRuta(
            barrio=filas[barrio_id][0],
            orden_secuencial=orden,
            tipo_gestion=gestion or filas[barrio_id][1].tipo_gestion_sugerida(p),
        )
        for orden, (barrio_id, gestion) in enumerate(paradas, start=1)
    ]
    puntos = [agencia.punto] + [filas[i][0].punto for i in ids]
    ruta.distancia_total_km = distancia_recorrido_km(puntos)
    ruta.cartera_objetivo = cartera_objetivo([filas[i] for i in ids], p)


def crear_ruta(
    db: Session,
    agencia: Agencia,
    oficial: str,
    paradas: list[tuple[int, str | None]],
    dia: date | None = None,
    observaciones: str = "",
) -> HojaRutaSemanal:
    dia = dia or ahora().date()
    lunes = dia - timedelta(days=dia.weekday())
    anio, semana, _ = lunes.isocalendar()
    prefijo = f"HR-{anio}-S{semana:02d}-A{agencia.id:02d}-"
    usados = db.scalars(select(HojaRutaSemanal.codigo_ruta).where(HojaRutaSemanal.codigo_ruta.startswith(prefijo)))
    secuencial = max((int(c.removeprefix(prefijo)) for c in usados), default=0) + 1
    ruta = HojaRutaSemanal(
        codigo_ruta=f"{prefijo}{secuencial:02d}",
        agencia=agencia,
        oficial_credito=oficial,
        semana_numero=semana,
        fecha_inicio=lunes,
        fecha_fin=lunes + timedelta(days=4),
        estado=HojaRutaSemanal.PLANIFICADA,
        observaciones=observaciones,
    )
    with db.no_autoflush:
        asignar_paradas(db, ruta, agencia, paradas)
    db.add(ruta)
    db.flush()
    return ruta


def activar_en_campo(db: Session, ruta: HojaRutaSemanal) -> None:
    """Pone la ruta EN_CURSO y la vincula a la ubicación en vivo de su oficial, si tiene una."""
    ruta.estado = HojaRutaSemanal.EN_CURSO
    oficial = db.scalars(
        select(UbicacionOficialVivo).where(UbicacionOficialVivo.oficial_nombre == ruta.oficial_credito)
    ).first()
    if oficial:
        oficial.hoja_ruta_activa = ruta


def serializar_ruta(ruta: HojaRutaSemanal) -> dict:
    return {
        "id": ruta.id,
        "codigo_ruta": ruta.codigo_ruta,
        "agencia_id": ruta.agencia_id,
        "agencia": ruta.agencia.nombre_agencia,
        "oficial_credito": ruta.oficial_credito,
        "semana_numero": ruta.semana_numero,
        "fecha_inicio": ruta.fecha_inicio,
        "fecha_fin": ruta.fecha_fin,
        "estado": ruta.estado,
        "distancia_total_km": ruta.distancia_total_km,
        "cartera_objetivo": ruta.cartera_objetivo,
        "observaciones": ruta.observaciones,
        "total_paradas": ruta.total_paradas,
        "paradas_visitadas": ruta.paradas_visitadas,
        "avance_pct": ruta.porcentaje_cumplimiento,
        "prospectos_captados": ruta.prospectos_captados,
        "paradas": [
            {
                "id": v.id,
                "orden_secuencial": v.orden_secuencial,
                "barrio_id": v.barrio_id,
                "nombre_barrio": v.barrio.nombre_barrio,
                "latitud": v.barrio.latitud,
                "longitud": v.barrio.longitud,
                "radio_metros": v.barrio.radio_metros,
                "tipo_gestion": v.tipo_gestion,
                "estado_visita": v.estado_visita,
                "hora_checkin": v.hora_checkin,
                "lat_checkin": v.lat_checkin,
                "lng_checkin": v.lng_checkin,
                "prospectos_captados": v.prospectos_captados,
                "observaciones_campo": v.observaciones_campo,
            }
            for v in ruta.visitas
        ],
    }
