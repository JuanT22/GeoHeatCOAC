"""Motor analítico: orquestación que cruza varias entidades.

Aquí vive solo lo transversal: recalcular la Matriz 2x2 de todos los barrios, consultas de indicadores
vigentes, priorización y orden de rutas por vecino más cercano, y el Simulador What-If. Las reglas de una
sola entidad (fórmula de la matriz, morosidad, tipo de gestión, validación de parámetros) viven en
`models.py`; se reexportan aquí para que los imports existentes sigan funcionando.
"""
from collections import Counter
from collections.abc import Iterable, Sequence

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..geodesia import Punto, haversine_km
from ..linea_base import INSTITUCIONAL
from ..models import (  # noqa: F401  (reexportados)
    CUADRANTES,
    DESCRIPCION_PARAMETROS,
    ESTRATEGIAS,
    Agencia,
    Barrio,
    Clasificacion,
    IndicadorBarrio,
    ParametroAnalitico,
    Parametros,
    clasificar,
)

# Supuesto del simulador: fracción del incremento de meta que captura cada cuadrante.
CAPTURA_META = {"ALTA_FUERTE": 1.0, "ALTA_DEBIL": 0.8, "BAJA_FUERTE": 0.4, "BAJA_DEBIL": 0.1}

error_parametro = ParametroAnalitico.error_valor


def clasificar_barrio(barrio: Barrio, ind: IndicadorBarrio, p: Parametros) -> Clasificacion:
    return ind.clasificar(p, barrio)


def aplicar_clasificacion(barrio: Barrio, ind: IndicadorBarrio, p: Parametros) -> None:
    ind.aplicar_clasificacion(p, barrio)


def tipo_gestion_sugerida(ind: IndicadorBarrio, p: Parametros) -> str:
    return ind.tipo_gestion_sugerida(p)


# --- Geometría ------------------------------------------------------------
def distancia_recorrido_km(puntos: Sequence[Punto]) -> float:
    """Distancia en línea recta acumulada entre puntos consecutivos."""
    return round(sum(haversine_km(a, b) for a, b in zip(puntos, puntos[1:])), 2)


def ordenar_vecino_mas_cercano(origen: Punto, barrios: Iterable[Barrio]) -> list[Barrio]:
    pendientes, actual, orden = list(barrios), origen, []
    while pendientes:
        siguiente = min(pendientes, key=lambda b: haversine_km(actual, (b.latitud, b.longitud)))
        pendientes.remove(siguiente)
        orden.append(siguiente)
        actual = (siguiente.latitud, siguiente.longitud)
    return orden


def normalizar_pesos(valores: Sequence[float]) -> list[float]:
    """Peso térmico 0..1 relativo al máximo del conjunto filtrado."""
    maximo = max(valores, default=0)
    return [round(v / maximo, 4) if maximo > 0 else 0.0 for v in valores]


# --- Consultas ------------------------------------------------------------
Fila = tuple[Barrio, IndicadorBarrio, Agencia]


def leer_parametros(db: Session) -> Parametros:
    guardados = db.execute(select(ParametroAnalitico.clave_parametro, ParametroAnalitico.valor_numerico)).all()
    return Parametros.desde(dict(guardados))


def indicadores_actuales(
    db: Session, zona_id: int | None = None, agencia_id: int | None = None, barrio_id: int | None = None
) -> list[Fila]:
    """Cada barrio con el indicador de su último periodo de corte."""
    ultimo = (
        select(IndicadorBarrio.barrio_id, func.max(IndicadorBarrio.periodo_corte).label("periodo"))
        .group_by(IndicadorBarrio.barrio_id)
        .subquery()
    )
    consulta = (
        select(Barrio, IndicadorBarrio, Agencia)
        .join(Agencia, Barrio.agencia_id == Agencia.id)
        .join(IndicadorBarrio, IndicadorBarrio.barrio_id == Barrio.id)
        .join(
            ultimo,
            (ultimo.c.barrio_id == IndicadorBarrio.barrio_id) & (ultimo.c.periodo == IndicadorBarrio.periodo_corte),
        )
        .order_by(Barrio.id)
    )
    if zona_id is not None:
        consulta = consulta.where(Agencia.zona_id == zona_id)
    if agencia_id is not None:
        consulta = consulta.where(Agencia.id == agencia_id)
    if barrio_id is not None:
        consulta = consulta.where(Barrio.id == barrio_id)
    return list(db.execute(consulta).all())


