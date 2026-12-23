"""Operaciones compartidas por el CRUD, la app móvil y la ingesta."""
import unicodedata
from collections.abc import Sequence
from typing import Any, TypeVar

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import Base
from ..geodesia import haversine_km
from ..models import Barrio, IndicadorBarrio, PotencialSocio
from .motor_geoespacial import Parametros, recalcular_matriz

T = TypeVar("T", bound=Base)


def normalizar(texto: Any) -> str:
    """Clave de homologación: sin tildes, en mayúsculas y con espacios simples."""
    sin_tildes = unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode()
    return " ".join(sin_tildes.upper().split())


def obtener(db: Session, modelo: type[T], id_: int) -> T:
    if (objeto := db.get(modelo, id_)) is None:
        raise HTTPException(404, f"{modelo.__name__} {id_} no existe")
    return objeto


def mas_cercano(barrios: Sequence[Barrio], latitud: float, longitud: float) -> tuple[Barrio, float] | None:
    """Barrio cuyo centroide está más cerca del punto, y su distancia en metros."""
    if not barrios:
        return None
    barrio = min(barrios, key=lambda b: haversine_km((latitud, longitud), b.punto))
    return barrio, barrio.distancia_metros((latitud, longitud))


def barrio_mas_cercano(db: Session, latitud: float, longitud: float) -> tuple[Barrio, float] | None:
    return mas_cercano(db.scalars(select(Barrio)).all(), latitud, longitud)


def capacidad_pago(prospecto: PotencialSocio, p: Parametros) -> float:
    return prospecto.calcular_capacidad_pago(p.factor_capacidad_pago)


def ajustar_potenciales(db: Session, barrio_id: int, delta: int) -> None:
    """CU-002: mantiene `total_potenciales_socios` del periodo vigente y reclasifica el barrio."""
    indicador = db.scalars(
        select(IndicadorBarrio)
        .where(IndicadorBarrio.barrio_id == barrio_id)
        .order_by(IndicadorBarrio.periodo_corte.desc())
        .limit(1)
    ).first()
    if indicador:
        indicador.ajustar_potenciales(delta)
        recalcular_matriz(db, barrio_id)
