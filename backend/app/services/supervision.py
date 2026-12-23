"""Reporte de supervisión metodológica (RF-011, CU-005): cumplimiento de rutas e impacto.

El impacto compara, en los barrios de cada ruta, el último corte anterior a su inicio con el corte
vigente. Solo es medible si ya existe un corte posterior al fin de la ruta; si no, se devuelve null
en lugar de un cero engañoso. Es una variación observada: no prueba que la visita la causara.
"""
from collections.abc import Iterable
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..models import DetalleVisitaRuta, HojaRutaSemanal, IndicadorBarrio

# Umbrales del dictamen: propuesta del equipo, por validar con la Jefatura de Metodología.
CUMPLIMIENTO_ALTO, CUMPLIMIENTO_MINIMO = 90.0, 60.0
TOLERANCIA_MORA_PP = 0.25

Cortes = dict[int, list[IndicadorBarrio]]


def _pct(parte: float, total: float) -> float:
    return round(100 * parte / total, 1) if total else 0.0


def _mora(indicadores: list[IndicadorBarrio]) -> float:
    """Morosidad agregada de varios barrios: misma regla que la de un indicador, sobre las sumas."""
    return IndicadorBarrio.calcular_morosidad(
        sum(i.monto_cartera_colocada for i in indicadores), sum(i.monto_cartera_vencida for i in indicadores)
    )


def _corte_previo(cortes: list[IndicadorBarrio], inicio: date) -> IndicadorBarrio | None:
    return next((c for c in reversed(cortes) if c.periodo_corte < inicio), None)


def _medible(ruta: HojaRutaSemanal, cortes: Cortes) -> bool:
    return bool(ruta.visitas) and all(
        (c := cortes.get(v.barrio_id)) and c[-1].periodo_corte >= ruta.fecha_fin and _corte_previo(c, ruta.fecha_inicio)
        for v in ruta.visitas
    )


def _microzonas(rutas: list[HojaRutaSemanal], cortes: Cortes) -> list[dict]:
    """Un registro por barrio, aunque aparezca en varias rutas: evita contar dos veces su variación."""
    inicio: dict[int, date] = {}
    visitas: dict[int, list[DetalleVisitaRuta]] = {}
    for ruta in rutas:
        medible = _medible(ruta, cortes)
        for v in ruta.visitas:
            visitas.setdefault(v.barrio_id, []).append(v)
            if medible:
                inicio[v.barrio_id] = min(inicio.get(v.barrio_id, ruta.fecha_inicio), ruta.fecha_inicio)
    resultado = []
    for barrio_id, lista in visitas.items():
        historico = cortes.get(barrio_id, [])
        vigente = historico[-1] if historico else None
        previo = _corte_previo(historico, inicio[barrio_id]) if barrio_id in inicio else None
        resultado.append(
            {
                "barrio_id": barrio_id,
                "nombre_barrio": lista[0].barrio.nombre_barrio,
                "visitas_programadas": len(lista),
                "visitas_cumplidas": sum(v.visitada for v in lista),
                "corte_previo": previo.periodo_corte if previo else None,
                "corte_vigente": vigente.periodo_corte if vigente else None,
                "cartera_vigente": vigente.monto_cartera_colocada if vigente else 0.0,
                "variacion_cartera": round(vigente.monto_cartera_colocada - previo.monto_cartera_colocada, 2) if previo else None,
                "indice_morosidad": vigente.indice_morosidad_porcentaje if vigente else 0.0,
                "variacion_mora_pp": round(vigente.indice_morosidad_porcentaje - previo.indice_morosidad_porcentaje, 2)
                if previo
                else None,
            }
        )
    return sorted(resultado, key=lambda m: m["barrio_id"])


