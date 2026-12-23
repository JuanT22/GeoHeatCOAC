"""Autenticación (CU-001), permisos por rol, filtros de RF-007, supervisión (RF-011) y migración."""
import sqlite3
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import jwt
import pytest
from sqlalchemy import select, text

from app import config
from app.database import engine
from app.models import DetalleVisitaRuta, HojaRutaSemanal, Usuario
from app.seed import inicializar
from app.services import seguridad
from app.services.supervision import dictaminar

CLAVE = config.CLAVE_DEMO


def login(client, username, password=CLAVE):
    return client.post("/api/auth/login", json={"username": username, "password": password})


def como(client, username, password=CLAVE):
    """Cabeceras de sesión de otro usuario, para usarlas petición a petición."""
    return {"Authorization": f"Bearer {login(client, username, password).json()['access_token']}"}


def agencia_id(client, nombre):
    return next(a["id"] for a in client.get("/api/agencias").json() if a["nombre_agencia"] == nombre)


def eventos(client, tipo):
    return client.get("/api/bitacora", params={"tipo_evento": tipo}).json()


# --- Inicio de sesión -----------------------------------------------------
def test_perfiles_demo_permiten_acceso_de_un_clic(client):
    perfiles = client.get("/api/auth/perfiles-demo", headers={"Authorization": ""}).json()
    assert [(p["username"], p["nombre_completo"], p["rol"]) for p in perfiles] == [
        ("admin.bi", "Valeria Torres", "ADMIN_BI"),
        ("jefe.norte", "Carlos Mendoza", "JEFE_AGENCIA"),
        ("oficial.loja", "Diego Armijos", "OFICIAL_CREDITO"),
        ("supervisor.met", "Lucía Ordóñez", "SUPERVISOR_METODOLOGICO"),
    ]
    for p in perfiles:
        r = login(client, p["username"], p["password"])
        assert r.status_code == 200 and r.json()["usuario"]["rol"] == p["rol"]


def test_login_devuelve_token_rol_y_permisos(client):
    r = login(client, " Oficial.Loja ").json()
    assert r["token_type"] == "bearer"
    assert r["usuario"]["agencia"] == "Oficina Norte" and r["usuario"]["ultimo_acceso"]
    assert set(r["usuario"]["permisos"]) == {"prospectos:registrar", "prospectos:editar", "campo:operar"}
    yo = client.get("/api/auth/me", headers={"Authorization": f"Bearer {r['access_token']}"}).json()
    assert yo == r["usuario"]
    demo = next(o for o in client.get("/api/movil/en-vivo").json()["oficiales"] if o["id"] == yo["oficial_id"])
    assert demo["oficial_nombre"] == "Diego Armijos" and demo["hoja_ruta"]["paradas"][0]["nombre_barrio"] == "San Sebastián"
    assert eventos(client, "INICIO_SESION")[0]["usuario_responsable"] == "oficial.loja"


def test_3a_credenciales_invalidas_no_revelan_que_campo_fallo(client):
    clave_mala, usuario_malo = login(client, "jefe.norte", "incorrecta"), login(client, "no.existe", "incorrecta")
    assert clave_mala.status_code == usuario_malo.status_code == 401
    assert clave_mala.json() == usuario_malo.json()
    assert len(eventos(client, "LOGIN_FALLIDO")) == 2
    assert login(client, "jefe.norte", "x" * 150).status_code == 401, "más de 72 bytes no debe romper bcrypt"


