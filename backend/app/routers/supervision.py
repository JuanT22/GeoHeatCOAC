from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..database import ahora, get_db
from ..models import Agencia
from ..services.auditoria import Actor
from ..services.seguridad import JEFE, exigir_agencia, requiere
from ..services.supervision import generar_reporte
from ..services.territorio import obtener

router = APIRouter(prefix="/api/supervision", tags=["Supervisión metodológica"])


@router.get("/reporte")
def reporte_supervision(
    agencia_id: int | None = None,
    oficial_credito: str | None = None,
    semana_numero: int | None = Query(None, ge=1, le=53),
    anio: int | None = Query(None, ge=2020, le=2100, description="Año ISO; por defecto, el más reciente con esa semana"),
    db: Session = Depends(get_db),
    actor: Actor = Depends(requiere("supervision:ver")),
) -> dict:
    """Cumplimiento de rutas e impacto por oficial y agencia. El Jefe de Agencia solo ve la suya."""
    if actor.perfil.rol == JEFE and agencia_id is None:
        agencia_id = actor.perfil.agencia_id
    if agencia_id is not None:
        obtener(db, Agencia, agencia_id)
        exigir_agencia(actor, agencia_id)
    return generar_reporte(db, ahora().date(), agencia_id, oficial_credito, semana_numero, anio)
