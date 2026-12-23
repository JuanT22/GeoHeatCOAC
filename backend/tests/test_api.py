import io
import math
from datetime import datetime, timedelta, timezone

import pytest
from openpyxl import Workbook, load_workbook
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.services.ingesta import FilaInvalida, numero
from app.services.motor_geoespacial import Parametros, clasificar, haversine_km
from app.services.seguimiento import avanzar

DEMO = ["San Sebastián", "La Pradera", "El Rosal", "El Capulí", "La Argelia"]


def agencia(client, nombre):
    return next(a for a in client.get("/api/agencias").json() if a["nombre_agencia"] == nombre)


def barrio_mapa(client, nombre, **filtros):
    return next(b for b in client.get("/api/mapa/calor", params=filtros).json()["barrios"] if b["nombre_barrio"] == nombre)


def oficial_demo(client):
    return next(o for o in client.get("/api/movil/en-vivo").json()["oficiales"] if o["agencia"] == "Oficina Norte")


def subir(client, nombre, contenido, tipo="CARTERA_MOROSIDAD"):
    datos = contenido.encode() if isinstance(contenido, str) else contenido
    return client.post("/api/ingesta/procesar", files={"archivo": (nombre, datos)}, data={"tipo_dataset": tipo})


def ultimo_evento(client):
    return client.get("/api/bitacora", params={"limite": 1}).json()[0]


# --- Semilla --------------------------------------------------------------
def test_semilla_completa_y_coherente(client):
    assert client.get("/api/salud").json()["estado"] == "ok"
    assert len(client.get("/api/zonas").json()) == 4
    assert len(client.get("/api/agencias").json()) == 11
    assert len(client.get("/api/barrios").json()) == 36
    assert len(client.get("/api/potenciales-socios").json()) == 42
    assert sum(r["estado"] != "COMPLETADA" for r in client.get("/api/rutas").json()) == 4
    assert len(client.get("/api/movil/en-vivo").json()["oficiales"]) == 3
    assert [p["nombre_barrio"] for p in oficial_demo(client)["hoja_ruta"]["paradas"]] == DEMO
    for b in client.get("/api/mapa/calor").json()["barrios"]:
        assert b["total_socios_activos"] >= b["numero_creditos_activos"], b["nombre_barrio"]


# --- Dashboard ------------------------------------------------------------
def test_kpis_consolidados(client):
    r = client.get("/api/dashboard/kpis").json()
    referencia = r["referencia_institucional"]
    assert (referencia["cartera"], referencia["creditos"], referencia["barrios"]) == (43_998_961, 18_813, 1852)
    assert (referencia["cartera_por_barrio"], round(referencia["creditos_por_barrio"])) == (23_758, 10)
    assert r["kpis"]["total_barrios"] == 36
    assert r["kpis"]["indice_morosidad"] == pytest.approx(
        100 * r["kpis"]["cartera_vencida"] / r["kpis"]["cartera_total"], abs=0.01
    )
    assert len(r["matriz_2x2"]) == 4 and all(c["total_barrios"] > 0 for c in r["matriz_2x2"])
    assert sum(c["total_barrios"] for c in r["matriz_2x2"]) == 36
    assert len(r["serie_temporal"]) == 6
    assert r["serie_temporal"][-1]["cartera_colocada"] == pytest.approx(r["kpis"]["cartera_total"])
    assert len(r["ranking_agencias"]) == 11 and r["ranking_agencias"][0]["agencia"] == "Catamayo"


def test_promedio_por_barrio_de_cada_agencia_es_el_real(client):
    for a in client.get("/api/dashboard/kpis").json()["ranking_agencias"]:
        assert a["cartera_por_barrio"] == pytest.approx(a["referencia"]["cartera_por_barrio"], abs=1)