def test_3b_bloqueo_tras_tres_intentos_y_desbloqueo(client, db):
    for _ in range(3):
        assert login(client, "jefe.norte", "incorrecta").status_code == 401
    assert login(client, "jefe.norte").status_code == 423, "ni con la clave correcta"
    assert len(eventos(client, "CUENTA_BLOQUEADA")) == 1

    bloqueados = [u for u in client.get("/api/usuarios").json() if u["bloqueado_hasta"]]
    assert [u["username"] for u in bloqueados] == ["jefe.norte"]
    id_ = bloqueados[0]["id"]
    assert client.put(f"/api/usuarios/{id_}", json={"activo": True}).json()["bloqueado_hasta"] is None
    assert len(eventos(client, "CUENTA_DESBLOQUEADA")) == 1
    assert login(client, "jefe.norte").status_code == 200, "el administrador lo desbloquea"

    for _ in range(3):
        login(client, "jefe.norte", "incorrecta")
    db.execute(text("UPDATE usuarios SET bloqueado_hasta = datetime(bloqueado_hasta, '-16 minutes') || '.000000'"))
    db.commit()
    assert login(client, "jefe.norte").status_code == 200, "el bloqueo vence a los 15 minutos"


def test_un_acierto_reinicia_el_contador(client):
    for _ in range(3):
        login(client, "jefe.norte", "incorrecta")
        login(client, "jefe.norte", "incorrecta")
        assert login(client, "jefe.norte").status_code == 200


def test_tokens_invalidos(client):
    ayer = datetime.now(timezone.utc) - timedelta(days=1)
    falsos = {
        "": None,
        "basura": "basura",
        "expirado": jwt.encode({"sub": "1", "exp": ayer}, config.SECRETO_JWT, "HS256"),
        "otra firma": jwt.encode({"sub": "1", "exp": ayer + timedelta(days=9)}, "x" * 40, "HS256"),
        "sin expiración": jwt.encode({"sub": "1"}, config.SECRETO_JWT, "HS256"),
        "sin firma": jwt.encode({"sub": "1", "exp": ayer + timedelta(days=9)}, None, "none"),
    }
    for nombre, token in falsos.items():
        r = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}" if token else ""})
        assert r.status_code == 401, nombre


def test_con_modo_demo_apagado_la_clave_publica_no_sirve(client, monkeypatch):
    monkeypatch.setattr(seguridad, "MODO_DEMO", False)
    assert login(client, "admin.bi").status_code == 401


# --- Permisos -------------------------------------------------------------
PUBLICOS = {"/api/auth/login", "/api/auth/perfiles-demo", "/api/salud"}


def test_todo_endpoint_no_publico_exige_sesion(client):
    rutas = client.get("/openapi.json").json()["paths"]
    for ruta, metodos in rutas.items():
        if ruta in PUBLICOS:
            continue
        url = ruta.replace("{tipo_dataset}", "DENSIDAD_INEC").replace("{id_}", "1").replace("{oficial_id}", "1")
        for metodo in metodos:
            r = client.request(metodo, url, headers={"Authorization": ""})
            assert r.status_code == 401, f"{metodo.upper()} {ruta}"


@pytest.mark.parametrize(
    ("metodo", "url", "permitidos"),
    [
        ("post", "/api/ingesta/procesar", {"admin.bi"}),
        ("get", "/api/ingesta/cargas", {"admin.bi"}),
        ("put", "/api/parametros/999", {"admin.bi"}),
        ("post", "/api/barrios", {"admin.bi"}),
        ("get", "/api/usuarios", {"admin.bi"}),
        ("get", "/api/bitacora", {"admin.bi"}),
        ("post", "/api/rutas", {"admin.bi", "jefe.norte"}),
        ("post", "/api/rutas/generar-optima", {"admin.bi", "jefe.norte"}),
        ("post", "/api/potenciales-socios", {"admin.bi", "oficial.loja"}),
        ("delete", "/api/potenciales-socios/999", {"admin.bi"}),
        ("post", "/api/movil/checkin", {"admin.bi", "oficial.loja"}),
        ("post", "/api/movil/ubicacion", {"admin.bi", "oficial.loja"}),
        ("get", "/api/supervision/reporte", {"admin.bi", "jefe.norte", "supervisor.met"}),
        ("get", "/api/dashboard/kpis", {"admin.bi", "jefe.norte", "oficial.loja", "supervisor.met"}),
        ("get", "/api/mapa/calor", {"admin.bi", "jefe.norte", "oficial.loja", "supervisor.met"}),
    ],
)
def test_permisos_por_rol(client, metodo, url, permitidos):
    for usuario in ("admin.bi", "jefe.norte", "oficial.loja", "supervisor.met"):
        cuerpo = {} if metodo in ("get", "delete") else {"json": {}}
        estado = client.request(metodo, url, headers=como(client, usuario), **cuerpo).status_code
        # Con permiso la petición avanza hasta la validación (422/404) o se completa (200).
        assert (estado != 403) == (usuario in permitidos), f"{usuario}: {estado}"


