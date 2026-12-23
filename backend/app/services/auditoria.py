from dataclasses import dataclass

from sqlalchemy.orm import Session

from ..models import BitacoraAuditoria, Usuario


@dataclass
class Actor:
    """Responsable de una operación. `perfil` es None solo en procesos del sistema e intentos de login."""

    usuario: str
    ip: str
    perfil: Usuario | None = None


def auditar(db: Session, actor: Actor, evento: str, entidad: str, detalle: str) -> None:
    """Agrega el evento a la transacción en curso: se confirma o revierte junto con el cambio."""
    db.add(
        BitacoraAuditoria(
            usuario_responsable=actor.usuario,
            tipo_evento=evento,
            entidad_afectada=entidad,
            detalle_cambio=detalle,
            direccion_ip=actor.ip,
        )
    )