def test_kpis_con_filtros(client):
    catamayo = agencia(client, "Catamayo")
    r = client.get("/api/dashboard/kpis", params={"agencia_id": catamayo["id"]}).json()
    assert r["kpis"]["total_barrios"] == 3
    assert r["referencia_institucional"]["cartera"] == 5_999_398
    assert [a["agencia"] for a in r["ranking_agencias"] if a["en_filtro"]] == ["Catamayo"]

    otra_zona = next(z["id"] for z in client.get("/api/zonas").json() if z["id"] != catamayo["zona_id"])
    vacio = client.get("/api/dashboard/kpis", params={"agencia_id": catamayo["id"], "zona_id": otra_zona}).json()
    assert vacio["kpis"]["total_barrios"] == 0 and vacio["kpis"]["indice_morosidad"] == 0
    assert client.get("/api/dashboard/kpis", params={"agencia_id": 999}).status_code == 404


# --- Mapa de calor --------------------------------------------------------
@pytest.mark.parametrize("capa", ["CARTERA", "CREDITOS", "MOROSIDAD", "POTENCIALES", "DENSIDAD_INEC"])
def test_mapa_calor_normaliza_pesos(client, capa):
    r = client.get("/api/mapa/calor", params={"capa": capa}).json()
    pesos = [b["peso"] for b in r["barrios"]]
    assert len(pesos) == 36 and max(pesos) == 1.0 and min(pesos) >= 0
    assert max(r["barrios"], key=lambda b: b["valor_capa"])["peso"] == 1.0
    assert len(r["agencias"]) == 11 and len(r["potenciales_socios"]) == 42


def test_mapa_calor_filtra_por_zona(client):
    zona = agencia(client, "Pasaje")["zona_id"]
    r = client.get("/api/mapa/calor", params={"zona_id": zona}).json()
    assert {b["agencia"] for b in r["barrios"]} == {"Pasaje", "Piñas"}
    assert max(b["peso"] for b in r["barrios"]) == 1.0
    ids = {b["id"] for b in r["barrios"]}
    assert r["potenciales_socios"] and all(p["barrio_id"] in ids for p in r["potenciales_socios"])
    assert client.get("/api/mapa/calor", params={"capa": "OTRA"}).status_code == 422


# --- Matriz 2x2 y What-If -------------------------------------------------
@pytest.mark.parametrize(
    ("datos", "esperado"),
    [
        (dict(densidad=6000, familias=500, mora=2, potenciales=40, socios=80, creditos=30), "ALTA_FUERTE"),
        (dict(densidad=6000, familias=500, mora=2, potenciales=40, socios=5, creditos=3), "ALTA_DEBIL"),
        (dict(densidad=6000, familias=500, mora=9, potenciales=40, socios=80, creditos=30), "BAJA_FUERTE"),
        (dict(densidad=30, familias=2, mora=12, potenciales=0, socios=0, creditos=0), "BAJA_DEBIL"),
    ],
)
def test_clasificacion_matriz(datos, esperado):
    assert clasificar(Parametros(), **datos).cuadrante == esperado


def test_simulacion_sin_cambios_reproduce_la_matriz_vigente(client):
    r = client.post("/api/analitica/simular", json={}).json()
    assert r["cambios"] == [] and r["conteo_actual"] == r["conteo_simulado"]
    vigente = {c["cuadrante"]: c["total_barrios"] for c in client.get("/api/dashboard/kpis").json()["matriz_2x2"]}
    assert r["conteo_actual"] == vigente


def test_simulacion_what_if(client):
    antes = client.get("/api/mapa/calor").json()
    cuerpo = {"umbral_mora_max": 10, "umbral_densidad_inec": 800, "peso_prospectos": 0.6, "incremento_meta_pct": 15}
    r = client.post("/api/analitica/simular", json=cuerpo).json()
    resumen = r["resumen"]
    assert resumen["barrios_que_cambian"] == len(r["cambios"]) > 0
    assert resumen["brigadas_recomendadas"] == r["conteo_simulado"]["ALTA_DEBIL"] == len(r["brigadas"])
    assert resumen["cartera_proyectada"] == pytest.approx(resumen["cartera_actual"] + resumen["impacto_cartera"], abs=0.02)
    assert resumen["impacto_cartera"] > resumen["impacto_con_parametros_vigentes"]
    assert client.get("/api/mapa/calor").json() == antes, "la simulación no debe persistir"