def test_jefe_solo_planifica_en_su_agencia(client):
    jefe = como(client, "jefe.norte")
    cuerpo = {"agencia_id": agencia_id(client, "Catamayo"), "oficial_credito": "Diego Armijos"}
    assert client.post("/api/rutas/generar-optima", json=cuerpo, headers=jefe).status_code == 403
    cuerpo["agencia_id"] = agencia_id(client, "Oficina Norte")
    assert client.post("/api/rutas/generar-optima", json=cuerpo, headers=jefe).status_code == 201
    assert eventos(client, "RUTA_OPTIMA")[0]["usuario_responsable"] == "jefe.norte"


def test_oficial_solo_opera_su_recorrido_y_su_agencia(client):
    oficial = como(client, "oficial.loja")
    propio_id = client.get("/api/auth/me", headers=oficial).json()["oficial_id"]
    vivos = client.get("/api/movil/en-vivo").json()["oficiales"]
    propio = next(o for o in vivos if o["id"] == propio_id)
    ajeno = next(o for o in vivos if o["id"] != propio_id)

    def checkin(o):
        cuerpo = {"oficial_id": o["id"], "detalle_visita_id": o["siguiente_parada_id"], "latitud": -4.01, "longitud": -79.2}
        return client.post("/api/movil/checkin", json=cuerpo, headers=oficial).status_code

    assert (checkin(ajeno), checkin(propio)) == (403, 200)
    assert eventos(client, "CHECKIN_GPS")[0]["usuario_responsable"] == "oficial.loja"
    posicion = {"oficial_id": ajeno["id"], "latitud": -4.0, "longitud": -79.2}
    assert client.post("/api/movil/ubicacion", json=posicion, headers=oficial).status_code == 403

    ficha = {"identificacion": "9988888888", "nombre_completo": "Prospecto", "actividad_economica": "COMERCIO"}
    en_loja, en_pinas = {"latitud": -3.9717, "longitud": -79.2039}, {"latitud": -3.6728, "longitud": -79.6758}
    assert client.post("/api/potenciales-socios", json=ficha | en_pinas, headers=oficial).status_code == 403
    creado = client.post("/api/potenciales-socios", json=ficha | en_loja, headers=oficial)
    assert creado.status_code == 201 and creado.json()["registrado_por"] == "Diego Armijos"


# --- Administración de usuarios -------------------------------------------
def test_administracion_de_usuarios(client):
    norte = agencia_id(client, "Oficina Norte")
    nuevo = {
        "username": "Ana.Campo", "nombre_completo": "Ana Campo", "rol": "OFICIAL_CREDITO",
        "agencia_id": norte, "password": "clave-segura-1",
    }
    assert client.post("/api/usuarios", json=nuevo | {"agencia_id": None}).status_code == 422
    assert client.post("/api/usuarios", json=nuevo | {"password": "corta"}).status_code == 422
    creado = client.post("/api/usuarios", json=nuevo)
    assert creado.status_code == 201 and "password" not in creado.text
    assert client.post("/api/usuarios", json=nuevo).status_code == 409

    sesion = como(client, "ana.campo", "clave-segura-1")
    oficial_id = client.get("/api/auth/me", headers=sesion).json()["oficial_id"]
    assert oficial_id, "un oficial nuevo queda listo para el rastreo"

    ruta = client.post("/api/rutas/generar-optima", json={"agencia_id": norte, "oficial_credito": "Ana Campo"}).json()
    url = f"/api/usuarios/{creado.json()['id']}"
    assert client.put(url, json={"nombre_completo": "Ana Campos"}).status_code == 200
    assert client.get(f"/api/rutas/{ruta['id']}").json()["oficial_credito"] == "Ana Campos", "el cambio se propaga"

    assert client.put(url, json={"rol": "SUPERVISOR_METODOLOGICO"}).status_code == 200
    assert client.get("/api/supervision/reporte", headers=sesion).status_code == 200, "el rol nuevo rige de inmediato"
    assert client.put(url, json={"activo": False}).status_code == 200
    assert client.get("/api/auth/me", headers=sesion).status_code == 401, "desactivar corta la sesión abierta"
    assert login(client, "ana.campo", "clave-segura-1").status_code == 401

    propio = client.get("/api/auth/me").json()["id"]
    assert client.put(f"/api/usuarios/{propio}", json={"activo": False}).status_code == 409


