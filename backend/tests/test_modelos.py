"""Pruebas unitarias del modelo de dominio («modelo gordo»): objetos en memoria, sin base de datos ni HTTP."""
from datetime import date, datetime, timedelta

import pytest

from app.database import ahora
from app.models import (
    ArchivoCargaCSV,
    Barrio,
    DetalleVisitaRuta,
    HojaRutaSemanal,
    IndicadorBarrio,
    ParametroAnalitico,
    Parametros,
    PotencialSocio,
    ReglaDeNegocio,
    Usuario,
)

LOJA = (-3.9931, -79.2042)


def _barrio(**extra) -> Barrio:
    datos = dict(
        nombre_barrio="San Sebastián", latitud=LOJA[0], longitud=LOJA[1], radio_metros=400,
        densidad_poblacional_inec=1200, numero_familias=1000,
    )
    return Barrio(**(datos | extra))


def _indicador(**extra) -> IndicadorBarrio:
    datos = dict(
        monto_cartera_colocada=100_000, monto_cartera_vencida=2_000, indice_morosidad_porcentaje=2.0,
        numero_creditos_activos=10, total_socios_activos=60, total_potenciales_socios=25,
        cuadrante_matriz_2x2="BAJA_DEBIL",
    )
    return IndicadorBarrio(barrio=_barrio(), **(datos | extra))


def _visita(orden: int, estado: str = "PENDIENTE", prospectos: int = 0) -> DetalleVisitaRuta:
    return DetalleVisitaRuta(
        barrio=_barrio(), orden_secuencial=orden, tipo_gestion="PROSPECCION", estado_visita=estado,
        prospectos_captados=prospectos, observaciones_campo="",
    )


def _ruta(*estados: str) -> HojaRutaSemanal:
    hoy = ahora().date()
    return HojaRutaSemanal(
        estado="EN_CURSO", fecha_inicio=hoy, fecha_fin=hoy + timedelta(days=4),
        visitas=[_visita(i, e, prospectos=i) for i, e in enumerate(estados, start=1)],
    )


# --- Barrio ---------------------------------------------------------------
@pytest.mark.parametrize(
    "lat, lng, valido",
    [(-5.0, -92.0, True), (1.5, -75.0, True), LOJA + (True,), (-5.01, -79.0, False), (1.51, -79.0, False),
     (-3.0, -92.01, False), (-3.0, -74.99, False), (40.4, -3.7, False)],
)
def test_barrio_coordenadas_dentro_de_ecuador(lat, lng, valido):
    assert Barrio.coordenadas_en_ecuador(lat, lng) is valido
    if valido:
        Barrio.validar_coordenadas(lat, lng)
    else:
        with pytest.raises(ReglaDeNegocio, match="fuera de Ecuador"):
            Barrio.validar_coordenadas(lat, lng)


def test_barrio_geocerca_por_radio():
    barrio = _barrio(radio_metros=400)
    assert barrio.distancia_metros(LOJA) == 0
    assert barrio.contiene((LOJA[0] + 0.003, LOJA[1]))  # unos 330 m
    assert not barrio.contiene((LOJA[0] + 0.005, LOJA[1]))  # unos 550 m


# --- IndicadorBarrio ------------------------------------------------------
def test_indicador_rechaza_vencida_mayor_que_colocada():
    ind = _indicador()
    with pytest.raises(ReglaDeNegocio, match="vencida"):
        ind.registrar_cartera(1_000, 1_000.01, 3)
    assert ind.monto_cartera_colocada == 100_000, "una regla incumplida no deja cambios a medias"


def test_indicador_calcula_morosidad_al_registrar_cartera():
    ind = _indicador()
    ind.registrar_cartera(80_000, 4_000, 7)
    assert (ind.indice_morosidad_porcentaje, ind.numero_creditos_activos) == (5.0, 7)
    assert IndicadorBarrio.calcular_morosidad(0, 0) == 0.0
    assert IndicadorBarrio.calcular_morosidad(3, 1) == 33.33


def test_indicador_mora_sobre_el_umbral_fuerza_oportunidad_baja():
    p = Parametros()
    sano = _indicador(total_potenciales_socios=500, indice_morosidad_porcentaje=0.5)
    assert sano.clasificar(p).cuadrante.startswith("ALTA")
    moroso = _indicador(total_potenciales_socios=500, indice_morosidad_porcentaje=p.umbral_mora_max + 0.1)
    c = moroso.clasificar(p)
    assert c.cuadrante.startswith("BAJA") and c.score_oportunidad < p.corte_oportunidad
    assert moroso.supera_umbral_mora(p.umbral_mora_max)
    assert moroso.tipo_gestion_sugerida(p) == "COBRANZA"