@pytest.mark.parametrize("cuerpo", [{"peso_prospectos": 1.5}, {"umbral_mora_max": 0}, {"umbral_densidad_inec": -1}])
def test_simulacion_rechaza_umbrales_invalidos(client, cuerpo):
    assert client.post("/api/analitica/simular", json=cuerpo).status_code == 422


# --- Rutas ----------------------------------------------------------------
def test_ruta_optima_prioriza_y_ordena_por_cercania(client):
    norte = agencia(client, "Oficina Norte")
    r = client.post("/api/rutas/generar-optima", json={"agencia_id": norte["id"], "oficial_credito": "Ana Prueba"})
    assert r.status_code == 201
    ruta = r.json()
    assert len(ruta["paradas"]) == 5 and ruta["estado"] == "PLANIFICADA" and ruta["cartera_objetivo"] > 0
    cuadrantes = {b["id"]: b["cuadrante_matriz_2x2"] for b in client.get("/api/mapa/calor").json()["barrios"]}
    assert all(cuadrantes[p["barrio_id"]].startswith("ALTA") for p in ruta["paradas"])

    actual, pendientes, total = (norte["latitud"], norte["longitud"]), ruta["paradas"][:], 0.0
    while pendientes:
        distancias = [haversine_km(actual, (p["latitud"], p["longitud"])) for p in pendientes]
        assert distancias[0] == min(distancias), "cada parada debe ser la más cercana a la anterior"
        total += distancias[0]
        parada = pendientes.pop(0)
        actual = (parada["latitud"], parada["longitud"])
    assert ruta["distancia_total_km"] == pytest.approx(total, abs=0.01)
    assert ultimo_evento(client)["tipo_evento"] == "RUTA_OPTIMA"


def test_crud_rutas(client):
    norte = agencia(client, "Oficina Norte")
    ids = [b["id"] for b in client.get("/api/barrios", params={"agencia_id": norte["id"]}).json()[:3]]
    cuerpo = {"agencia_id": norte["id"], "oficial_credito": "Diego Armijos", "paradas": [{"barrio_id": i} for i in ids]}
    ruta = client.post("/api/rutas", json=cuerpo).json()
    url = f"/api/rutas/{ruta['id']}"
    assert ruta["codigo_ruta"] not in {r["codigo_ruta"] for r in client.get("/api/rutas").json() if r["id"] != ruta["id"]}

    editada = client.put(url, json={"paradas": [{"barrio_id": i, "tipo_gestion": "BRIGADA"} for i in ids[::-1]]}).json()
    assert [p["barrio_id"] for p in editada["paradas"]] == ids[::-1]
    assert client.put(url, json={"estado": "EN_CURSO"}).json()["estado"] == "EN_CURSO"
    assert oficial_demo(client)["hoja_ruta"]["id"] == ruta["id"], "pasa a ser la ruta activa del oficial"
    assert client.delete(url).status_code == 409

    repetida = cuerpo | {"paradas": [{"barrio_id": ids[0]}, {"barrio_id": ids[0]}]}
    assert client.post("/api/rutas", json=repetida).status_code == 422
    ajeno = client.get("/api/barrios", params={"agencia_id": agencia(client, "Piñas")["id"]}).json()[0]["id"]
    assert client.post("/api/rutas", json=cuerpo | {"paradas": [{"barrio_id": ajeno}]}).status_code == 422

    borrable = client.post("/api/rutas", json=cuerpo).json()["id"]
    assert client.delete(f"/api/rutas/{borrable}").status_code == 204
    assert client.get(f"/api/rutas/{borrable}").status_code == 404