# --- Filtros RF-007 -------------------------------------------------------
@pytest.mark.parametrize(
    ("filtro", "cumple"),
    [
        ({"canton": "pinas"}, lambda b: b["canton"] == "Piñas"),
        ({"parroquia": "EL VALLE"}, lambda b: b["parroquia"] == "El Valle"),
        ({"barrio_id": 3}, lambda b: b["id"] == 3),
        ({"cuadrante": "ALTA_DEBIL"}, lambda b: b["cuadrante_matriz_2x2"] == "ALTA_DEBIL"),
        ({"canton": "Loja", "cuadrante": "BAJA_FUERTE"}, lambda b: (b["canton"], b["cuadrante_matriz_2x2"]) == ("Loja", "BAJA_FUERTE")),
    ],
)
def test_filtros_por_barrio_coinciden_en_mapa_y_dashboard(client, filtro, cumple):
    todos = client.get("/api/mapa/calor").json()["barrios"]
    esperados = {b["id"] for b in todos if cumple(b)}
    mapa = client.get("/api/mapa/calor", params=filtro).json()
    panel = client.get("/api/dashboard/kpis", params=filtro).json()
    assert {b["id"] for b in mapa["barrios"]} == esperados and esperados
    assert max(b["peso"] for b in mapa["barrios"]) == 1.0 and mapa["aviso"] is None
    assert panel["kpis"]["total_barrios"] == len(esperados)
    assert panel["kpis"]["cartera_total"] == pytest.approx(sum(b["monto_cartera_colocada"] for b in mapa["barrios"]), abs=0.1)
    assert panel["kpis"]["prospectos_registrados"] == len(mapa["potenciales_socios"])
    assert {a["id"] for a in mapa["agencias"]} == {b["agencia_id"] for b in mapa["barrios"]}


def test_filtro_por_actividad_economica(client):
    mapa = client.get("/api/mapa/calor", params={"actividad_economica": "AGROPECUARIO"}).json()
    assert {p["actividad_economica"] for p in mapa["potenciales_socios"]} == {"AGROPECUARIO"}
    assert {p["barrio_id"] for p in mapa["potenciales_socios"]} == {b["id"] for b in mapa["barrios"]}
    assert 0 < len(mapa["barrios"]) < 36


def test_filtro_por_oficial(client):
    nombre = "María Fernanda Jaramillo"
    rutas = client.get("/api/rutas", params={"oficial": nombre}).json()
    mapa = client.get("/api/mapa/calor", params={"oficial_credito": nombre}).json()
    assert {b["id"] for b in mapa["barrios"]} == {p["barrio_id"] for r in rutas for p in r["paradas"]}
    kpis = client.get("/api/dashboard/kpis", params={"oficial_credito": nombre}).json()["kpis"]
    assert (kpis["rutas_en_curso"], kpis["oficiales_en_campo"]) == (1, 1)