def test_indicador_usa_los_umbrales_recibidos_de_parametro_analitico():
    ind = _indicador(indice_morosidad_porcentaje=7.0, total_potenciales_socios=500)
    assert ind.clasificar(Parametros(umbral_mora_max=6.0)).cuadrante.startswith("BAJA")
    assert ind.clasificar(Parametros(umbral_mora_max=10.0)).cuadrante.startswith("ALTA")


def test_indicador_aplica_su_clasificacion_y_estrategia():
    ind = _indicador()
    c = ind.aplicar_clasificacion(Parametros())
    assert ind.cuadrante_matriz_2x2 == c.cuadrante and ind.estrategia_sugerida == c.estrategia
    assert (ind.score_oportunidad, ind.score_posicionamiento) == (c.score_oportunidad, c.score_posicionamiento)


@pytest.mark.parametrize(
    "cuadrante, gestion",
    [("ALTA_FUERTE", "NOVACION"), ("ALTA_DEBIL", "BRIGADA"), ("BAJA_FUERTE", "NOVACION"), ("BAJA_DEBIL", "PROSPECCION")],
)
def test_indicador_tipo_de_gestion_por_cuadrante(cuadrante, gestion):
    assert _indicador(cuadrante_matriz_2x2=cuadrante).tipo_gestion_sugerida(Parametros()) == gestion


def test_indicador_cartera_esperada_y_potenciales_no_negativos():
    ind = _indicador()  # ticket 10.000, 25 potenciales, conversión 3 %
    assert ind.ticket_promedio == 10_000
    assert ind.cartera_esperada(Parametros()) == pytest.approx(7_500)
    assert _indicador(numero_creditos_activos=0).cartera_esperada(Parametros()) == 0
    ind.ajustar_potenciales(-100)
    assert ind.total_potenciales_socios == 0


def test_indicador_periodo_por_defecto():
    assert IndicadorBarrio.periodo_por_defecto(date(2026, 5, 31)) == date(2026, 5, 31)
    assert IndicadorBarrio.periodo_por_defecto(None, date(2026, 3, 15)) == date(2026, 2, 28)


# --- PotencialSocio (microbalance) ----------------------------------------
def _prospecto(**extra) -> PotencialSocio:
    datos = dict(
        ingresos_mensuales=1_500, gastos_mensuales=900, activos_totales=20_000, pasivos_totales=5_000,
        monto_credito_solicitado=5_000,
    )
    return PotencialSocio(**(datos | extra))


def test_prospecto_microbalance():
    p = _prospecto()
    assert (p.flujo_neto_mensual, p.patrimonio_neto) == (600, 15_000)
    assert p.calcular_capacidad_pago(0.7) == 420.0
    assert _prospecto(gastos_mensuales=2_000).calcular_capacidad_pago(0.7) == 0.0, "un flujo negativo no da capacidad"
    p.actualizar_capacidad_pago(0.5)
    assert p.capacidad_pago_mensual == 300.0


@pytest.mark.parametrize(
    "extra, esperado",
    [
        ({}, PotencialSocio.VIABLE),  # capacidad 420 >= 1,3 × 208,33
        ({"monto_credito_solicitado": 8_000}, PotencialSocio.CAPACIDAD_AJUSTADA),  # 420 < 1,3 × 333,33
        ({"activos_totales": 6_000}, PotencialSocio.REQUIERE_GARANTIA),  # patrimonio 1.000 < 5.000
        ({"monto_credito_solicitado": 0}, None),
        ({"ingresos_mensuales": 0}, None),
    ],
)
def test_prospecto_semaforo_de_viabilidad(extra, esperado):
    p = _prospecto(**extra)
    p.actualizar_capacidad_pago(Parametros().factor_capacidad_pago)
    assert p.viabilidad_crediticia == esperado


def test_prospecto_reconoce_el_reenvio_de_su_captura():
    momento = datetime(2026, 12, 1, 9, 30)
    p = _prospecto(fecha_registro=momento, registrado_por="Oficial Demo")
    assert p.es_reenvio_de(momento, "Oficial Demo")
    assert not p.es_reenvio_de(None, "Oficial Demo")
    assert not p.es_reenvio_de(momento, "Otro Oficial")
    assert not p.es_reenvio_de(momento + timedelta(seconds=1), "Oficial Demo")