def dictaminar(cumplimiento: float | None, variacion_mora: float | None) -> dict:
    """`cumplimiento` es el de las rutas ya cerradas; None si todas siguen en plazo."""
    if cumplimiento is None:
        return {"codigo": "EN_EJECUCION", "detalle": "Rutas dentro de plazo: aún no corresponde evaluar el cumplimiento"}
    texto = f"Cumplió {cumplimiento:.0f} % de las paradas de sus rutas cerradas"
    if cumplimiento < CUMPLIMIENTO_MINIMO:
        return {"codigo": "CRITICO", "detalle": f"{texto}: requiere plan de acción y reprogramar los barrios omitidos"}
    if variacion_mora is not None and variacion_mora > TOLERANCIA_MORA_PP:
        return {
            "codigo": "REVISAR_EFECTIVIDAD",
            "detalle": f"{texto}, pero la mora subió {variacion_mora:.2f} pp: priorizar cobranza en las visitas",
        }
    if cumplimiento < CUMPLIMIENTO_ALTO:
        return {"codigo": "EN_OBSERVACION", "detalle": f"{texto}: reforzar el seguimiento semanal"}
    mora = "impacto en mora aún no medible" if variacion_mora is None else f"mora controlada ({variacion_mora:+.2f} pp)"
    return {"codigo": "SATISFACTORIO", "detalle": f"{texto}, {mora}"}


def _resumir(rutas: list[HojaRutaSemanal], cortes: Cortes, hoy: date) -> dict:
    visitas = [v for r in rutas for v in r.visitas]
    visitadas = [v for v in visitas if v.visitada]
    cerradas = [v for r in rutas if r.esta_cerrada(hoy) for v in r.visitas]
    cumplimiento_cerradas = _pct(sum(v.visitada for v in cerradas), len(cerradas)) if cerradas else None

    microzonas = _microzonas(rutas, cortes)
    vigentes = [cortes[m["barrio_id"]][-1] for m in microzonas if cortes.get(m["barrio_id"])]
    medidas = [m for m in microzonas if m["variacion_cartera"] is not None]
    objetivo_medible = round(sum(r.cartera_objetivo for r in rutas if _medible(r, cortes)), 2)
    colocada = variacion_mora = avance = None
    if medidas:
        colocada = round(sum(m["variacion_cartera"] for m in medidas), 2)
        avance = _pct(colocada, objetivo_medible) if objetivo_medible else None
        previos = [
            next(c for c in cortes[m["barrio_id"]] if c.periodo_corte == m["corte_previo"]) for m in medidas
        ]
        variacion_mora = round(_mora([cortes[m["barrio_id"]][-1] for m in medidas]) - _mora(previos), 2)
    return {
        "rutas_asignadas": len(rutas),
        "rutas_completadas": sum(r.estado == HojaRutaSemanal.COMPLETADA for r in rutas),
        "paradas_programadas": len(visitas),
        "paradas_visitadas": len(visitadas),
        "paradas_pendientes": len(visitas) - len(visitadas),
        "cumplimiento_pct": _pct(len(visitadas), len(visitas)),
        "cumplimiento_rutas_cerradas_pct": cumplimiento_cerradas,
        "checkins_fuera_geocerca": sum(v.fuera_de_geocerca for v in visitadas),
        "prospectos_captados": sum(v.prospectos_captados for v in visitas),
        "cartera_objetivo": round(sum(r.cartera_objetivo for r in rutas), 2),
        "cartera_objetivo_medible": objetivo_medible,
        "cartera_colocada": colocada,
        "avance_cartera_pct": avance,
        "cartera_vigente": round(sum(i.monto_cartera_colocada for i in vigentes), 2),
        "indice_morosidad": _mora(vigentes),
        "variacion_mora_pp": variacion_mora,
        "dictamen": dictaminar(cumplimiento_cerradas, variacion_mora) if rutas else None,
    }


def _agrupar(rutas: Iterable[HojaRutaSemanal], clave) -> dict:
    grupos: dict = {}
    for r in rutas:
        grupos.setdefault(clave(r), []).append(r)
    return grupos


