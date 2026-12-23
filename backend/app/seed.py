"""Carga inicial de demostración. Se ejecuta sola al arrancar FastAPI.

- Base vacía: crea tablas y datos. Solo faltan usuarios: los agrega sin tocar el resto.
- Esquema antiguo (faltan columnas): guarda una copia `geoheat.respaldo-<fecha>.db` y recrea la base.

Para volver al estado inicial (borra TODO, incluida la bitácora):
    python -m app.seed --reset
"""
import logging
import random
import sqlite3
import sys
from datetime import date, datetime, time, timedelta
from pathlib import Path

from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from .config import CLAVE_DEMO
from .database import Base, SessionLocal, ahora, engine
from .datos_semilla import AGENCIAS, BARRIOS, PROSPECTOS, RUTAS, RUTAS_HISTORICAS, USUARIOS, ZONAS
from .linea_base import POR_AGENCIA
from .models import (
    Agencia,
    Barrio,
    HistorialTrackingOficial,
    IndicadorBarrio,
    ParametroAnalitico,
    PotencialSocio,
    UbicacionOficialVivo,
    Usuario,
    ZonaComercial,
)
from .services.auditoria import Actor, auditar
from .services.motor_geoespacial import DESCRIPCION_PARAMETROS, Parametros
from .services.rutas import crear_ruta
from .services.seguimiento import avanzar, registrar_puntos, siguiente_parada, tramo_hacia
from .services.seguridad import hashear, sincronizar_oficial

registro = logging.getLogger("uvicorn.error")
MESES_HISTORIA = 6


def _cierres_de_mes(hoy: date, cantidad: int) -> list[date]:
    cierres, cursor = [], hoy
    for _ in range(cantidad):
        cursor = cursor.replace(day=1) - timedelta(days=1)
        cierres.append(cursor)
    return cierres[::-1]


def _sembrar_territorio(db: Session, azar: random.Random) -> tuple[dict[str, Agencia], dict[tuple[str, str], Barrio]]:
    zonas = {c: ZonaComercial(codigo_zona=c, nombre_zona=n, descripcion=d) for c, n, d in ZONAS}
    db.add_all(zonas.values())
    agencias = {
        a["nombre"]: Agencia(
            zona=zonas[a["zona"]], nombre_agencia=a["nombre"], canton=a["canton"], provincia=a["provincia"],
            direccion=a["direccion"], latitud=a["lat"], longitud=a["lng"], meta_cartera_mensual=a["meta"],
        )
        for a in AGENCIAS
    }
    db.add_all(agencias.values())

    periodos = _cierres_de_mes(ahora().date(), MESES_HISTORIA)
    barrios = {}
    for b in BARRIOS:
        barrio = Barrio(
            agencia=agencias[b["agencia"]], codigo_inec=b["codigo"], nombre_barrio=b["nombre"], parroquia=b["parroquia"],
            canton=b["canton"], provincia=b["provincia"], latitud=b["lat"], longitud=b["lng"], radio_metros=b["radio"],
            densidad_poblacional_inec=b["densidad"], numero_familias=b["familias"],
        )
        db.add(barrio)
        barrios[(b["agencia"], b["nombre"])] = barrio

        # Los pesos se normalizan para que el promedio por barrio de cada agencia sea el real.
        hermanos = [x for x in BARRIOS if x["agencia"] == b["agencia"]]
        real = POR_AGENCIA[b["agencia"]]
        relativo = lambda campo: b[campo] * len(hermanos) / sum(x[campo] for x in hermanos)  # noqa: E731
        cartera_hoy = real["cartera"] / real["barrios"] * relativo("peso_cartera")
        creditos_hoy = real["creditos"] / real["barrios"] * relativo("peso_creditos")
        tendencia_mora = azar.uniform(-0.04, 0.07)
        for antiguedad, periodo in zip(range(MESES_HISTORIA - 1, -1, -1), periodos):
            factor = (1 - azar.uniform(0.010, 0.022)) ** antiguedad
            cartera = round(cartera_hoy * factor, 2)
            vencida = round(cartera * b["mora"] * (1 + tendencia_mora * antiguedad) / 100, 2)
            indicador = IndicadorBarrio(
                barrio=barrio,
                periodo_corte=periodo,
                monto_cartera_colocada=cartera,
                numero_creditos_activos=max(1, round(creditos_hoy * factor)),
                monto_cartera_vencida=vencida,
                indice_morosidad_porcentaje=IndicadorBarrio.calcular_morosidad(cartera, vencida),
                total_socios_activos=max(1, round(b["socios"] * factor)),
                total_potenciales_socios=b["potenciales"],
            )
            indicador.aplicar_clasificacion(Parametros(), barrio)
            db.add(indicador)
    db.flush()
    return agencias, barrios