def test_filtro_sin_coincidencias_avisa_y_conserva_la_agencia(client):
    filtro = {"agencia_id": agencia_id(client, "Celica"), "canton": "Pasaje"}
    mapa = client.get("/api/mapa/calor", params=filtro).json()
    assert mapa["barrios"] == [] and mapa["aviso"]
    assert [a["nombre_agencia"] for a in mapa["agencias"]] == ["Celica"]
    panel = client.get("/api/dashboard/kpis", params=filtro).json()
    assert panel["aviso"] and panel["kpis"]["cartera_total"] == 0 and panel["serie_temporal"] == []
    assert client.get("/api/mapa/calor", params={"cuadrante": "OTRO"}).status_code == 422
    assert client.get("/api/mapa/calor", params={"barrio_id": 999}).status_code == 404


# --- Supervisión RF-011 ---------------------------------------------------
def test_reporte_cuadra_con_las_rutas(client):
    r = client.get("/api/supervision/reporte", headers=como(client, "supervisor.met")).json()
    rutas = client.get("/api/rutas").json()
    resumen = r["resumen"]
    assert resumen["rutas_asignadas"] == len(rutas) == 10
    assert resumen["paradas_programadas"] == sum(x["total_paradas"] for x in rutas)
    assert resumen["paradas_visitadas"] == sum(x["paradas_visitadas"] for x in rutas)
    assert resumen["paradas_visitadas"] + resumen["paradas_pendientes"] == resumen["paradas_programadas"]
    assert resumen["cartera_objetivo"] == pytest.approx(sum(x["cartera_objetivo"] for x in rutas), abs=0.1)
    for grupo in (r["por_oficial"], r["por_agencia"]):
        for campo in ("rutas_asignadas", "paradas_visitadas", "prospectos_captados"):
            assert sum(g[campo] for g in grupo) == resumen[campo]


def test_reporte_mide_impacto_y_dictamina(client):
    r = client.get("/api/supervision/reporte").json()
    oficiales = {o["oficial_credito"]: o for o in r["por_oficial"]}
    lucia = oficiales["Lucía Cueva"]
    assert lucia["cumplimiento_rutas_cerradas_pct"] == pytest.approx(33.3) and lucia["dictamen"]["codigo"] == "CRITICO"
    assert oficiales["Diego Armijos"]["cumplimiento_rutas_cerradas_pct"] == 100
    assert oficiales["Diego Armijos"]["dictamen"]["codigo"] in ("SATISFACTORIO", "REVISAR_EFECTIVIDAD")
    omitidos = {(i["oficial_credito"], i["nombre_barrio"]) for i in r["incumplimientos"]}
    assert {("Lucía Cueva", "San Vicente"), ("Lucía Cueva", "Chile"), ("María Fernanda Jaramillo", "La Vega")} <= omitidos

    medidas = [m for m in r["microzonas"] if m["variacion_cartera"] is not None]
    assert r["resumen"]["cartera_colocada"] == pytest.approx(sum(m["variacion_cartera"] for m in medidas), abs=0.1)
    assert len({m["barrio_id"] for m in r["microzonas"]}) == len(r["microzonas"]), "cada barrio se cuenta una vez"
    assert all(m["corte_previo"] < m["corte_vigente"] for m in medidas)


def test_reporte_de_la_semana_en_curso_no_inventa_impacto(client, db):
    # Una ruta que empieza hoy nunca tiene un corte posterior, sea cual sea el día de la prueba.
    ruta = next(x for x in client.get("/api/rutas").json() if x["estado"] == "PLANIFICADA")
    db.execute(text("UPDATE hojas_ruta SET fecha_fin = :f WHERE id = :i"), {"f": str(date.today() + timedelta(days=3)), "i": ruta["id"]})
    db.commit()
    filtro = {"oficial_credito": ruta["oficial_credito"], "semana_numero": ruta["semana_numero"]}
    r = client.get("/api/supervision/reporte", params=filtro).json()
    assert [x["id"] for x in r["rutas"]] == [ruta["id"]]
    assert r["resumen"]["cartera_colocada"] is None and r["resumen"]["variacion_mora_pp"] is None
    assert r["resumen"]["dictamen"]["codigo"] == "EN_EJECUCION" and r["incumplimientos"] == []