def test_exportar_ruta_a_excel(client, db):
    ruta = oficial_demo(client)["hoja_ruta"]
    db.execute(text("UPDATE hojas_ruta SET oficial_credito = '=1+1', observaciones = '@SUMA(1)' WHERE id = :i"), {"i": ruta["id"]})
    db.commit()
    r = client.get(f"/api/rutas/{ruta['id']}/exportar")
    assert r.status_code == 200 and f"{ruta['codigo_ruta']}.xlsx" in r.headers["content-disposition"]
    hoja = load_workbook(io.BytesIO(r.content)).active
    celdas = [c for fila in hoja.iter_rows() for c in fila if c.value is not None]
    valores = [c.value for c in celdas]
    assert "Cooperativa de Ahorro y Crédito Padre Julián Lorente" in valores[0]
    nombres = [hoja.cell(f, 2).value for f in range(10, 15)]
    assert nombres == DEMO, "barrios en la secuencia de visita"
    assert {"Tipo de gestión", "Firma del socio / responsable", "Observaciones"} <= set(valores)
    assert "=1+1" in valores and all(c.data_type != "f" for c in celdas), "el texto no se ejecuta como fórmula"
    assert client.get("/api/rutas/999/exportar").status_code == 404


# --- Móvil y rastreo ------------------------------------------------------
def test_ubicacion_guarda_historial_y_detecta_llegada(client):
    antes = oficial_demo(client)
    parada = next(p for p in antes["hoja_ruta"]["paradas"] if p["id"] == antes["siguiente_parada_id"])
    cuerpo = {"oficial_id": antes["id"], "latitud": parada["latitud"], "longitud": parada["longitud"], "bateria_porcentaje": 55}
    assert client.post("/api/movil/ubicacion", json=cuerpo).status_code == 200
    despues = oficial_demo(client)
    assert len(despues["historial"]) == len(antes["historial"]) + 1
    assert despues["historial"][-1]["latitud"] == parada["latitud"]
    assert (despues["barrio_actual"], despues["estado_actividad"]) == (parada["nombre_barrio"], "EN_VISITA")
    assert despues["bateria_porcentaje"] == 55
    assert client.post("/api/movil/ubicacion", json=cuerpo | {"latitud": 40}).status_code == 422
    assert client.post("/api/movil/ubicacion", json=cuerpo | {"oficial_id": 999}).status_code == 404


def test_checkin_movil(client):
    oficial = oficial_demo(client)
    parada = next(p for p in oficial["hoja_ruta"]["paradas"] if p["id"] == oficial["siguiente_parada_id"])
    cuerpo = {
        "oficial_id": oficial["id"], "detalle_visita_id": parada["id"],
        "latitud": parada["latitud"], "longitud": parada["longitud"], "prospectos_captados": 3,
    }
    r = client.post("/api/movil/checkin", json=cuerpo).json()
    assert r["checkin"]["dentro_geocerca"] is True
    visitada = next(p for p in r["ruta"]["paradas"] if p["id"] == parada["id"])
    assert visitada["estado_visita"] == "VISITADO" and visitada["hora_checkin"] and visitada["prospectos_captados"] == 3
    assert r["ruta"]["avance_pct"] == 40.0
    evento = ultimo_evento(client)
    assert (evento["tipo_evento"], evento["usuario_responsable"]) == ("CHECKIN_GPS", "admin.bi")
    assert client.post("/api/movil/checkin", json=cuerpo).status_code == 409, "no se repite"