def _sembrar_prospectos(db: Session, azar: random.Random, barrios: list[Barrio]) -> None:
    oficiales = {r["agencia"]: r["oficial"] for r in RUTAS}
    estados = ["NUEVO", "EN_EVALUACION", "APROBADO", "NUEVO", "EN_EVALUACION", "DESCARTADO"]
    rangos = {"MICROEMPRESA": (900, 2600), "COMERCIO": (1400, 4200), "AGROPECUARIO": (700, 2400), "SERVICIOS": (800, 2800)}
    for i, (nombre, negocio, actividad) in enumerate(PROSPECTOS):
        barrio = barrios[i % len(barrios)]
        ingresos = round(azar.uniform(*rangos[actividad]), -1)
        gastos = round(ingresos * azar.uniform(0.52, 0.80), -1)
        activos = round(ingresos * azar.uniform(6, 16), -2)
        prospecto = PotencialSocio(
            barrio=barrio,
            identificacion=f"99{i + 1:08d}",
            nombre_completo=nombre,
            nombre_negocio=negocio,
            telefono=f"0990000{i + 1:03d}",
            actividad_economica=actividad,
            latitud=round(barrio.latitud + azar.uniform(-0.0018, 0.0018), 6),
            longitud=round(barrio.longitud + azar.uniform(-0.0018, 0.0018), 6),
            direccion_referencia=f"Sector {barrio.nombre_barrio}, {barrio.canton}",
            ingresos_mensuales=ingresos,
            gastos_mensuales=gastos,
            activos_totales=activos,
            pasivos_totales=round(activos * azar.uniform(0.08, 0.45), -2),
            monto_credito_solicitado=round(ingresos * azar.uniform(2, 5), -2),
            estado_prospecto=estados[i % len(estados)],
            registrado_por=oficiales.get(barrio.agencia.nombre_agencia, "Administración BI"),
            origen_registro=["MOVIL_CAMPO", "MOVIL_CAMPO", "WEB", "CSV"][i % 4],
            fecha_registro=ahora() - timedelta(days=azar.randint(1, 60), minutes=azar.randint(0, 500)),
        )
        prospecto.actualizar_capacidad_pago(Parametros().factor_capacidad_pago)
        db.add(prospecto)


def _sembrar_historial(db: Session, agencias: dict[str, Agencia], barrios: dict[tuple[str, str], Barrio]) -> None:
    for r in RUTAS_HISTORICAS:
        dia = ahora().date() - timedelta(weeks=r["semanas"])
        paradas = [(barrios[(r["agencia"], nombre)].id, None) for nombre in r["paradas"]]
        ruta = crear_ruta(db, agencias[r["agencia"]], r["oficial"], paradas, dia, "Ruta histórica de demostración")
        ruta.estado = "COMPLETADA"
        for visita in ruta.visitas:
            if visita.barrio.nombre_barrio in r["omitidas"]:
                continue
            visita.estado_visita = "VISITADO"
            dia_visita = ruta.fecha_inicio + timedelta(days=visita.orden_secuencial - 1)
            visita.hora_checkin = datetime.combine(dia_visita, time(9, 20))
            visita.lat_checkin, visita.lng_checkin = visita.barrio.latitud, visita.barrio.longitud
            visita.prospectos_captados = 1 + visita.orden_secuencial % 3


