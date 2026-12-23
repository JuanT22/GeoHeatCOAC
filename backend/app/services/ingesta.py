"""ETL de archivos institucionales (CU-003): lee, valida fila a fila, normaliza y actualiza.

Cada fila se valida por completo antes de tocar la base: una fila errónea se aísla con su
motivo y nunca deja cambios a medias ni detiene a las válidas.
"""
import csv
import io
import math
import re
import zipfile
from collections.abc import Callable, Iterator
from datetime import date, datetime
from typing import Any

from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import ahora
from ..models import Agencia, ArchivoCargaCSV, Barrio, IndicadorBarrio, PotencialSocio, ReglaDeNegocio
from ..schemas import PotencialSocioCrear, TipoDataset
from .auditoria import Actor, auditar
from .motor_geoespacial import leer_parametros, recalcular_matriz
from .territorio import mas_cercano, normalizar

MAX_BYTES = 25 * 1024 * 1024
MAX_FILAS = 50_000

_UBICACION = ["nombre_barrio", "canton", "latitud", "longitud"]
OBLIGATORIAS = {
    TipoDataset.CARTERA_MOROSIDAD: _UBICACION
    + ["monto_cartera_colocada", "numero_creditos_activos", "monto_cartera_vencida"],
    TipoDataset.DENSIDAD_INEC: _UBICACION + ["densidad_poblacional_inec", "numero_familias"],
    TipoDataset.POTENCIALES_SOCIOS: [
        "identificacion", "nombre_completo", "actividad_economica", "latitud", "longitud",
    ],
}
_ALTA_BARRIO = ["codigo_inec", "agencia", "parroquia", "provincia"]
OPCIONALES = {
    TipoDataset.CARTERA_MOROSIDAD: _ALTA_BARRIO
    + ["total_socios_activos", "total_potenciales_socios", "periodo_corte"],
    TipoDataset.DENSIDAD_INEC: _ALTA_BARRIO,
    TipoDataset.POTENCIALES_SOCIOS: [
        "nombre_barrio", "canton", "nombre_negocio", "telefono", "direccion_referencia", "ingresos_mensuales",
        "gastos_mensuales", "activos_totales", "pasivos_totales", "monto_credito_solicitado",
    ],
}
_ALIAS = {"lat": "latitud", "lng": "longitud", "lon": "longitud", "barrio": "nombre_barrio"}


class ArchivoInvalido(Exception):
    """El archivo completo no es procesable (formato, cabeceras o tamaño)."""


class FilaInvalida(Exception):
    pass


# --- Lectura --------------------------------------------------------------
def _cabecera(valor: Any) -> str:
    nombre = re.sub(r"[^A-Z0-9]+", "_", normalizar(valor)).strip("_").lower()
    return _ALIAS.get(nombre, nombre)


def _filas_csv(contenido: bytes) -> Iterator[list[Any]]:
    try:
        texto = contenido.decode("utf-8-sig")
    except UnicodeDecodeError:
        texto = contenido.decode("cp1252", errors="replace")  # CSV guardado desde Excel en español
    primera = texto.split("\n", 1)[0]
    delimitador = max(";,\t", key=primera.count)
    return csv.reader(io.StringIO(texto, newline=""), delimiter=delimitador)


def _filas_xlsx(contenido: bytes) -> Iterator[list[Any]]:
    try:
        libro = load_workbook(io.BytesIO(contenido), read_only=True, data_only=True)
    except (zipfile.BadZipFile, InvalidFileException, KeyError, ValueError, OSError) as error:
        raise ArchivoInvalido("El archivo .xlsx está dañado o no es un libro de Excel") from error
    return (list(f) for f in libro.worksheets[0].iter_rows(values_only=True))


