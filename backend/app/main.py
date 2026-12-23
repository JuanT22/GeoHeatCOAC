from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import ORIGENES_CORS
from .routers import analitica_ingesta, auth, dashboard, entidades, mapa, rutas_movil, supervision
from .seed import inicializar
from .services.seguridad import usuario_actual


@asynccontextmanager
async def ciclo_de_vida(_: FastAPI):
    inicializar()
    yield


app = FastAPI(
    title="GeoHeat COAC 2.0",
    description="API geoespacial de la COAC Padre Julián Lorente: KPIs, mapas de calor, Matriz 2x2, rutas y rastreo en vivo.",
    version="2.0.0",
    lifespan=ciclo_de_vida,
)
app.add_middleware(CORSMiddleware, allow_origins=ORIGENES_CORS, allow_methods=["*"], allow_headers=["*"])

# Solo /api/auth y /api/salud son públicos: todo lo demás exige sesión (RN-001).
app.include_router(auth.router)
for modulo in (dashboard, mapa, rutas_movil, analitica_ingesta, supervision, entidades):
    app.include_router(modulo.router, dependencies=[Depends(usuario_actual)])


@app.get("/api/salud", tags=["Sistema"])
def salud() -> dict:
    return {"estado": "ok", "version": app.version}