def test_captura_sin_senal_conserva_su_hora_y_no_se_duplica(client):
    oficial = oficial_demo(client)
    parada = next(p for p in oficial["hoja_ruta"]["paradas"] if p["id"] == oficial["siguiente_parada_id"])
    hace_3h = datetime.now(timezone.utc).replace(microsecond=0) - timedelta(hours=3)
    local = hace_3h.astimezone(timezone(timedelta(hours=-5))).replace(tzinfo=None).isoformat()
    captura = {"latitud": parada["latitud"], "longitud": parada["longitud"], "capturado_en": hace_3h.isoformat(), "sin_senal": True}
    visita = captura | {"oficial_id": oficial["id"], "detalle_visita_id": parada["id"], "prospectos_captados": 2}

    for _ in range(2):  # el segundo envío simula una respuesta perdida
        r = client.post("/api/movil/checkin", json=visita)
        assert r.status_code == 200 and r.json()["ruta"]["paradas_visitadas"] == 2
    assert next(p for p in r.json()["ruta"]["paradas"] if p["id"] == parada["id"])["hora_checkin"] == local
    assert sum("sin señal" in e["detalle_cambio"] for e in client.get("/api/bitacora").json()) == 1
    despues = oficial_demo(client)
    assert (despues["latitud"], despues["longitud"]) == (oficial["latitud"], oficial["longitud"]), "ya había reportado una posición posterior"
    assert client.post("/api/movil/checkin", json=visita | {"capturado_en": datetime.now(timezone.utc).isoformat()}).status_code == 409

    ficha = captura | {"identificacion": "9999999998", "nombre_completo": "Prospecto Rural", "actividad_economica": "AGROPECUARIO"}
    antes = barrio_mapa(client, parada["nombre_barrio"])["total_potenciales_socios"]
    ids = {client.post("/api/potenciales-socios", json=ficha).json()["id"] for _ in range(2)}
    assert len(ids) == 1 and barrio_mapa(client, parada["nombre_barrio"])["total_potenciales_socios"] == antes + 1
    assert client.get(f"/api/potenciales-socios/{ids.pop()}").json()["fecha_registro"] == local

    futura = ficha | {"identificacion": "9999999997", "capturado_en": (hace_3h + timedelta(days=9)).isoformat()}
    assert client.post("/api/potenciales-socios", json=futura).json()["fecha_registro"] < futura["capturado_en"]
    assert client.post("/api/potenciales-socios", json=ficha | {"capturado_en": "2026-01-01T10:00:00"}).status_code == 422, "exige zona horaria"


def test_checkin_lejano_queda_senalado_y_ajeno_se_rechaza(client):
    oficial = oficial_demo(client)
    cuerpo = {"oficial_id": oficial["id"], "detalle_visita_id": oficial["siguiente_parada_id"], "latitud": -4.2, "longitud": -79.3}
    otro = next(o for o in client.get("/api/movil/en-vivo").json()["oficiales"] if o["id"] != oficial["id"])
    assert client.post("/api/movil/checkin", json=cuerpo | {"oficial_id": otro["id"]}).status_code == 409
    assert client.post("/api/movil/checkin", json=cuerpo).json()["checkin"]["dentro_geocerca"] is False
    assert "FUERA DE GEOCERCA" in ultimo_evento(client)["detalle_cambio"]


def test_simular_paso_completa_todas_las_rutas(client):
    for oficial in client.get("/api/movil/en-vivo").json()["oficiales"]:
        url = f"/api/movil/simular-paso/{oficial['id']}"
        assert client.post(url, params={"reiniciar": True}).json()["oficial"]["hoja_ruta"]["paradas_visitadas"] == 0
        visitados, eventos = [], []
        for _ in range(60):
            r = client.post(url).json()
            eventos.append(r["evento"])
            if r["checkin"]:
                assert r["checkin"]["distancia_metros"] == 0
                visitados.append(r["barrio"])
            if r["evento"] == "RUTA_COMPLETADA":
                break
        assert visitados == [p["nombre_barrio"] for p in oficial["hoja_ruta"]["paradas"]]
        assert len(eventos) == 4 * len(visitados), "cuatro pasos por tramo"
        final = r["oficial"]
        assert final["hoja_ruta"]["estado"] == "COMPLETADA" and final["estado_actividad"] == "DISPONIBLE"
        assert client.post(url).json()["evento"] == "SIN_PARADAS_PENDIENTES"


