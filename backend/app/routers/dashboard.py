from bisect import bisect_right

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..linea_base import INSTITUCIONAL, POR_AGENCIA, POR_ZONA, con_promedios
from ..models import Agencia, DetalleVisitaRuta, HojaRutaSemanal, IndicadorBarrio, UbicacionOficialVivo, ZonaComercial
from ..services.filtros import FiltroTerritorial, aviso_sin_datos
from ..services.motor_geoespacial import ESTRATEGIAS, Fila, indicadores_actuales, leer_parametros

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard BI"])


def _agregar(filas: list[Fila]) -> dict:
    n = len(filas)
    cartera = sum(i.monto_cartera_colocada for _, i, _ in filas)
    vencida = sum(i.monto_cartera_vencida for _, i, _ in filas)
    creditos = sum(i.numero_creditos_activos for _, i, _ in filas)
    return {
        "total_barrios": n,
        "cartera_total": round(cartera, 2),
        "creditos_activos": creditos,
        "cartera_vencida": round(vencida, 2),
        "indice_morosidad": IndicadorBarrio.calcular_morosidad(cartera, vencida),
        "creditos_por_barrio": round(creditos / n, 1) if n else 0.0,
        "cartera_por_barrio": round(cartera / n, 2) if n else 0.0,
        "socios_activos": sum(i.total_socios_activos for _, i, _ in filas),
        "potenciales_socios": sum(i.total_potenciales_socios for _, i, _ in filas),
    }


def _serie_temporal(db: Session, barrio_ids: set[int], meses: int = 6) -> list[dict]:
    """Últimos cortes. Un barrio sin dato en un corte conserva su último valor conocido, para
    que una carga parcial no se lea como una caída de la cartera."""
    historicos: dict[int, list[tuple]] = {}
    consulta = select(
        IndicadorBarrio.barrio_id,
        IndicadorBarrio.periodo_corte,
        IndicadorBarrio.monto_cartera_colocada,
        IndicadorBarrio.monto_cartera_vencida,
        IndicadorBarrio.numero_creditos_activos,
    ).order_by(IndicadorBarrio.periodo_corte)
    for barrio_id, *valores in db.execute(consulta):
        if barrio_id in barrio_ids:
            historicos.setdefault(barrio_id, []).append(tuple(valores))
    periodos = sorted({v[0] for h in historicos.values() for v in h})[-meses:]
    serie = []
    for periodo in periodos:
        vigentes = [h[i - 1] for h in historicos.values() if (i := bisect_right(h, periodo, key=lambda v: v[0]))]
        cartera, vencida = sum(v[1] for v in vigentes), sum(v[2] for v in vigentes)
        serie.append(
            {
                "periodo": periodo,
                "cartera_colocada": round(cartera, 2),
                "cartera_vencida": round(vencida, 2),
                "creditos_activos": sum(v[3] for v in vigentes),
                "indice_morosidad": IndicadorBarrio.calcular_morosidad(cartera, vencida),
            }
        )
    return serie


@router.get("/kpis")
def obtener_kpis(filtro: FiltroTerritorial = Depends(), db: Session = Depends(get_db)) -> dict:
    """KPIs de los barrios filtrados + cifras institucionales reales (RF-008).

    La cooperativa solo publica cifras por zona y agencia: con filtros más finos,
    `referencia_institucional.alcance` indica el ámbito al que corresponden.
    """
    filas = filtro.filas(db)
    zona = db.get(ZonaComercial, filtro.zona_id) if filtro.zona_id is not None else None
    agencia = db.get(Agencia, filtro.agencia_id) if filtro.agencia_id is not None else None
    todas = indicadores_actuales(db)
    agencias = db.scalars(select(Agencia)).all()
    en_filtro = {a.id for a in filtro.agencias(db, filas)}

    if agencia:
        base, alcance = POR_AGENCIA.get(agencia.nombre_agencia), agencia.nombre_agencia
    elif zona:
        base, alcance = POR_ZONA.get(zona.codigo_zona), zona.nombre_zona
    else:
        base, alcance = INSTITUCIONAL, "Consolidado institucional"

    rutas = (
        select(func.count(HojaRutaSemanal.id.distinct()))
        .join(DetalleVisitaRuta)
        .where(HojaRutaSemanal.estado == "EN_CURSO", DetalleVisitaRuta.barrio_id.in_([b.id for b, _, _ in filas]))
    )
    oficiales = select(func.count(UbicacionOficialVivo.id)).where(
        UbicacionOficialVivo.estado_actividad != "DISPONIBLE", UbicacionOficialVivo.agencia_id.in_(en_filtro)
    )
    if filtro.oficial:
        rutas = rutas.where(HojaRutaSemanal.oficial_credito == filtro.oficial)
        oficiales = oficiales.where(UbicacionOficialVivo.oficial_nombre == filtro.oficial)

    umbral_mora = leer_parametros(db).umbral_mora_max
    kpis = _agregar(filas) | {
        "barrios_en_alerta_mora": sum(i.supera_umbral_mora(umbral_mora) for _, i, _ in filas),
        "prospectos_registrados": len(filtro.prospectos(db, filas)),
        "rutas_en_curso": db.scalar(rutas),
        "oficiales_en_campo": db.scalar(oficiales),
        "meta_cartera_mensual": sum(a.meta_cartera_mensual for a in agencias if a.id in en_filtro),
    }

    matriz = []
    for cuadrante, estrategia in ESTRATEGIAS.items():
        grupo = [i for _, i, _ in filas if i.cuadrante_matriz_2x2 == cuadrante]
        matriz.append(
            {
                "cuadrante": cuadrante,
                "estrategia": estrategia,
                "total_barrios": len(grupo),
                "cartera": round(sum(i.monto_cartera_colocada for i in grupo), 2),
            }
        )

    ranking = []
    for a in agencias:
        referencia = POR_AGENCIA.get(a.nombre_agencia)
        ranking.append(
            {
                "agencia_id": a.id,
                "agencia": a.nombre_agencia,
                "zona_id": a.zona_id,
                "canton": a.canton,
                "meta_cartera_mensual": a.meta_cartera_mensual,
                "en_filtro": a.id in en_filtro,
                "referencia": con_promedios(referencia, a.nombre_agencia) if referencia else None,
                **_agregar([f for f in todas if f[2].id == a.id]),
            }
        )
    ranking.sort(key=lambda r: -(r["referencia"]["cartera"] if r["referencia"] else r["cartera_total"]))
    for posicion, r in enumerate(ranking, start=1):
        r["posicion"] = posicion

    return {
        "aviso": aviso_sin_datos(filas),
        "kpis": kpis,
        "referencia_institucional": con_promedios(base, alcance) if base else None,
        "matriz_2x2": matriz,
        "ranking_agencias": ranking,
        "serie_temporal": _serie_temporal(db, {b.id for b, _, _ in filas}),
    }