def generar_reporte(
    db: Session, hoy: date, agencia_id: int | None, oficial: str | None, semana: int | None, anio: int | None
) -> dict:
    consulta = (
        select(HojaRutaSemanal)
        .options(
            selectinload(HojaRutaSemanal.visitas).selectinload(DetalleVisitaRuta.barrio),
            selectinload(HojaRutaSemanal.agencia),
        )
        .order_by(HojaRutaSemanal.fecha_inicio, HojaRutaSemanal.id)
    )
    if agencia_id is not None:
        consulta = consulta.where(HojaRutaSemanal.agencia_id == agencia_id)
    if oficial:
        consulta = consulta.where(HojaRutaSemanal.oficial_credito == oficial)
    if semana is not None:
        consulta = consulta.where(HojaRutaSemanal.semana_numero == semana)
    rutas = list(db.scalars(consulta))
    if rutas and semana is not None and anio is None:  # la semana se repite cada año: se toma la más reciente
        anio = max(r.fecha_inicio.isocalendar().year for r in rutas)
    if anio is not None:
        rutas = [r for r in rutas if r.fecha_inicio.isocalendar().year == anio]

    cortes: Cortes = {}
    barrios = {v.barrio_id for r in rutas for v in r.visitas}
    for ind in db.scalars(
        select(IndicadorBarrio).where(IndicadorBarrio.barrio_id.in_(barrios)).order_by(IndicadorBarrio.periodo_corte)
    ):
        cortes.setdefault(ind.barrio_id, []).append(ind)

    por_oficial = [
        {"oficial_credito": nombre, "agencias": sorted({r.agencia.nombre_agencia for r in grupo}), **_resumir(grupo, cortes, hoy)}
        for nombre, grupo in _agrupar(rutas, lambda r: r.oficial_credito).items()
    ]
    por_agencia = [
        {"agencia_id": id_, "agencia": grupo[0].agencia.nombre_agencia, **_resumir(grupo, cortes, hoy)}
        for id_, grupo in _agrupar(rutas, lambda r: r.agencia_id).items()
    ]
    return {
        "filtros": {"agencia_id": agencia_id, "oficial_credito": oficial, "semana_numero": semana, "anio": anio},
        "resumen": _resumir(rutas, cortes, hoy),
        "por_oficial": sorted(por_oficial, key=lambda o: (-o["cumplimiento_pct"], o["oficial_credito"])),
        "por_agencia": sorted(por_agencia, key=lambda a: (-a["cumplimiento_pct"], a["agencia"])),
        "rutas": [
            {
                "id": r.id,
                "codigo_ruta": r.codigo_ruta,
                "agencia": r.agencia.nombre_agencia,
                "oficial_credito": r.oficial_credito,
                "semana_numero": r.semana_numero,
                "fecha_inicio": r.fecha_inicio,
                "fecha_fin": r.fecha_fin,
                "estado": r.estado,
                "cerrada": r.esta_cerrada(hoy),
                "cumplimiento_pct": r.porcentaje_cumplimiento,
            }
            for r in rutas
        ],
        # CU-005, alternativo 4a: barrios omitidos en rutas cuyo plazo ya terminó.
        "incumplimientos": [
            {
                "codigo_ruta": r.codigo_ruta,
                "oficial_credito": r.oficial_credito,
                "semana_numero": r.semana_numero,
                "barrio_id": v.barrio_id,
                "nombre_barrio": v.barrio.nombre_barrio,
                "tipo_gestion": v.tipo_gestion,
                "estado_visita": v.estado_visita,
            }
            for r in rutas
            if r.esta_cerrada(hoy)
            for v in r.visitas
            if not v.visitada
        ],
        "microzonas": _microzonas(rutas, cortes),
        "criterios_dictamen": {
            "cumplimiento_alto_pct": CUMPLIMIENTO_ALTO,
            "cumplimiento_minimo_pct": CUMPLIMIENTO_MINIMO,
            "tolerancia_mora_pp": TOLERANCIA_MORA_PP,
        },
    }
