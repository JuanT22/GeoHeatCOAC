import os
import tempfile
from pathlib import Path

# Debe fijarse antes de importar la app: las pruebas nunca tocan geoheat.db.
_carpeta = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ["GEOHEAT_DB_URL"] = f"sqlite:///{Path(_carpeta.name).as_posix()}/pruebas.db"
os.environ["GEOHEAT_JWT_SECRETO"] = "secreto-exclusivo-de-las-pruebas-automatizadas"
os.environ["GEOHEAT_BCRYPT_COSTO"] = "4"  # el costo real haría lenta la suite

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.config import CLAVE_DEMO  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import inicializar  # noqa: E402


@pytest.fixture
def client():
    """Cliente con sesión de administrador; cada prueba parte de la base recién sembrada."""
    inicializar(reset=True)
    with TestClient(app) as c:
        sesion = c.post("/api/auth/login", json={"username": "admin.bi", "password": CLAVE_DEMO}).json()
        c.headers["Authorization"] = f"Bearer {sesion['access_token']}"
        yield c


@pytest.fixture
def db(client):
    with SessionLocal() as sesion:
        yield sesion