def leer_filas(nombre: str, contenido: bytes, tipo: TipoDataset) -> list[tuple[int, dict[str, Any]]]:
    """Devuelve (número de fila en el archivo, datos por columna normalizada)."""
    if len(contenido) > MAX_BYTES:
        raise ArchivoInvalido(f"El archivo supera {MAX_BYTES // 1024 // 1024} MB")
    extension = nombre.lower().rsplit(".", 1)[-1]
    if extension not in ("csv", "xlsx"):
        raise ArchivoInvalido("Formato no admitido: use .csv o .xlsx")
    try:
        filas = _filas_csv(contenido) if extension == "csv" else _filas_xlsx(contenido)
        cabeceras = [_cabecera(c) for c in next(iter(filas), [])]
        if faltantes := [c for c in OBLIGATORIAS[tipo] if c not in cabeceras]:
            raise ArchivoInvalido(f"Faltan columnas obligatorias: {', '.join(faltantes)}")
        resultado = []
        for numero, fila in enumerate(filas, start=2):
            if not any(str(v).strip() for v in fila if v is not None):
                continue
            if len(resultado) == MAX_FILAS:
                raise ArchivoInvalido(f"El archivo supera {MAX_FILAS} filas")
            resultado.append((numero, {c: v for c, v in zip(cabeceras, fila) if c}))
    except csv.Error as error:
        raise ArchivoInvalido(f"CSV mal formado: {error}") from error
    if not resultado:
        raise ArchivoInvalido("El archivo no contiene filas de datos")
    return resultado


# --- Conversión de valores ------------------------------------------------
def _texto(datos: dict, campo: str) -> str:
    valor = datos.get(campo)
    if isinstance(valor, float) and valor.is_integer():
        valor = int(valor)
    return "" if valor is None else " ".join(str(valor).split())


def numero(valor: Any, campo: str) -> float:
    """Acepta 1234.56, 1234,56, 1.234,56, 1,234.56 y $1.234.567."""
    if isinstance(valor, (int, float)) and not isinstance(valor, bool):
        resultado = float(valor)
    else:
        texto = str(valor or "").replace("$", "").replace("%", "").replace(" ", "")
        if not texto:
            raise FilaInvalida(f"{campo} vacío")
        if "," in texto and "." in texto:
            miles = "." if texto.rfind(",") > texto.rfind(".") else ","
            texto = texto.replace(miles, "")
        elif texto.count(".") > 1 or texto.count(",") > 1:
            texto = texto.replace(".", "").replace(",", "")
        try:
            resultado = float(texto.replace(",", "."))
        except ValueError:
            raise FilaInvalida(f"{campo} no es numérico: '{valor}'") from None
    if not math.isfinite(resultado):
        raise FilaInvalida(f"{campo} no es un número finito")
    return resultado


def _no_negativo(datos: dict, campo: str) -> float:
    valor = numero(datos.get(campo), campo)
    if not 0 <= valor <= 1e12:
        raise FilaInvalida(f"{campo} fuera de rango: {valor}")
    return valor


def _entero(datos: dict, campo: str) -> int:
    valor = _no_negativo(datos, campo)
    if not valor.is_integer():
        raise FilaInvalida(f"{campo} debe ser entero: {valor}")
    return int(valor)


def _coordenadas(datos: dict) -> tuple[float, float]:
    lat, lng = numero(datos.get("latitud"), "latitud"), numero(datos.get("longitud"), "longitud")
    try:
        Barrio.validar_coordenadas(lat, lng)
    except ReglaDeNegocio as error:
        raise FilaInvalida(str(error)) from None
    return lat, lng


def _periodo(valor: Any, por_defecto: date) -> date:
    if valor is None or str(valor).strip() == "":
        return por_defecto
    if isinstance(valor, datetime):
        periodo = valor.date()
    elif isinstance(valor, date):
        periodo = valor
    else:
        try:
            periodo = date.fromisoformat(str(valor).strip())
        except ValueError:
            raise FilaInvalida(f"periodo_corte debe tener formato AAAA-MM-DD: '{valor}'") from None
    # Un periodo futuro quedaría como «vigente» y ocultaría todos los cortes reales siguientes.
    if periodo > ahora().date():
        raise FilaInvalida(f"periodo_corte en el futuro: {periodo}")
    return periodo