# --- HojaRutaSemanal y DetalleVisitaRuta ----------------------------------
def test_ruta_cumplimiento_y_conteos():
    ruta = _ruta("VISITADO", "EN_SITIO", "PENDIENTE")
    assert (ruta.total_paradas, ruta.paradas_visitadas, ruta.paradas_pendientes) == (3, 1, 2)
    assert ruta.porcentaje_cumplimiento == 33.3
    assert ruta.prospectos_captados == 6
    assert ruta.siguiente_parada is ruta.visitas[1]
    assert HojaRutaSemanal(visitas=[]).porcentaje_cumplimiento == 0.0


def test_ruta_editable_cerrada_y_completada():
    ruta = _ruta("VISITADO", "PENDIENTE")
    assert not ruta.es_editable
    assert not ruta.esta_cerrada(ruta.fecha_fin)
    assert ruta.esta_cerrada(ruta.fecha_fin + timedelta(days=1)), "semana vencida"
    assert not ruta.completar_si_corresponde()
    ruta.visitas[1].registrar_checkin(ahora(), LOJA, 1, "")
    assert ruta.completar_si_corresponde() and ruta.estado == "COMPLETADA"
    assert ruta.esta_cerrada(ruta.fecha_inicio)


def test_visita_transiciones_validas_e_invalidas():
    v = _visita(1)
    v.marcar_proximidad(True)
    assert v.estado_visita == "EN_SITIO"
    v.marcar_proximidad(False)
    assert v.estado_visita == "PENDIENTE"
    v.registrar_checkin(ahora(), LOJA, 2, "ok")
    with pytest.raises(ReglaDeNegocio, match="no permitida"):
        v.transicionar("PENDIENTE")
    with pytest.raises(ReglaDeNegocio, match="no permitida"):
        v.marcar_proximidad(True)
    assert v.visitada


def test_visita_checkin_guarda_la_hora_real_de_captura_y_no_se_duplica():
    capturado = datetime(2026, 12, 1, 8, 15)  # hora de la captura sin señal, no la de llegada al servidor
    v = _visita(1)
    v.registrar_checkin(capturado, LOJA, 3, "sin señal")
    assert (v.hora_checkin, v.lat_checkin, v.lng_checkin, v.prospectos_captados) == (capturado, *LOJA, 3)
    assert v.es_reenvio(capturado, LOJA), "el reenvío desde la cola del Modo Rural se reconoce"
    assert not v.es_reenvio(capturado + timedelta(minutes=1), LOJA)
    assert not v.es_reenvio(None, LOJA)
    with pytest.raises(ReglaDeNegocio, match="ya tiene check-in"):
        v.registrar_checkin(ahora(), LOJA, 0, "")
    assert v.hora_checkin == capturado, "el segundo intento no sobrescribe el primero"


def test_visita_fuera_de_geocerca_y_reinicio():
    ruta = _ruta("PENDIENTE", "PENDIENTE")
    dentro, fuera = ruta.visitas
    dentro.registrar_checkin(ahora(), LOJA, 1, "")
    fuera.registrar_checkin(ahora(), (LOJA[0] + 0.02, LOJA[1]), 1, "")
    assert (dentro.fuera_de_geocerca, fuera.fuera_de_geocerca) == (False, True)
    assert not _visita(3).fuera_de_geocerca, "sin check-in no hay nada que señalar"
    ruta.reiniciar_visitas()
    assert ruta.estado == "EN_CURSO" and ruta.paradas_visitadas == 0
    assert all(v.hora_checkin is None and v.prospectos_captados == 0 for v in ruta.visitas)


# --- ArchivoCargaCSV ------------------------------------------------------
@pytest.mark.parametrize(
    "total, errores, estado",
    [(5, 0, ArchivoCargaCSV.PROCESADO), (5, 2, ArchivoCargaCSV.CON_OBSERVACIONES), (3, 3, ArchivoCargaCSV.FALLIDO)],
)
def test_carga_calcula_su_estado(total, errores, estado):
    carga = ArchivoCargaCSV()
    carga.registrar_resultado(total, [{"fila": i, "motivo": "x", "datos": {}} for i in range(errores)])
    assert carga.estado_procesamiento == estado
    assert (carga.filas_validas, carga.filas_con_error) == (total - errores, errores)


def test_carga_conserva_los_valores_que_espera_el_frontend():
    assert (ArchivoCargaCSV.PROCESADO, ArchivoCargaCSV.CON_OBSERVACIONES, ArchivoCargaCSV.FALLIDO) == (
        "COMPLETADO", "COMPLETADO_CON_ERRORES", "RECHAZADO",
    )