def test_avanzar_progresa_en_linea_recta_y_de_ida_y_vuelta():
    for linea in ([(-4.0, -79.2), (-4.0, -79.1)], [(-4.0, -79.2), (-4.0, -79.1), (-4.0, -79.15)]):
        posicion, pasos = linea[0], 0
        while posicion != linea[-1]:
            posicion = avanzar(linea, posicion)[-1]
            pasos += 1
            assert pasos <= 4


# --- Ingesta --------------------------------------------------------------
CABECERA = "Barrio,Cantón,lat,lng,monto_cartera_colocada,numero_creditos_activos,monto_cartera_vencida,codigo_inec,agencia\n"


def test_ingesta_csv_aisla_errores_y_actualiza_indicadores(client):
    csv = CABECERA + "\n".join(
        [
            "san sebastian,LOJA,-4.00158,-79.20127,100000,40,12000,,",
            "Jipiro,Loja,40.4,-3.7,100000,40,2000,,",  # fuera de Ecuador
            "El Valle,Loja,,,100000,40,2000,,",  # sin coordenadas
            "Pedestal,Loja,-3.99,-79.20,1000,4,5000,,",  # vencida > cartera
            "Barrio Fantasma,Loja,-3.99,-79.20,1000,4,50,,",  # sin datos para crearlo
            "Las Pitas,Loja,-3.965,-79.215,20000,8,400,1101-B900,Oficina Norte",  # barrio nuevo
        ]
    )
    r = subir(client, "cartera.csv", csv).json()
    assert (r["total_filas"], r["filas_validas"], r["filas_con_error"]) == (6, 2, 4)
    assert r["estado_procesamiento"] == "COMPLETADO_CON_ERRORES"
    assert [e["fila"] for e in r["errores"]] == [3, 4, 5, 6]

    b = barrio_mapa(client, "San Sebastián", agencia_id=agencia(client, "Oficina Norte")["id"])
    assert (b["monto_cartera_colocada"], b["indice_morosidad_porcentaje"]) == (100000, 12)
    assert b["cuadrante_matriz_2x2"] == "BAJA_FUERTE", "la mora de 12% lo reclasifica"
    assert barrio_mapa(client, "Las Pitas")["agencia"] == "Oficina Norte"
    assert ultimo_evento(client)["tipo_evento"] == "CARGA_ARCHIVO"
    errores = client.get(f"/api/ingesta/cargas/{r['id']}/errores").text
    assert "Coordenadas fuera de Ecuador" in errores and len(errores.strip().splitlines()) == 5


def test_ingesta_xlsx_densidad(client):
    libro = Workbook()
    libro.active.append(["nombre_barrio", "canton", "latitud", "longitud", "densidad_poblacional_inec", "numero_familias"])
    libro.active.append(["Trapichillo", "Catamayo", -3.97021, -79.36762, 2500, 410])
    salida = io.BytesIO()
    libro.save(salida)
    assert subir(client, "inec.xlsx", salida.getvalue(), "DENSIDAD_INEC").json()["estado_procesamiento"] == "COMPLETADO"
    b = barrio_mapa(client, "Trapichillo")
    assert (b["densidad_poblacional_inec"], b["numero_familias"]) == (2500, 410)


def test_ingesta_potenciales_en_csv_de_excel(client):
    csv = (
        "identificacion;nombre_completo;actividad_economica;latitud;longitud;ingresos_mensuales;gastos_mensuales\n"
        "799000001;Íngrid Peña;Agropecuario;-3,67279;-79,67585;1.500,50;500,50\n"  # cédula sin su cero inicial
        "9900000001;Duplicado Semilla;COMERCIO;-3,67;-79,67;100;50\n"
        "9911111111;Sin Actividad;MINERIA;-3,67;-79,67;100;50\n"
    ).encode("cp1252")
    antes = barrio_mapa(client, "San Jacinto")["total_potenciales_socios"]
    r = subir(client, "prospectos.csv", csv, "POTENCIALES_SOCIOS").json()
    assert (r["filas_validas"], r["filas_con_error"]) == (1, 2)
    nuevo = client.get("/api/potenciales-socios", params={"buscar": "0799000001"}).json()[0]
    assert (nuevo["nombre_completo"], nuevo["origen_registro"], nuevo["capacidad_pago_mensual"]) == ("Íngrid Peña", "CSV", 700)
    assert barrio_mapa(client, "San Jacinto")["total_potenciales_socios"] == antes + 1