# --- Carga por tipo de dataset --------------------------------------------
class _Cargador:
    """Índices en memoria para no consultar la base por cada fila."""

    def __init__(self, db: Session, actor: Actor):
        self.db = db
        self.responsable = actor.perfil.nombre_completo if actor.perfil else actor.usuario
        self.agencias = {normalizar(a.nombre_agencia): a for a in db.scalars(select(Agencia))}
        self.barrios = list(db.scalars(select(Barrio)))
        self.por_codigo = {normalizar(b.codigo_inec): b for b in self.barrios}
        self.por_nombre = {(normalizar(b.canton), normalizar(b.nombre_barrio)): b for b in self.barrios}
        self.indicadores: dict[int, dict[date, IndicadorBarrio]] = {}
        for ind in db.scalars(select(IndicadorBarrio)):
            self.indicadores.setdefault(ind.barrio_id, {})[ind.periodo_corte] = ind
        self.periodo = IndicadorBarrio.periodo_por_defecto(db.scalar(select(func.max(IndicadorBarrio.periodo_corte))))
        self.identificaciones = set(db.scalars(select(PotencialSocio.identificacion)))
        self.parametros = leer_parametros(db)

    def _buscar_barrio(self, datos: dict) -> Barrio | None:
        if codigo := normalizar(_texto(datos, "codigo_inec")):
            if barrio := self.por_codigo.get(codigo):
                return barrio
        return self.por_nombre.get((normalizar(datos.get("canton")), normalizar(datos.get("nombre_barrio"))))

    def _barrio_o_alta(self, datos: dict, lat: float, lng: float) -> Barrio:
        """Barrio homologado; si es nuevo se crea, lo que exige `codigo_inec` y `agencia`."""
        if barrio := self._buscar_barrio(datos):
            return barrio
        nombre, canton, codigo = (_texto(datos, c) for c in ("nombre_barrio", "canton", "codigo_inec"))
        if not nombre or not canton:
            raise FilaInvalida("nombre_barrio y canton son obligatorios")
        agencia = self.agencias.get(normalizar(datos.get("agencia")))
        if len(codigo) > 20:
            raise FilaInvalida("codigo_inec admite hasta 20 caracteres")
        if not codigo or agencia is None:
            raise FilaInvalida(f"Barrio no registrado: '{nombre}' ({canton}). Para crearlo indique codigo_inec y agencia")
        barrio = Barrio(
            agencia_id=agencia.id, codigo_inec=codigo, nombre_barrio=nombre[:120], canton=canton[:80],
            parroquia=_texto(datos, "parroquia")[:80], provincia=_texto(datos, "provincia")[:80] or agencia.provincia,
            latitud=lat, longitud=lng,
        )
        self.db.add(barrio)
        self.db.flush()
        self.barrios.append(barrio)
        self.por_codigo[normalizar(codigo)] = barrio
        self.por_nombre[(normalizar(canton), normalizar(nombre))] = barrio
        return barrio

    def _indicador(self, barrio: Barrio, periodo: date) -> IndicadorBarrio:
        """Indicador del periodo; si es nuevo hereda socios y potenciales del corte anterior."""
        historico = self.indicadores.setdefault(barrio.id, {})
        if periodo not in historico:
            anterior = historico[max(historico)] if historico else None
            historico[periodo] = IndicadorBarrio(
                barrio_id=barrio.id,
                periodo_corte=periodo,
                monto_cartera_colocada=0,
                numero_creditos_activos=0,
                monto_cartera_vencida=0,
                indice_morosidad_porcentaje=0,
                total_socios_activos=anterior.total_socios_activos if anterior else 0,
                total_potenciales_socios=anterior.total_potenciales_socios if anterior else 0,
            )
            self.db.add(historico[periodo])
        return historico[periodo]

    def cartera(self, datos: dict) -> None:
        lat, lng = _coordenadas(datos)
        cartera, vencida = _no_negativo(datos, "monto_cartera_colocada"), _no_negativo(datos, "monto_cartera_vencida")
        creditos = _entero(datos, "numero_creditos_activos")
        try:
            IndicadorBarrio.validar_cartera(cartera, vencida)
        except ReglaDeNegocio as error:
            raise FilaInvalida(str(error)) from None
        periodo = _periodo(datos.get("periodo_corte"), self.periodo)
        opcionales = {
            campo: _entero(datos, campo)
            for campo in ("total_socios_activos", "total_potenciales_socios")
            if _texto(datos, campo)
        }
        ind = self._indicador(self._barrio_o_alta(datos, lat, lng), periodo)
        ind.registrar_cartera(cartera, vencida, creditos)
        for campo, valor in opcionales.items():
            setattr(ind, campo, valor)

    def densidad(self, datos: dict) -> None:
        lat, lng = _coordenadas(datos)
        densidad, familias = _no_negativo(datos, "densidad_poblacional_inec"), _entero(datos, "numero_familias")
        barrio = self._barrio_o_alta(datos, lat, lng)
        barrio.densidad_poblacional_inec, barrio.numero_familias = densidad, familias
        if not self.indicadores.get(barrio.id):
            self._indicador(barrio, self.periodo)

    def potenciales(self, datos: dict) -> None:
        lat, lng = _coordenadas(datos)
        identificacion = _texto(datos, "identificacion")
        if len(identificacion) in (9, 12):  # Excel elimina el cero inicial de cédulas y RUC
            identificacion = "0" + identificacion
        montos = {
            c: _no_negativo(datos, c)
            for c in ("ingresos_mensuales", "gastos_mensuales", "activos_totales", "pasivos_totales", "monto_credito_solicitado")
            if _texto(datos, c)
        }
        try:
            ficha = PotencialSocioCrear(
                identificacion=identificacion,
                nombre_completo=_texto(datos, "nombre_completo"),
                actividad_economica=normalizar(datos.get("actividad_economica")),
                latitud=lat,
                longitud=lng,
                nombre_negocio=_texto(datos, "nombre_negocio"),
                telefono=_texto(datos, "telefono"),
                direccion_referencia=_texto(datos, "direccion_referencia"),
                origen_registro="CSV",
                **montos,
            )
        except ValidationError as error:
            raise FilaInvalida("; ".join(f"{e['loc'][0]}: {e['msg']}" for e in error.errors())) from None
        if identificacion in self.identificaciones:
            raise FilaInvalida(f"Identificación duplicada: {identificacion}")
        cercano = mas_cercano(self.barrios, lat, lng)
        barrio = self._buscar_barrio(datos) or (cercano[0] if cercano else None)
        if barrio is None:
            raise FilaInvalida("No hay barrios registrados para homologar el prospecto")
        prospecto = PotencialSocio(**ficha.model_dump(exclude={"barrio_id"}), barrio_id=barrio.id)
        prospecto.registrado_por = self.responsable
        prospecto.actualizar_capacidad_pago(self.parametros.factor_capacidad_pago)
        self.db.add(prospecto)
        self.identificaciones.add(identificacion)
        historico = self.indicadores.get(barrio.id)
        vigente = historico[max(historico)] if historico else self._indicador(barrio, self.periodo)
        vigente.ajustar_potenciales(+1)