def test_reporte_filtra_y_limita_al_jefe_a_su_agencia(client):
    jefe = como(client, "jefe.norte")
    r = client.get("/api/supervision/reporte", headers=jefe).json()
    assert [a["agencia"] for a in r["por_agencia"]] == ["Oficina Norte"]
    otra = {"agencia_id": agencia_id(client, "Catamayo")}
    assert client.get("/api/supervision/reporte", params=otra, headers=jefe).status_code == 403
    assert [a["agencia"] for a in client.get("/api/supervision/reporte", params=otra).json()["por_agencia"]] == ["Catamayo"]
    vacio = client.get("/api/supervision/reporte", params={"oficial_credito": "Nadie"}).json()
    assert vacio["resumen"]["rutas_asignadas"] == 0 and vacio["resumen"]["dictamen"] is None


def test_semana_repetida_en_otro_anio_no_se_mezcla(client, db):
    reciente = db.scalars(select(HojaRutaSemanal).order_by(HojaRutaSemanal.fecha_inicio.desc())).first()
    anio = reciente.fecha_inicio.isocalendar().year
    lunes = date.fromisocalendar(anio - 1, min(reciente.semana_numero, 52), 1)
    db.add(
        HojaRutaSemanal(
            codigo_ruta="HR-ANTIGUA", agencia_id=reciente.agencia_id, oficial_credito="Antiguo",
            semana_numero=reciente.semana_numero, fecha_inicio=lunes, fecha_fin=lunes + timedelta(days=4), estado="COMPLETADA",
            visitas=[DetalleVisitaRuta(barrio_id=1, orden_secuencial=1, tipo_gestion="COBRANZA")],
        )
    )
    db.commit()

    def oficiales(**filtro):
        r = client.get("/api/supervision/reporte", params={"semana_numero": reciente.semana_numero, **filtro})
        return {o["oficial_credito"] for o in r.json()["por_oficial"]}

    assert "Antiguo" not in oficiales()
    assert oficiales(anio=anio - 1) == {"Antiguo"}


@pytest.mark.parametrize(
    ("cumplimiento", "mora", "codigo"),
    [
        (None, None, "EN_EJECUCION"), (40, -1, "CRITICO"), (95, 0.8, "REVISAR_EFECTIVIDAD"),
        (75, 0, "EN_OBSERVACION"), (95, -0.3, "SATISFACTORIO"), (100, None, "SATISFACTORIO"),
    ],
)
def test_dictamen(cumplimiento, mora, codigo):
    assert dictaminar(cumplimiento, mora)["codigo"] == codigo


# --- Arranque con bases anteriores ----------------------------------------
def test_si_falta_la_tabla_usuarios_se_agrega_sin_perder_datos(client, db):
    db.execute(text("UPDATE agencias SET direccion = 'DATO PROPIO' WHERE id = 1"))
    db.execute(text("UPDATE ubicaciones_oficial_vivo SET usuario_id = NULL"))
    db.execute(text("DROP TABLE usuarios"))
    db.commit()
    inicializar()
    assert db.scalar(select(Usuario.username).order_by(Usuario.id)) == "admin.bi"
    assert client.get("/api/agencias/1", headers=como(client, "admin.bi")).json()["direccion"] == "DATO PROPIO"
    assert client.get("/api/auth/me", headers=como(client, "oficial.loja")).json()["oficial_id"]


def test_esquema_antiguo_se_respalda_y_se_recrea(client, db):
    db.execute(text("UPDATE agencias SET direccion = 'DATO PROPIO' WHERE id = 1"))
    db.execute(text("ALTER TABLE barrios DROP COLUMN radio_metros"))
    db.commit()
    db.close()
    inicializar()
    assert client.get("/api/barrios/1", headers=como(client, "admin.bi")).json()["radio_metros"] == 420
    carpeta = engine.url.database.rsplit("/", 1)[0]
    copias = list(Path(carpeta).glob("*.respaldo-*.db"))
    assert len(copias) == 1
    copia = sqlite3.connect(copias[0])
    assert copia.execute("SELECT direccion FROM agencias WHERE id = 1").fetchone() == ("DATO PROPIO",)
    copia.close()
    copias[0].unlink()
