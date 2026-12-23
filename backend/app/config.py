"""Configuración por variables de entorno; los valores por defecto sirven para la demostración local."""
import os
import secrets
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]

URL_BD = os.getenv("GEOHEAT_DB_URL", f"sqlite:///{(RAIZ / 'geoheat.db').as_posix()}")
ORIGENES_CORS = os.getenv("GEOHEAT_CORS", "http://localhost:5173,http://127.0.0.1:5173").split(",")

# Modo demo: acceso de 1 clic y recorrido simulado. Con "0" ambos se desactivan y la clave
# de demostración, que es pública, deja de servir para iniciar sesión.
MODO_DEMO = os.getenv("GEOHEAT_MODO_DEMO", "1") != "0"
CLAVE_DEMO = os.getenv("GEOHEAT_CLAVE_DEMO", "GeoHeat2026!")

HORAS_SESION = 8
MAX_INTENTOS = 3
MINUTOS_BLOQUEO = 15
COSTO_BCRYPT = int(os.getenv("GEOHEAT_BCRYPT_COSTO", "12"))


def _secreto_jwt() -> str:
    """Secreto del entorno o, si falta, uno aleatorio por instalación (nunca en el repositorio)."""
    if secreto := os.getenv("GEOHEAT_JWT_SECRETO"):
        if len(secreto) < 32:
            raise RuntimeError("GEOHEAT_JWT_SECRETO debe tener al menos 32 caracteres")
        return secreto
    archivo = RAIZ / ".jwt_secreto"
    if not archivo.exists():
        archivo.write_text(secrets.token_urlsafe(48), encoding="utf-8")
    return archivo.read_text(encoding="utf-8").strip()


SECRETO_JWT = _secreto_jwt()
