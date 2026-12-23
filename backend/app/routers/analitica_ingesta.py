from dataclasses import asdict, replace

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Agencia, ArchivoCargaCSV, ZonaComercial
from ..schemas import SimulacionEntrada, TipoDataset
from ..services import ingesta
from ..services.auditoria import Actor
from ..services.motor_geoespacial import indicadores_actuales, leer_parametros, simular
from ..services.seguridad import requiere
from ..services.territorio import obtener

router = APIRouter(prefix="/api")


@router.post("/analitica/simular", tags=["Analítica"])
def simular_escenario(datos: SimulacionEntrada, db: Session = Depends(get_db)) -> dict:
    """Simulador What-If: compara la matriz vigente con la de los umbrales recibidos. No persiste nada."""
    if datos.zona_id is not None:
        obtener(db, ZonaComercial, datos.zona_id)
    if datos.agencia_id is not None:
        obtener(db, Agencia, datos.agencia_id)
    vigentes = leer_parametros(db)
    umbrales = datos.model_dump(
        include={"umbral_mora_max", "umbral_densidad_inec", "peso_prospectos"}, exclude_none=True
    )
    filas = indicadores_actuales(db, datos.zona_id, datos.agencia_id)
    return {
        "parametros_vigentes": asdict(vigentes),
        "parametros_simulados": asdict(replace(vigentes, **umbrales)) | {"incremento_meta_pct": datos.incremento_meta_pct},
        **simular(filas, vigentes, replace(vigentes, **umbrales), datos.incremento_meta_pct),
    }


def _resumen(carga: ArchivoCargaCSV, max_errores: int = 0) -> dict:
    return {
        "id": carga.id,
        "nombre_archivo": carga.nombre_archivo,
        "tipo_dataset": carga.tipo_dataset,
        "total_filas": carga.total_filas,
        "filas_validas": carga.filas_validas,
        "filas_con_error": carga.filas_con_error,
        "estado_procesamiento": carga.estado_procesamiento,
        "usuario_responsable": carga.usuario_responsable,
        "fecha_carga": carga.fecha_carga,
        "errores": [{"fila": e["fila"], "motivo": e["motivo"]} for e in carga.errores[:max_errores]],
    }


@router.post("/ingesta/procesar", tags=["Ingesta"])
def procesar_archivo(
    archivo: UploadFile = File(...),
    tipo_dataset: TipoDataset = Form(TipoDataset.CARTERA_MOROSIDAD),
    db: Session = Depends(get_db),
    actor: Actor = Depends(requiere("ingesta:procesar")),
) -> dict:
    """Carga un .csv o .xlsx. Las filas inválidas se aíslan sin detener a las válidas (RF-004)."""
    contenido = archivo.file.read(ingesta.MAX_BYTES + 1)
    try:
        carga = ingesta.procesar(db, actor, archivo.filename or "sin_nombre", contenido, tipo_dataset)
    except ingesta.ArchivoInvalido as error:
        raise HTTPException(422, str(error)) from None
    return _resumen(carga, max_errores=100)


@router.get("/ingesta/cargas", tags=["Ingesta"])
def listar_cargas(db: Session = Depends(get_db), _: Actor = Depends(requiere("ingesta:procesar"))) -> list[dict]:
    consulta = select(ArchivoCargaCSV).order_by(ArchivoCargaCSV.id.desc()).limit(100)
    return [_resumen(c) for c in db.scalars(consulta)]


@router.get("/ingesta/cargas/{id_}/errores", tags=["Ingesta"])
def descargar_errores(id_: int, db: Session = Depends(get_db), _: Actor = Depends(requiere("ingesta:procesar"))) -> Response:
    """CSV con las filas rechazadas y su motivo, listo para corregir y volver a cargar."""
    carga = obtener(db, ArchivoCargaCSV, id_)
    return Response(
        ingesta.errores_a_csv(carga),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="errores_carga_{id_}.csv"'},
    )


@router.get("/ingesta/plantilla/{tipo_dataset}", tags=["Ingesta"])
def descargar_plantilla(tipo_dataset: TipoDataset) -> Response:
    columnas = ingesta.OBLIGATORIAS[tipo_dataset] + ingesta.OPCIONALES[tipo_dataset]
    return Response(
        "﻿" + ",".join(columnas) + "\r\n",
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="plantilla_{tipo_dataset.value.lower()}.csv"'},
    )
