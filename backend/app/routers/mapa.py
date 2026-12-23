from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..schemas import AgenciaSalida, CapaCalor, PotencialSocioSalida
from ..services.filtros import FiltroTerritorial, aviso_sin_datos
from ..services.motor_geoespacial import normalizar_pesos

router = APIRouter(prefix="/api/mapa", tags=["Mapa de calor"])

VALOR_CAPA = {
    CapaCalor.CARTERA: lambda b, i: i.monto_cartera_colocada,
    CapaCalor.CREDITOS: lambda b, i: i.numero_creditos_activos,
    CapaCalor.MOROSIDAD: lambda b, i: i.indice_morosidad_porcentaje,
    CapaCalor.POTENCIALES: lambda b, i: i.total_potenciales_socios,
    CapaCalor.DENSIDAD_INEC: lambda b, i: b.densidad_poblacional_inec,
}


@router.get("/calor")
def mapa_calor(
    capa: CapaCalor = CapaCalor.CARTERA,
    filtro: FiltroTerritorial = Depends(),
    db: Session = Depends(get_db),
) -> dict:
    """Barrios con peso térmico 0..1 (relativo al máximo del filtro), agencias y prospectos."""
    filas = filtro.filas(db)
    valores = [VALOR_CAPA[capa](b, i) for b, i, _ in filas]
    barrios = [
        {
            "id": b.id,
            "codigo_inec": b.codigo_inec,
            "nombre_barrio": b.nombre_barrio,
            "parroquia": b.parroquia,
            "canton": b.canton,
            "provincia": b.provincia,
            "agencia_id": a.id,
            "agencia": a.nombre_agencia,
            "latitud": b.latitud,
            "longitud": b.longitud,
            "radio_metros": b.radio_metros,
            "densidad_poblacional_inec": b.densidad_poblacional_inec,
            "numero_familias": b.numero_familias,
            "periodo_corte": i.periodo_corte,
            "monto_cartera_colocada": i.monto_cartera_colocada,
            "numero_creditos_activos": i.numero_creditos_activos,
            "monto_cartera_vencida": i.monto_cartera_vencida,
            "indice_morosidad_porcentaje": i.indice_morosidad_porcentaje,
            "total_socios_activos": i.total_socios_activos,
            "total_potenciales_socios": i.total_potenciales_socios,
            "cuadrante_matriz_2x2": i.cuadrante_matriz_2x2,
            "estrategia_sugerida": i.estrategia_sugerida,
            "score_oportunidad": i.score_oportunidad,
            "score_posicionamiento": i.score_posicionamiento,
            "valor_capa": valor,
            "peso": peso,
        }
        for (b, i, a), valor, peso in zip(filas, valores, normalizar_pesos(valores))
    ]

    return {
        "capa": capa,
        "valor_maximo": max(valores, default=0),
        "total_barrios": len(barrios),
        "aviso": aviso_sin_datos(filas),
        "barrios": barrios,
        "agencias": [AgenciaSalida.model_validate(a) for a in filtro.agencias(db, filas)],
        "potenciales_socios": [PotencialSocioSalida.model_validate(p) for p in filtro.prospectos(db, filas)],
    }