def test_ingesta_rechaza_archivos_no_procesables(client):
    r = subir(client, "malo.csv", "nombre_barrio,canton\nX,Y\n")
    assert r.status_code == 422 and "latitud" in r.json()["detail"]
    assert client.get("/api/ingesta/cargas").json()[0]["estado_procesamiento"] == "RECHAZADO"
    assert ultimo_evento(client)["tipo_evento"] == "CARGA_RECHAZADA"
    assert subir(client, "falso.xlsx", "no soy excel").status_code == 422
    assert subir(client, "datos.pdf", "x").status_code == 422
    assert subir(client, "vacio.csv", "").status_code == 422


def test_corte_parcial_no_hunde_la_serie_temporal(client, db):
    ultimo = client.get("/api/dashboard/kpis").json()["serie_temporal"][-1]
    db.execute(text("UPDATE indicadores_barrio SET periodo_corte = date(periodo_corte, '-40 days')"))
    db.commit()
    subir(client, "c.csv", CABECERA.strip() + f",periodo_corte\nJipiro,Loja,-3.97,-79.2,57869,20,1200,,,{ultimo['periodo']}\n")
    serie = client.get("/api/dashboard/kpis").json()["serie_temporal"]
    assert serie[-1]["periodo"] == ultimo["periodo"]
    assert serie[-1]["cartera_colocada"] == pytest.approx(ultimo["cartera_colocada"], rel=0.01)


@pytest.mark.parametrize(
    ("entrada", "esperado"),
    [("1234.56", 1234.56), ("1.234,56", 1234.56), ("1,234.56", 1234.56), ("$43.998.961", 43998961), ("-79,2", -79.2), (5, 5)],
)
def test_numeros_con_formato_local(entrada, esperado):
    assert numero(entrada, "x") == esperado


@pytest.mark.parametrize("entrada", ["", None, "abc", "nan", "inf", math.nan])
def test_numeros_invalidos(entrada):
    with pytest.raises(FilaInvalida):
        numero(entrada, "x")


# --- CRUD -----------------------------------------------------------------
def test_crud_agencias(client):
    zona = client.get("/api/zonas").json()[0]["id"]
    cuerpo = {"zona_id": zona, "nombre_agencia": "Macará", "canton": "Macará", "provincia": "Loja", "latitud": -4.38, "longitud": -79.94}
    nueva = client.post("/api/agencias", json=cuerpo)
    assert nueva.status_code == 201
    url = f"/api/agencias/{nueva.json()['id']}"
    assert client.put(url, json={"meta_cartera_mensual": 50000}).json()["meta_cartera_mensual"] == 50000
    assert client.get(url).json()["nombre_agencia"] == "Macará"
    assert client.post("/api/agencias", json=cuerpo).status_code == 409
    assert client.post("/api/agencias", json=cuerpo | {"nombre_agencia": "Lima", "latitud": -12.0}).status_code == 422
    assert client.put(url, json={"nombre_agencia": None}).status_code == 422
    assert client.delete(url).status_code == 204 and client.get(url).status_code == 404
    assert client.delete(f"/api/agencias/{agencia(client, 'Catamayo')['id']}").status_code == 409


