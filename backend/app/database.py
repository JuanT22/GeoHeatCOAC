from collections.abc import Iterator
from datetime import datetime, timedelta, timezone

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import URL_BD

engine = create_engine(URL_BD, connect_args={"check_same_thread": False, "timeout": 15})
SessionLocal = sessionmaker(bind=engine, autoflush=True, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


@event.listens_for(engine, "connect")
def _activar_claves_foraneas(conexion, _registro) -> None:
    conexion.execute("PRAGMA foreign_keys=ON")


def get_db() -> Iterator[Session]:
    with SessionLocal() as db:
        yield db


def ahora() -> datetime:
    """Hora de Ecuador continental (UTC-5, sin horario de verano), sin tzinfo para SQLite."""
    return en_ecuador(datetime.now(timezone.utc))


def en_ecuador(momento: datetime) -> datetime:
    return momento.astimezone(timezone(timedelta(hours=-5))).replace(tzinfo=None, microsecond=0)