def test_carga_valida_que_los_conteos_cuadren():
    with pytest.raises(ReglaDeNegocio, match="supera total_filas"):
        ArchivoCargaCSV(total_filas=4, filas_validas=3, filas_con_error=2).validar_conteos()
    with pytest.raises(ReglaDeNegocio, match="negativos"):
        ArchivoCargaCSV().registrar_resultado(1, [{"fila": 2}, {"fila": 3}])
    ArchivoCargaCSV(total_filas=5, filas_validas=3, filas_con_error=2).validar_conteos()


def test_carga_rechazada_guarda_el_motivo():
    carga = ArchivoCargaCSV()
    carga.rechazar("Formato no admitido")
    assert carga.estado_procesamiento == "RECHAZADO"
    assert carga.errores == [{"fila": 1, "motivo": "Formato no admitido", "datos": {}}]


# --- Usuario --------------------------------------------------------------
def _usuario(**extra) -> Usuario:
    u = Usuario(**({"username": "prueba", "rol": "OFICIAL_CREDITO", "activo": True, "intentos_fallidos": 0} | extra))
    u.establecer_clave("Clave-Segura-1")
    return u


def test_usuario_clave_con_bcrypt():
    u = _usuario()
    assert u.password_hash.startswith("$2") and "Clave-Segura-1" not in u.password_hash
    assert u.verificar_clave("Clave-Segura-1") and not u.verificar_clave("otra")
    assert not u.verificar_clave("x" * 73), "más de 72 bytes nunca se acepta"


def test_usuario_credenciales_y_clave_demo():
    u = _usuario()
    assert u.credenciales_validas("Clave-Segura-1", modo_demo=True, clave_demo="demo")
    u.activo = False
    assert not u.credenciales_validas("Clave-Segura-1", modo_demo=True, clave_demo="demo")
    u.activo = True
    u.establecer_clave("demo-publica")
    assert u.credenciales_validas("demo-publica", modo_demo=True, clave_demo="demo-publica")
    assert not u.credenciales_validas("demo-publica", modo_demo=False, clave_demo="demo-publica")


def test_usuario_se_bloquea_15_minutos_al_tercer_fallo():
    u = _usuario()
    assert [u.registrar_intento_fallido() for _ in range(2)] == [1, 2]
    assert not u.bloqueo_activo() and u.bloqueo_vigente is None
    assert u.registrar_intento_fallido() == 3
    assert u.bloqueo_activo() and u.intentos_fallidos == 0
    assert timedelta(minutes=14) < u.bloqueado_hasta - ahora() <= timedelta(minutes=15)
    assert u.bloqueo_vigente == u.bloqueado_hasta
    assert not u.bloqueo_activo(ahora() + timedelta(minutes=16)), "el bloqueo vence solo"


def test_usuario_reinicio_de_intentos_y_acceso_exitoso():
    u = _usuario(bloqueado_hasta=ahora() + timedelta(minutes=5), intentos_fallidos=2)
    u.reiniciar_intentos()
    assert not u.bloqueo_activo() and u.intentos_fallidos == 0
    u.registrar_intento_fallido()
    u.registrar_acceso_exitoso()
    assert u.intentos_fallidos == 0 and u.ultimo_acceso is not None
    vencido = _usuario(bloqueado_hasta=ahora() - timedelta(minutes=1))
    assert vencido.bloqueo_vigente is None


def test_usuario_roles_que_exigen_agencia():
    assert _usuario().requiere_agencia
    with pytest.raises(ReglaDeNegocio, match="exige una agencia"):
        Usuario.validar_rol_agencia("JEFE_AGENCIA", None)
    Usuario.validar_rol_agencia("ADMIN_BI", None)
    Usuario.validar_rol_agencia("OFICIAL_CREDITO", 1)


# --- ParametroAnalitico ---------------------------------------------------
def test_parametro_valida_su_valor_y_se_protege():
    ParametroAnalitico.validar_valor("peso_prospectos", 0.5)
    ParametroAnalitico.validar_valor("clave_libre", -10)
    with pytest.raises(ReglaDeNegocio, match="entre 0 y 1"):
        ParametroAnalitico.validar_valor("peso_prospectos", 1.5)
    with pytest.raises(ReglaDeNegocio, match="hasta 100"):
        ParametroAnalitico.validar_valor("umbral_mora_max", 0)
    assert ParametroAnalitico(clave_parametro="umbral_mora_max").es_del_motor
    assert not ParametroAnalitico(clave_parametro="clave_libre").es_del_motor
    p = Parametros.desde({"umbral_mora_max": 8.0, "clave_libre": 1.0})
    assert p.umbral_mora_max == 8.0 and p.peso_prospectos == Parametros().peso_prospectos