def procesar(db: Session, actor: Actor, nombre: str, contenido: bytes, tipo: TipoDataset) -> ArchivoCargaCSV:
    carga = ArchivoCargaCSV(
        nombre_archivo=nombre[:255], tipo_dataset=tipo.value, usuario_responsable=actor.usuario, errores=[]
    )
    db.add(carga)
    try:
        filas = leer_filas(nombre, contenido, tipo)
    except ArchivoInvalido as error:
        carga.rechazar(str(error))
        auditar(db, actor, "CARGA_RECHAZADA", "ArchivoCargaCSV", f"{nombre}: {error}")
        db.commit()
        raise

    carga.estado_procesamiento = ArchivoCargaCSV.PROCESANDO
    cargador = _Cargador(db, actor)
    cargar_fila: Callable[[dict], None] = {
        TipoDataset.CARTERA_MOROSIDAD: cargador.cartera,
        TipoDataset.DENSIDAD_INEC: cargador.densidad,
        TipoDataset.POTENCIALES_SOCIOS: cargador.potenciales,
    }[tipo]
    errores = []
    for numero_fila, datos in filas:
        try:
            cargar_fila(datos)
        except FilaInvalida as error:
            legibles = {k: "" if v is None else str(v) for k, v in datos.items()}
            errores.append({"fila": numero_fila, "motivo": str(error), "datos": legibles})

    carga.registrar_resultado(len(filas), errores)
    recalcular_matriz(db)
    auditar(
        db, actor, "CARGA_ARCHIVO", "ArchivoCargaCSV",
        f"{nombre} ({tipo.value}): {carga.filas_validas} filas válidas, {carga.filas_con_error} con error",
    )
    db.commit()
    return carga


def errores_a_csv(carga: ArchivoCargaCSV) -> str:
    columnas = list(dict.fromkeys(c for e in carga.errores for c in e["datos"]))
    salida = io.StringIO()
    escritor = csv.writer(salida)
    escritor.writerow(["fila", "motivo", *columnas])

    def seguro(valor: str) -> str:  # evita que Excel ejecute una celda como fórmula
        es_numero = re.fullmatch(r"[-+]?[\d.,]+", valor)
        return f"'{valor}" if valor[:1] in ("=", "+", "-", "@") and not es_numero else valor

    for e in carga.errores:
        escritor.writerow([e["fila"], e["motivo"], *(seguro(e["datos"].get(c, "")) for c in columnas)])
    return "﻿" + salida.getvalue()
