"""Segmentación multicriterio de RF-007, compartida por el mapa y el dashboard."""
from fastapi import Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Agencia, Barrio, DetalleVisitaRuta, HojaRutaSemanal, PotencialSocio, ZonaComercial
from ..schemas import ActividadEconomica, Cuadrante
from .motor_geoespacial import Fila, indicadores_actuales
from .territorio import normalizar, obtener


class FiltroTerritorial:
    """Criterios combinables (Y lógico). Cantón y parroquia ignoran tildes y mayúsculas."""

    def __init__(
        self,
        zona_id: int | None = None,
        agencia_id: int | None = None,
        canton: str | None = None,
        parroquia: str | None = None,
        barrio_id: int | None = None,
        cuadrante: Cuadrante | None = None,
        actividad_economica: ActividadEconomica | None = Query(
            None, description="Barrios con al menos un prospecto de esa actividad; los prospectos se limitan a ella"
        ),
        oficial_credito: str | None = Query(None, description="Barrios incluidos en las hojas de ruta del oficial"),
    ):
        self.zona_id = zona_id
        self.agencia_id = agencia_id
        self.canton = canton
        self.parroquia = parroquia
        self.barrio_id = barrio_id
        self.cuadrante = cuadrante
        self.actividad = actividad_economica
        self.oficial = oficial_credito

    @property
    def por_barrio(self) -> bool:
        """Si algún criterio es más fino que zona o agencia."""
        return any((self.canton, self.parroquia, self.barrio_id is not None, self.cuadrante, self.actividad, self.oficial))

    def filas(self, db: Session) -> list[Fila]:
        for modelo, id_ in ((ZonaComercial, self.zona_id), (Agencia, self.agencia_id), (Barrio, self.barrio_id)):
            if id_ is not None:
                obtener(db, modelo, id_)
        filas = indicadores_actuales(db, self.zona_id, self.agencia_id, self.barrio_id)
        if self.canton:
            filas = [f for f in filas if normalizar(f[0].canton) == normalizar(self.canton)]
        if self.parroquia:
            filas = [f for f in filas if normalizar(f[0].parroquia) == normalizar(self.parroquia)]
        if self.cuadrante:
            filas = [f for f in filas if f[1].cuadrante_matriz_2x2 == self.cuadrante.value]
        if self.actividad:
            consulta = select(PotencialSocio.barrio_id).where(PotencialSocio.actividad_economica == self.actividad.value)
            con_actividad = set(db.scalars(consulta))
            filas = [f for f in filas if f[0].id in con_actividad]
        if self.oficial:
            consulta = (
                select(DetalleVisitaRuta.barrio_id)
                .join(HojaRutaSemanal)
                .where(HojaRutaSemanal.oficial_credito == self.oficial)
            )
            asignados = set(db.scalars(consulta))
            filas = [f for f in filas if f[0].id in asignados]
        return filas

    def agencias(self, db: Session, filas: list[Fila]) -> list[Agencia]:
        """Agencias del alcance; si ningún barrio coincide, las de zona/agencia para centrar el mapa (CU-004, 2a)."""
        consulta = select(Agencia).order_by(Agencia.id)
        if self.zona_id is not None:
            consulta = consulta.where(Agencia.zona_id == self.zona_id)
        if self.agencia_id is not None:
            consulta = consulta.where(Agencia.id == self.agencia_id)
        agencias = list(db.scalars(consulta))
        if self.por_barrio and filas:
            con_barrios = {a.id for _, _, a in filas}
            return [a for a in agencias if a.id in con_barrios]
        return agencias

    def prospectos(self, db: Session, filas: list[Fila]) -> list[PotencialSocio]:
        consulta = select(PotencialSocio).where(PotencialSocio.barrio_id.in_([b.id for b, _, _ in filas]))
        if self.actividad:
            consulta = consulta.where(PotencialSocio.actividad_economica == self.actividad.value)
        return list(db.scalars(consulta.order_by(PotencialSocio.id)))


def aviso_sin_datos(filas: list[Fila]) -> str | None:
    return None if filas else "Ningún barrio coincide con los filtros aplicados"