def recalcular_matriz(db: Session, barrio_id: int | None = None) -> None:
    """Reclasifica los indicadores vigentes (todos, o solo los de un barrio)."""
    db.flush()
    p = leer_parametros(db)
    for barrio, ind, _ in indicadores_actuales(db, barrio_id=barrio_id):
        ind.aplicar_clasificacion(p, barrio)


def cartera_objetivo(filas: Iterable[Fila], p: Parametros) -> float:
    """Potenciales × tasa de conversión × crédito promedio del barrio."""
    return round(sum(ind.cartera_esperada(p) for _, ind, _ in filas), 2)


def seleccionar_prioritarios(filas: Iterable[Fila], maximo: int) -> list[Fila]:
    """Oportunidad Alta primero; dentro de cada nivel, mayor score de oportunidad."""
    prioridad = {"ALTA_DEBIL": 0, "ALTA_FUERTE": 0, "BAJA_FUERTE": 1, "BAJA_DEBIL": 2}
    return sorted(filas, key=lambda f: (prioridad[f[1].cuadrante_matriz_2x2], -f[1].score_oportunidad, f[0].id))[:maximo]


# --- Simulador What-If ----------------------------------------------------
def simular(filas: Sequence[Fila], base: Parametros, nuevo: Parametros, incremento_meta_pct: float) -> dict:
    """Compara la matriz vigente con la que produciría `nuevo`, sin persistir nada."""
    antes, despues, cambios, brigadas, barrios = Counter(), Counter(), [], [], []
    cartera_actual = impacto = impacto_base = 0.0
    for barrio, ind, agencia in filas:
        c0, c1 = ind.clasificar(base, barrio), ind.clasificar(nuevo, barrio)
        antes[c0.cuadrante] += 1
        despues[c1.cuadrante] += 1
        incremento = ind.monto_cartera_colocada * incremento_meta_pct / 100
        cartera_actual += ind.monto_cartera_colocada
        impacto += incremento * CAPTURA_META[c1.cuadrante]
        impacto_base += incremento * CAPTURA_META[c0.cuadrante]
        dato = {
            "barrio_id": barrio.id,
            "nombre_barrio": barrio.nombre_barrio,
            "agencia": agencia.nombre_agencia,
            "latitud": barrio.latitud,
            "longitud": barrio.longitud,
            "cuadrante_actual": c0.cuadrante,
            "cuadrante_simulado": c1.cuadrante,
            "score_oportunidad": c1.score_oportunidad,
            "score_posicionamiento": c1.score_posicionamiento,
            "estrategia_simulada": c1.estrategia,
            "impacto_cartera": round(incremento * CAPTURA_META[c1.cuadrante], 2),
        }
        barrios.append(dato)
        if c0.cuadrante != c1.cuadrante:
            cambios.append(dato)
        if c1.cuadrante == "ALTA_DEBIL":
            brigadas.append(dato)
    crecimiento = impacto / cartera_actual if cartera_actual else 0.0
    return {
        "resumen": {
            "barrios_evaluados": len(barrios),
            "barrios_que_cambian": len(cambios),
            "brigadas_recomendadas": len(brigadas),
            "cartera_actual": round(cartera_actual, 2),
            "impacto_cartera": round(impacto, 2),
            "impacto_con_parametros_vigentes": round(impacto_base, 2),
            "cartera_proyectada": round(cartera_actual + impacto, 2),
            "crecimiento_pct": round(100 * crecimiento, 2),
            "extrapolacion_institucional": round(INSTITUCIONAL["cartera"] * crecimiento, 2),
        },
        "conteo_actual": {c: antes[c] for c in CUADRANTES},
        "conteo_simulado": {c: despues[c] for c in CUADRANTES},
        "cambios": cambios,
        "brigadas": sorted(brigadas, key=lambda d: -d["score_oportunidad"]),
        "barrios": barrios,
        "supuestos": {"captura_de_meta_por_cuadrante": CAPTURA_META},
    }