def test_crud_barrios(client):
    cuerpo = {
        "agencia_id": agencia(client, "Oficina Norte")["id"], "codigo_inec": "1101-B901", "nombre_barrio": "Las Pitas",
        "canton": "Loja", "provincia": "Loja", "latitud": -3.965, "longitud": -79.215,
    }
    nuevo = client.post("/api/barrios", json=cuerpo)
    assert nuevo.status_code == 201
    url = f"/api/barrios/{nuevo.json()['id']}"
    antes = barrio_mapa(client, "Las Pitas")["score_oportunidad"]
    assert client.put(url, json={"densidad_poblacional_inec": 5000}).status_code == 200
    assert barrio_mapa(client, "Las Pitas")["score_oportunidad"] > antes
    assert client.post("/api/barrios", json=cuerpo).status_code == 409
    assert client.delete(url).status_code == 204 and client.get(url).status_code == 404
    con_prospectos = client.get("/api/barrios", params={"buscar": "Pradera"}).json()[0]["id"]
    assert client.delete(f"/api/barrios/{con_prospectos}").status_code == 409


def test_crud_potenciales_socios(client):
    antes = barrio_mapa(client, "Jipiro")["total_potenciales_socios"]
    cuerpo = {
        "identificacion": "9999999999", "nombre_completo": "Prospecto Campo", "actividad_economica": "COMERCIO",
        "latitud": -3.9717, "longitud": -79.2039, "ingresos_mensuales": 2000, "gastos_mensuales": 1200,
        "origen_registro": "MOVIL_CAMPO",
    }
    r = client.post("/api/potenciales-socios", json=cuerpo)
    assert r.status_code == 201
    nuevo, url = r.json(), f"/api/potenciales-socios/{r.json()['id']}"
    jipiro = barrio_mapa(client, "Jipiro")
    assert (nuevo["barrio_id"], nuevo["capacidad_pago_mensual"], nuevo["registrado_por"]) == (jipiro["id"], 560, "Valeria Torres")
    assert jipiro["total_potenciales_socios"] == antes + 1
    assert "9999999999" not in ultimo_evento(client)["detalle_cambio"], "sin datos personales en la bitácora"
    assert client.post("/api/potenciales-socios", json=cuerpo).status_code == 409
    assert client.post("/api/potenciales-socios", json=cuerpo | {"identificacion": "12"}).status_code == 422

    valle = barrio_mapa(client, "El Valle")
    editado = client.put(url, json={"barrio_id": valle["id"], "gastos_mensuales": 2500, "estado_prospecto": "APROBADO"}).json()
    assert (editado["capacidad_pago_mensual"], editado["estado_prospecto"]) == (0, "APROBADO")
    assert barrio_mapa(client, "Jipiro")["total_potenciales_socios"] == antes
    assert barrio_mapa(client, "El Valle")["total_potenciales_socios"] == valle["total_potenciales_socios"] + 1
    assert client.delete(url).status_code == 204 and client.get(url).status_code == 404
    assert barrio_mapa(client, "El Valle")["total_potenciales_socios"] == valle["total_potenciales_socios"]


def test_parametros_reclasifican_la_matriz_al_instante(client):
    mora = next(p for p in client.get("/api/parametros").json() if p["clave_parametro"] == "umbral_mora_max")
    url = f"/api/parametros/{mora['id']}"
    simulado = client.post("/api/analitica/simular", json={"umbral_mora_max": 2}).json()["conteo_simulado"]
    assert client.put(url, json={"valor_numerico": 2}).status_code == 200
    vigente = {c["cuadrante"]: c["total_barrios"] for c in client.get("/api/dashboard/kpis").json()["matriz_2x2"]}
    assert vigente == simulado
    assert client.put(url, json={"valor_numerico": 0}).status_code == 422
    assert client.delete(url).status_code == 409

    propio = client.post("/api/parametros", json={"clave_parametro": "meta_visitas", "valor_numerico": 12}).json()
    assert client.delete(f"/api/parametros/{propio['id']}").status_code == 204


def test_bitacora_es_inmutable(client, db):
    assert client.delete("/api/bitacora").status_code == 405
    for sentencia in ("UPDATE bitacora_auditoria SET usuario_responsable='x'", "DELETE FROM bitacora_auditoria"):
        with pytest.raises(IntegrityError, match="inmutable"):
            db.execute(text(sentencia))
        db.rollback()