def _sembrar_rutas(db: Session, agencias: dict[str, Agencia], barrios: dict[tuple[str, str], Barrio]) -> None:
    for r in RUTAS:
        agencia = agencias[r["agencia"]]
        paradas = [(barrios[(r["agencia"], nombre)].id, gestion) for nombre, gestion in r["paradas"]]
        ruta = crear_ruta(db, agencia, r["oficial"], paradas, observaciones=r["observaciones"])
        ruta.estado = r["estado"]
        if r["estado"] != "EN_CURSO":
            continue
        oficial = UbicacionOficialVivo(
            oficial_nombre=r["oficial"], agencia=agencia, hoja_ruta_activa=ruta, latitud=agencia.latitud,
            longitud=agencia.longitud, velocidad_kmh=28, bateria_porcentaje=r["bateria"], estado_actividad="EN_RUTA",
        )
        db.add(oficial)
        db.flush()

        puntos = [(agencia.latitud, agencia.longitud)]
        for visita in ruta.visitas[: r["visitadas"]]:
            puntos += tramo_hacia(ruta, visita)[1:]
            visita.estado_visita = "VISITADO"
            visita.hora_checkin = ahora() - timedelta(minutes=35)
            visita.lat_checkin, visita.lng_checkin = puntos[-1]
            visita.prospectos_captados = 2
            visita.observaciones_campo = "Visita inicial de demostración"
        puntos += avanzar(tramo_hacia(ruta, siguiente_parada(ruta)), puntos[-1])
        registrar_puntos(db, oficial, puntos)
        db.flush()
        traza = db.scalars(
            select(HistorialTrackingOficial)
            .where(HistorialTrackingOficial.oficial_id == oficial.id)
            .order_by(HistorialTrackingOficial.id)
        ).all()
        for i, punto in enumerate(traza):  # reparte la traza en los últimos 45 minutos
            punto.timestamp = ahora() - timedelta(minutes=45 * (1 - (i + 1) / len(traza)))


def _sembrar_usuarios(db: Session) -> None:
    agencias = {a.nombre_agencia: a for a in db.scalars(select(Agencia))}
    for u in USUARIOS:
        usuario = Usuario(
            username=u["username"], nombre_completo=u["nombre"], cargo=u["cargo"], rol=u["rol"],
            agencia=agencias[u["agencia"]] if u["agencia"] else None, password_hash=hashear(CLAVE_DEMO),
        )
        db.add(usuario)
        sincronizar_oficial(db, usuario)


def sembrar(db: Session) -> bool:
    """Puebla la base si está vacía. Devuelve si insertó datos."""
    if db.scalar(select(ZonaComercial.id).limit(1)) is not None:
        if db.scalar(select(Usuario.id).limit(1)) is None:
            _sembrar_usuarios(db)
            auditar(db, Actor("sistema", ""), "CARGA_INICIAL", "Usuario", "Usuarios de demostración")
            db.commit()
        return False
    azar = random.Random(2026)  # reproducible: la demostración es siempre la misma
    valores = Parametros()
    db.add_all(
        ParametroAnalitico(clave_parametro=clave, descripcion=texto, valor_numerico=getattr(valores, clave))
        for clave, texto in DESCRIPCION_PARAMETROS.items()
    )
    agencias, barrios = _sembrar_territorio(db, azar)
    _sembrar_prospectos(db, azar, list(barrios.values()))
    _sembrar_historial(db, agencias, barrios)
    _sembrar_rutas(db, agencias, barrios)
    _sembrar_usuarios(db)
    auditar(db, Actor("sistema", ""), "CARGA_INICIAL", "Sistema", "Datos de demostración GeoHeat COAC 2.0")
    db.commit()
    return True


def _esquema_desactualizado() -> list[str]:
    """Columnas del modelo que faltan en tablas ya existentes (create_all no las agrega)."""
    inspector = inspect(engine)
    existentes = set(inspector.get_table_names())
    faltantes = []
    for tabla in Base.metadata.sorted_tables:
        if tabla.name in existentes:
            columnas = {c["name"] for c in inspector.get_columns(tabla.name)}
            faltantes += [f"{tabla.name}.{c.name}" for c in tabla.columns if c.name not in columnas]
    return faltantes


def _respaldar() -> Path | None:
    if not engine.url.database or not Path(engine.url.database).is_file():
        return None
    original = Path(engine.url.database)
    copia = original.with_name(f"{original.stem}.respaldo-{ahora():%Y%m%d-%H%M%S}.db")
    origen, destino = sqlite3.connect(original), sqlite3.connect(copia)
    try:
        origen.backup(destino)
    finally:
        origen.close()
        destino.close()
    return copia


def inicializar(reset: bool = False) -> bool:
    if faltantes := _esquema_desactualizado():
        copia = _respaldar()
        registro.warning("Esquema antiguo (faltan %s). Base recreada; copia en %s", ", ".join(faltantes), copia)
        reset = True
    if reset:
        Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        return sembrar(db)


if __name__ == "__main__":
    insertado = inicializar(reset="--reset" in sys.argv)
    print("Base sembrada" if insertado else "La base ya tenía datos; use --reset para reiniciarla")
