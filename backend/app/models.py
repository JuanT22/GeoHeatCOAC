"""Clases «entity» del Modelo de Análisis (BCE) + extensiones de rastreo en vivo.

Patrón «modelo gordo, controlador delgado» (ver docs/ARQUITECTURA_MVC.md): cada clase guarda, además de
sus columnas, las reglas de negocio que dependen solo de ella (o de su agregado inmediato). Los routers
reciben, autorizan y delegan; `services/` orquesta lo que cruza varias entidades. Los métodos de dominio
no consultan la base ni hacen commit, y señalan una regla incumplida con `ReglaDeNegocio`.

Ningún método agrega columnas: el esquema de la base no cambia.
"""
from dataclasses import dataclass, fields, replace
from datetime import date, datetime, timedelta

import bcrypt
from sqlalchemy import DDL, JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint, event
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .config import COSTO_BCRYPT, MAX_INTENTOS, MINUTOS_BLOQUEO
from .database import Base, ahora
from .geodesia import Punto, haversine_km


class ReglaDeNegocio(ValueError):
    """Una operación viola una regla del dominio. El controlador la traduce al código HTTP que corresponda."""


# --- Parámetros del motor analítico (valores de ParametroAnalitico) --------
@dataclass(frozen=True)
class Parametros:
    """Valores por defecto de ParametroAnalitico; cada nombre de campo es su `clave_parametro`."""

    umbral_mora_max: float = 6.0
    umbral_densidad_inec: float = 1200.0
    peso_prospectos: float = 0.4
    referencia_prospectos: float = 25.0
    umbral_penetracion_pct: float = 6.0
    referencia_creditos_barrio: float = 10.0
    corte_oportunidad: float = 50.0
    corte_posicionamiento: float = 50.0
    factor_capacidad_pago: float = 0.7
    tasa_conversion_prospectos: float = 0.03

    @classmethod
    def desde(cls, guardados: dict[str, float]) -> "Parametros":
        """Los valores guardados reemplazan a los por defecto; las claves ajenas al motor se ignoran."""
        claves = {f.name for f in fields(cls)}
        return replace(cls(), **{k: v for k, v in guardados.items() if k in claves})


DESCRIPCION_PARAMETROS = {
    "umbral_mora_max": "% de morosidad a partir del cual el barrio pasa a Oportunidad Baja",
    "umbral_densidad_inec": "Densidad INEC (hab/km²) que aporta medio puntaje de oportunidad",
    "peso_prospectos": "Peso (0 a 1) de los potenciales socios en el score de oportunidad",
    "referencia_prospectos": "Potenciales socios por barrio que aportan medio puntaje",
    "umbral_penetracion_pct": "Socios activos por cada 100 familias que aportan medio puntaje de posicionamiento",
    "referencia_creditos_barrio": "Créditos activos por barrio de referencia (promedio institucional: 10)",
    "corte_oportunidad": "Score mínimo (0 a 100) para Oportunidad Alta",
    "corte_posicionamiento": "Score mínimo (0 a 100) para Posicionamiento Fuerte",
    "factor_capacidad_pago": "Fracción del excedente mensual destinable a cuotas de crédito",
    "tasa_conversion_prospectos": "Fracción de potenciales socios que se espera convertir en crédito",
}
_FRACCIONES = {"peso_prospectos", "factor_capacidad_pago", "tasa_conversion_prospectos"}


# --- Matriz Estratégica 2x2 -----------------------------------------------
ESTRATEGIAS = {
    "ALTA_FUERTE": "VISITAS FRECUENTES: novaciones, ampliación de montos y reactivación de exsocios",
    "ALTA_DEBIL": "VISITAS FRECUENTES PARA REFORZAR LA POSICIÓN: brigadas comerciales, promoción y captación",
    "BAJA_FUERTE": "VISITAS MODERADAS PARA MANTENER LA POSICIÓN ACTUAL",
    "BAJA_DEBIL": "VISITAS MÍNIMAS",
}
CUADRANTES = tuple(ESTRATEGIAS)


def saturacion(valor: float, referencia: float) -> float:
    """Curva 0..1 que vale 0.5 cuando `valor` iguala a la referencia."""
    return valor / (valor + referencia)


@dataclass(frozen=True)
class Clasificacion:
    score_oportunidad: float
    score_posicionamiento: float
    cuadrante: str

    @property
    def estrategia(self) -> str:
        return ESTRATEGIAS[self.cuadrante]


def clasificar(
    p: Parametros, *, densidad: float, familias: int, mora: float, potenciales: int, socios: int, creditos: int
) -> Clasificacion:
    """Fórmula de la Matriz 2x2. Pura: el What-If la usa con parámetros que no se guardan."""
    peso_resto = (1 - p.peso_prospectos) / 2
    oportunidad = 100 * (
        p.peso_prospectos * saturacion(potenciales, p.referencia_prospectos)
        + peso_resto * saturacion(densidad, p.umbral_densidad_inec)
        + peso_resto * (1 - saturacion(mora, p.umbral_mora_max))
    )
    penetracion = 100 * socios / familias if familias else 0.0
    posicionamiento = 100 * (
        0.6 * saturacion(penetracion, p.umbral_penetracion_pct)
        + 0.4 * saturacion(creditos, p.referencia_creditos_barrio)
    )
    if mora > p.umbral_mora_max:  # regla de negocio: mora elevada => Oportunidad Baja
        oportunidad = min(oportunidad, p.corte_oportunidad * 0.95)
    alta = oportunidad >= p.corte_oportunidad
    fuerte = posicionamiento >= p.corte_posicionamiento
    return Clasificacion(
        round(oportunidad, 2),
        round(posicionamiento, 2),
        f"{'ALTA' if alta else 'BAJA'}_{'FUERTE' if fuerte else 'DEBIL'}",
    )


# --- Contraseñas (bcrypt) --------------------------------------------------
def hashear_clave(clave: str) -> str:
    return bcrypt.hashpw(clave.encode(), bcrypt.gensalt(COSTO_BCRYPT)).decode()


def clave_coincide(clave: str, hash_: str) -> bool:
    datos = clave.encode()
    return len(datos) <= 72 and bcrypt.checkpw(datos, hash_.encode())  # 72 bytes: límite de bcrypt


# ===========================================================================
class Usuario(Base):
    """«PerfilUsuario» del Modelo de Análisis."""

    __tablename__ = "usuarios"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(50), unique=True)
    nombre_completo: Mapped[str] = mapped_column(String(120))
    cargo: Mapped[str] = mapped_column(String(120), default="")
    rol: Mapped[str] = mapped_column(String(30))
    agencia_id: Mapped[int | None] = mapped_column(ForeignKey("agencias.id"))
    password_hash: Mapped[str] = mapped_column(String(100))
    activo: Mapped[bool] = mapped_column(Boolean, default=True)
    intentos_fallidos: Mapped[int] = mapped_column(Integer, default=0)
    bloqueado_hasta: Mapped[datetime | None] = mapped_column(DateTime)
    ultimo_acceso: Mapped[datetime | None] = mapped_column(DateTime)

    agencia: Mapped["Agencia | None"] = relationship()

    ROLES_CON_AGENCIA = ("JEFE_AGENCIA", "OFICIAL_CREDITO")

    # Contraseña
    def establecer_clave(self, clave: str) -> None:
        self.password_hash = hashear_clave(clave)

    def verificar_clave(self, clave: str) -> bool:
        return clave_coincide(clave, self.password_hash)

    def credenciales_validas(self, clave: str, *, modo_demo: bool, clave_demo: str) -> bool:
        """Clave correcta, cuenta activa y, fuera del modo demo, nunca la clave demo (que es pública).

        El modo demo es configuración del despliegue: lo inyecta el servicio de autenticación.
        """
        return self.verificar_clave(clave) and bool(self.activo) and (modo_demo or clave != clave_demo)

    # Bloqueo por intentos fallidos (CU-001, flujo 3b)
    def bloqueo_activo(self, momento: datetime | None = None) -> bool:
        return self.bloqueado_hasta is not None and self.bloqueado_hasta > (momento or ahora())

    @property
    def bloqueo_vigente(self) -> datetime | None:
        """`bloqueado_hasta` solo si aún no vence: lo que se muestra al administrador."""
        return self.bloqueado_hasta if self.bloqueo_activo() else None

    def registrar_intento_fallido(self, max_intentos: int = MAX_INTENTOS, minutos: int = MINUTOS_BLOQUEO) -> int:
        """Cuenta el intento y, al llegar al máximo, bloquea la cuenta. Devuelve el número de este intento."""
        intento = (self.intentos_fallidos or 0) + 1
        self.intentos_fallidos = intento
        if intento >= max_intentos:
            self.intentos_fallidos = 0
            self.bloqueado_hasta = ahora() + timedelta(minutes=minutos)
        return intento

    def reiniciar_intentos(self) -> None:
        """Quita el bloqueo y el conteo de fallos (desbloqueo por el administrador o cambio de clave)."""
        self.intentos_fallidos, self.bloqueado_hasta = 0, None

    def registrar_acceso_exitoso(self) -> None:
        self.reiniciar_intentos()
        self.ultimo_acceso = ahora()

    # Rol y agencia
    @property
    def requiere_agencia(self) -> bool:
        return self.rol in self.ROLES_CON_AGENCIA

    @classmethod
    def validar_rol_agencia(cls, rol: str, agencia_id: int | None) -> None:
        if agencia_id is None and rol in cls.ROLES_CON_AGENCIA:
            raise ReglaDeNegocio(f"El rol {rol} exige una agencia")


class ZonaComercial(Base):
    __tablename__ = "zonas_comerciales"
    id: Mapped[int] = mapped_column(primary_key=True)
    codigo_zona: Mapped[str] = mapped_column(String(10), unique=True)
    nombre_zona: Mapped[str] = mapped_column(String(80))
    descripcion: Mapped[str] = mapped_column(String(300), default="")

    agencias: Mapped[list["Agencia"]] = relationship(back_populates="zona")


class Agencia(Base):
    __tablename__ = "agencias"
    id: Mapped[int] = mapped_column(primary_key=True)
    zona_id: Mapped[int] = mapped_column(ForeignKey("zonas_comerciales.id"), index=True)
    nombre_agencia: Mapped[str] = mapped_column(String(80), unique=True)
    canton: Mapped[str] = mapped_column(String(80))
    provincia: Mapped[str] = mapped_column(String(80))
    direccion: Mapped[str] = mapped_column(String(200), default="")
    latitud: Mapped[float] = mapped_column(Float)
    longitud: Mapped[float] = mapped_column(Float)
    meta_cartera_mensual: Mapped[float] = mapped_column(Float, default=0)

    zona: Mapped[ZonaComercial] = relationship(back_populates="agencias")

    @property
    def punto(self) -> Punto:
        return (self.latitud, self.longitud)


class Barrio(Base):
    __tablename__ = "barrios"
    id: Mapped[int] = mapped_column(primary_key=True)
    agencia_id: Mapped[int] = mapped_column(ForeignKey("agencias.id"), index=True)
    codigo_inec: Mapped[str] = mapped_column(String(20), unique=True)
    nombre_barrio: Mapped[str] = mapped_column(String(120))
    parroquia: Mapped[str] = mapped_column(String(80), default="")
    canton: Mapped[str] = mapped_column(String(80))
    provincia: Mapped[str] = mapped_column(String(80))
    latitud: Mapped[float] = mapped_column(Float)
    longitud: Mapped[float] = mapped_column(Float)
    radio_metros: Mapped[float] = mapped_column(Float, default=400)
    densidad_poblacional_inec: Mapped[float] = mapped_column(Float, default=0)  # hab/km²
    numero_familias: Mapped[int] = mapped_column(Integer, default=0)

    agencia: Mapped[Agencia] = relationship()
    indicadores: Mapped[list["IndicadorBarrio"]] = relationship(
        back_populates="barrio", cascade="all, delete-orphan"
    )

    # Límites de Ecuador exigidos para toda coordenada que ingresa al sistema (única fuente).
    LAT_MIN, LAT_MAX = -5.0, 1.5
    LNG_MIN, LNG_MAX = -92.0, -75.0

    @classmethod
    def coordenadas_en_ecuador(cls, latitud: float, longitud: float) -> bool:
        return cls.LAT_MIN <= latitud <= cls.LAT_MAX and cls.LNG_MIN <= longitud <= cls.LNG_MAX

    @classmethod
    def validar_coordenadas(cls, latitud: float, longitud: float) -> None:
        if not cls.coordenadas_en_ecuador(latitud, longitud):
            raise ReglaDeNegocio(f"Coordenadas fuera de Ecuador: {latitud}, {longitud}")

    @property
    def punto(self) -> Punto:
        return (self.latitud, self.longitud)

    def distancia_metros(self, punto: Punto) -> float:
        """Distancia en línea recta del punto al centroide del barrio."""
        return haversine_km(punto, self.punto) * 1000

    def contiene(self, punto: Punto) -> bool:
        """Geocerca: el punto cae dentro del radio del barrio."""
        return self.distancia_metros(punto) <= self.radio_metros


class IndicadorBarrio(Base):
    __tablename__ = "indicadores_barrio"
    __table_args__ = (UniqueConstraint("barrio_id", "periodo_corte"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    barrio_id: Mapped[int] = mapped_column(ForeignKey("barrios.id"), index=True)
    periodo_corte: Mapped[date] = mapped_column(Date, index=True)
    monto_cartera_colocada: Mapped[float] = mapped_column(Float, default=0)
    numero_creditos_activos: Mapped[int] = mapped_column(Integer, default=0)
    monto_cartera_vencida: Mapped[float] = mapped_column(Float, default=0)
    indice_morosidad_porcentaje: Mapped[float] = mapped_column(Float, default=0)
    total_socios_activos: Mapped[int] = mapped_column(Integer, default=0)
    total_potenciales_socios: Mapped[int] = mapped_column(Integer, default=0)
    cuadrante_matriz_2x2: Mapped[str] = mapped_column(String(20), default="BAJA_DEBIL")
    estrategia_sugerida: Mapped[str] = mapped_column(String(200), default="")
    score_oportunidad: Mapped[float] = mapped_column(Float, default=0)
    score_posicionamiento: Mapped[float] = mapped_column(Float, default=0)

    barrio: Mapped[Barrio] = relationship(back_populates="indicadores")

    # Cartera y morosidad
    @staticmethod
    def calcular_morosidad(colocada: float, vencida: float) -> float:
        """% de cartera vencida sobre colocada; sirve también para sumas de varios barrios."""
        return round(100 * vencida / colocada, 2) if colocada else 0.0

    @staticmethod
    def validar_cartera(colocada: float, vencida: float) -> None:
        if vencida > colocada:
            raise ReglaDeNegocio("monto_cartera_vencida es mayor que monto_cartera_colocada")

    def registrar_cartera(self, colocada: float, vencida: float, creditos: int) -> None:
        """Valida y guarda un corte de cartera, manteniendo la morosidad coherente con sus montos."""
        self.validar_cartera(colocada, vencida)
        self.monto_cartera_colocada, self.monto_cartera_vencida = colocada, vencida
        self.numero_creditos_activos = creditos
        self.indice_morosidad_porcentaje = self.calcular_morosidad(colocada, vencida)

    def supera_umbral_mora(self, umbral: float) -> bool:
        return self.indice_morosidad_porcentaje > umbral

    @staticmethod
    def periodo_por_defecto(ultimo: date | None, hoy: date | None = None) -> date:
        """Corte vigente de la base o, si no hay ninguno, el cierre del mes anterior."""
        return ultimo or (hoy or ahora().date()).replace(day=1) - timedelta(days=1)

    def ajustar_potenciales(self, delta: int) -> None:
        """Estimación de mercado: sube o baja con cada prospecto, nunca por debajo de cero."""
        self.total_potenciales_socios = max(0, (self.total_potenciales_socios or 0) + delta)

    # Matriz 2x2
    def clasificar(self, p: Parametros, barrio: Barrio | None = None) -> Clasificacion:
        """Cuadrante con los umbrales de ParametroAnalitico (o los de un escenario What-If)."""
        barrio = barrio or self.barrio
        return clasificar(
            p,
            densidad=barrio.densidad_poblacional_inec,
            familias=barrio.numero_familias,
            mora=self.indice_morosidad_porcentaje,
            potenciales=self.total_potenciales_socios,
            socios=self.total_socios_activos,
            creditos=self.numero_creditos_activos,
        )

    def aplicar_clasificacion(self, p: Parametros, barrio: Barrio | None = None) -> Clasificacion:
        c = self.clasificar(p, barrio)
        self.score_oportunidad, self.score_posicionamiento = c.score_oportunidad, c.score_posicionamiento
        self.cuadrante_matriz_2x2, self.estrategia_sugerida = c.cuadrante, c.estrategia
        return c

    def tipo_gestion_sugerida(self, p: Parametros) -> str:
        if self.supera_umbral_mora(p.umbral_mora_max):
            return "COBRANZA"
        return {"ALTA_FUERTE": "NOVACION", "ALTA_DEBIL": "BRIGADA", "BAJA_FUERTE": "NOVACION"}.get(
            self.cuadrante_matriz_2x2, "PROSPECCION"
        )

    @property
    def ticket_promedio(self) -> float:
        n = self.numero_creditos_activos
        return self.monto_cartera_colocada / n if n else 0.0

    def cartera_esperada(self, p: Parametros) -> float:
        """Potenciales × tasa de conversión × crédito promedio del barrio (sin redondear)."""
        return self.total_potenciales_socios * p.tasa_conversion_prospectos * self.ticket_promedio


class PotencialSocio(Base):
    __tablename__ = "potenciales_socios"
    id: Mapped[int] = mapped_column(primary_key=True)
    barrio_id: Mapped[int] = mapped_column(ForeignKey("barrios.id"), index=True)
    identificacion: Mapped[str] = mapped_column(String(13), unique=True)
    nombre_completo: Mapped[str] = mapped_column(String(150))
    nombre_negocio: Mapped[str] = mapped_column(String(150), default="")
    telefono: Mapped[str] = mapped_column(String(20), default="")
    actividad_economica: Mapped[str] = mapped_column(String(20))
    latitud: Mapped[float] = mapped_column(Float)
    longitud: Mapped[float] = mapped_column(Float)
    direccion_referencia: Mapped[str] = mapped_column(String(250), default="")
    ingresos_mensuales: Mapped[float] = mapped_column(Float, default=0)
    gastos_mensuales: Mapped[float] = mapped_column(Float, default=0)
    activos_totales: Mapped[float] = mapped_column(Float, default=0)
    pasivos_totales: Mapped[float] = mapped_column(Float, default=0)
    capacidad_pago_mensual: Mapped[float] = mapped_column(Float, default=0)
    monto_credito_solicitado: Mapped[float] = mapped_column(Float, default=0)
    estado_prospecto: Mapped[str] = mapped_column(String(20), default="NUEVO")
    registrado_por: Mapped[str] = mapped_column(String(120), default="")
    origen_registro: Mapped[str] = mapped_column(String(20), default="WEB")
    fecha_registro: Mapped[datetime] = mapped_column(DateTime, default=ahora)

    barrio: Mapped[Barrio] = relationship()

    # Semáforo: los mismos umbrales que frontend/src/lib/viabilidad.ts (propuestos, por validar).
    PLAZO_REFERENCIA_MESES = 24
    COBERTURA_HOLGADA = 1.3
    VIABLE, REQUIERE_GARANTIA, CAPACIDAD_AJUSTADA = "VIABLE", "REQUIERE_GARANTIA", "CAPACIDAD_AJUSTADA"

    # Microbalance
    @property
    def flujo_neto_mensual(self) -> float:
        return (self.ingresos_mensuales or 0) - (self.gastos_mensuales or 0)

    @property
    def patrimonio_neto(self) -> float:
        return (self.activos_totales or 0) - (self.pasivos_totales or 0)

    def calcular_capacidad_pago(self, factor: float) -> float:
        """Fracción del excedente mensual que puede destinarse a cuotas (`factor_capacidad_pago`)."""
        return round(max(0.0, self.flujo_neto_mensual) * factor, 2)

    def actualizar_capacidad_pago(self, factor: float) -> None:
        """La capacidad de pago es un dato derivado: se recalcula siempre que cambia el microbalance."""
        self.capacidad_pago_mensual = self.calcular_capacidad_pago(factor)

    @property
    def cuota_referencia(self) -> float:
        """Monto / 24 meses, sin intereses."""
        return (self.monto_credito_solicitado or 0) / self.PLAZO_REFERENCIA_MESES

    @property
    def viabilidad_crediticia(self) -> str | None:
        """Semáforo orientativo; None si no hay ingresos o monto que evaluar. No se guarda ni sustituye al análisis."""
        if not (self.ingresos_mensuales or 0) > 0 or not (self.monto_credito_solicitado or 0) > 0:
            return None
        if (self.capacidad_pago_mensual or 0) < self.cuota_referencia * self.COBERTURA_HOLGADA:
            return self.CAPACIDAD_AJUSTADA
        if self.patrimonio_neto < self.monto_credito_solicitado:
            return self.REQUIERE_GARANTIA
        return self.VIABLE

    # Modo Rural
    def es_reenvio_de(self, capturado_en: datetime | None, registrado_por: str) -> bool:
        """La misma captura reenviada tras perder la respuesta: misma hora de captura y mismo autor."""
        return capturado_en is not None and (self.fecha_registro, self.registrado_por) == (capturado_en, registrado_por)


class HojaRutaSemanal(Base):
    __tablename__ = "hojas_ruta"
    id: Mapped[int] = mapped_column(primary_key=True)
    codigo_ruta: Mapped[str] = mapped_column(String(40), unique=True)
    agencia_id: Mapped[int] = mapped_column(ForeignKey("agencias.id"), index=True)
    oficial_credito: Mapped[str] = mapped_column(String(120), index=True)
    semana_numero: Mapped[int] = mapped_column(Integer)
    fecha_inicio: Mapped[date] = mapped_column(Date)
    fecha_fin: Mapped[date] = mapped_column(Date)
    estado: Mapped[str] = mapped_column(String(20), default="PLANIFICADA")
    distancia_total_km: Mapped[float] = mapped_column(Float, default=0)
    cartera_objetivo: Mapped[float] = mapped_column(Float, default=0)
    observaciones: Mapped[str] = mapped_column(Text, default="")

    agencia: Mapped[Agencia] = relationship()
    visitas: Mapped[list["DetalleVisitaRuta"]] = relationship(
        back_populates="hoja_ruta",
        cascade="all, delete-orphan",
        order_by="DetalleVisitaRuta.orden_secuencial",
    )

    PLANIFICADA, EN_CURSO, COMPLETADA = "PLANIFICADA", "EN_CURSO", "COMPLETADA"

    @property
    def total_paradas(self) -> int:
        return len(self.visitas)

    @property
    def paradas_visitadas(self) -> int:
        return sum(v.visitada for v in self.visitas)

    @property
    def paradas_pendientes(self) -> int:
        return self.total_paradas - self.paradas_visitadas

    @property
    def porcentaje_cumplimiento(self) -> float:
        return round(100 * self.paradas_visitadas / self.total_paradas, 1) if self.total_paradas else 0.0

    @property
    def prospectos_captados(self) -> int:
        return sum(v.prospectos_captados for v in self.visitas)

    @property
    def siguiente_parada(self) -> "DetalleVisitaRuta | None":
        return next((v for v in self.visitas if v.por_visitar), None)

    @property
    def es_editable(self) -> bool:
        """Paradas y oficial solo cambian antes de salir a campo; las ejecutadas se conservan para auditoría."""
        return self.estado == self.PLANIFICADA

    def esta_cerrada(self, hoy: date) -> bool:
        """Completada o con su semana vencida: ya corresponde evaluar su cumplimiento."""
        return self.estado == self.COMPLETADA or self.fecha_fin < hoy

    def completar_si_corresponde(self) -> bool:
        """Pasa a COMPLETADA cuando no quedan paradas por visitar."""
        if self.siguiente_parada is None:
            self.estado = self.COMPLETADA
            return True
        return False

    def reiniciar_visitas(self) -> None:
        """Solo para la demostración: deja todas las paradas pendientes y la ruta en curso."""
        for visita in self.visitas:
            visita.reiniciar()
        self.estado = self.EN_CURSO


class DetalleVisitaRuta(Base):
    __tablename__ = "detalles_visita_ruta"
    id: Mapped[int] = mapped_column(primary_key=True)
    hoja_ruta_id: Mapped[int] = mapped_column(ForeignKey("hojas_ruta.id"), index=True)
    barrio_id: Mapped[int] = mapped_column(ForeignKey("barrios.id"), index=True)
    orden_secuencial: Mapped[int] = mapped_column(Integer)
    tipo_gestion: Mapped[str] = mapped_column(String(20))
    estado_visita: Mapped[str] = mapped_column(String(20), default="PENDIENTE")
    hora_checkin: Mapped[datetime | None] = mapped_column(DateTime)
    lat_checkin: Mapped[float | None] = mapped_column(Float)
    lng_checkin: Mapped[float | None] = mapped_column(Float)
    prospectos_captados: Mapped[int] = mapped_column(Integer, default=0)
    observaciones_campo: Mapped[str] = mapped_column(Text, default="")

    hoja_ruta: Mapped[HojaRutaSemanal] = relationship(back_populates="visitas")
    barrio: Mapped[Barrio] = relationship()

    PENDIENTE, EN_SITIO, VISITADO, REPROGRAMADO = "PENDIENTE", "EN_SITIO", "VISITADO", "REPROGRAMADO"
    # VISITADO es definitivo: un check-in no se deshace (salvo el reinicio explícito de la demo).
    TRANSICIONES = {
        PENDIENTE: {EN_SITIO, VISITADO, REPROGRAMADO},
        EN_SITIO: {PENDIENTE, VISITADO, REPROGRAMADO},
        REPROGRAMADO: {PENDIENTE},
        VISITADO: set(),
    }

    @property
    def estado_actual(self) -> str:
        return self.estado_visita or self.PENDIENTE  # un objeto aún sin flush no tiene el default de la columna

    @property
    def visitada(self) -> bool:
        return self.estado_actual == self.VISITADO

    @property
    def por_visitar(self) -> bool:
        return self.estado_actual in (self.PENDIENTE, self.EN_SITIO)

    def transicionar(self, nuevo: str) -> None:
        actual = self.estado_actual
        if nuevo != actual and nuevo not in self.TRANSICIONES.get(actual, set()):
            raise ReglaDeNegocio(f"Transición de visita no permitida: {actual} -> {nuevo}")
        self.estado_visita = nuevo

    def marcar_proximidad(self, dentro: bool) -> None:
        """Con el GPS del oficial: EN_SITIO dentro de la geocerca, PENDIENTE fuera de ella."""
        self.transicionar(self.EN_SITIO if dentro else self.PENDIENTE)

    def es_reenvio(self, capturado_en: datetime | None, punto: Punto) -> bool:
        """El mismo check-in reenviado desde la cola del Modo Rural tras perder la respuesta."""
        return (
            self.visitada
            and capturado_en is not None
            and (self.hora_checkin, self.lat_checkin, self.lng_checkin) == (capturado_en, *punto)
        )

    def registrar_checkin(self, momento: datetime, punto: Punto, prospectos: int, observaciones: str) -> None:
        """Marca la parada como VISITADO. `momento` es la hora real de captura, no la de llegada al servidor."""
        if self.visitada:
            raise ReglaDeNegocio("La parada ya tiene check-in registrado")
        self.transicionar(self.VISITADO)
        self.hora_checkin = momento
        self.lat_checkin, self.lng_checkin = punto
        self.prospectos_captados = prospectos
        self.observaciones_campo = observaciones

    def distancia_checkin_metros(self, punto: Punto) -> int:
        return round(self.barrio.distancia_metros(punto))

    @property
    def fuera_de_geocerca(self) -> bool:
        """El check-in se aceptó, pero lejos del barrio: queda señalado para el supervisor."""
        if self.lat_checkin is None or self.lng_checkin is None:
            return False
        return not self.barrio.contiene((self.lat_checkin, self.lng_checkin))

    def reiniciar(self) -> None:
        self.estado_visita, self.hora_checkin, self.lat_checkin, self.lng_checkin = self.PENDIENTE, None, None, None
        self.prospectos_captados, self.observaciones_campo = 0, ""


class UbicacionOficialVivo(Base):
    __tablename__ = "ubicaciones_oficial_vivo"
    id: Mapped[int] = mapped_column(primary_key=True)
    oficial_nombre: Mapped[str] = mapped_column(String(120), unique=True)
    cargo: Mapped[str] = mapped_column(String(80), default="Oficial de Crédito")
    usuario_id: Mapped[int | None] = mapped_column(ForeignKey("usuarios.id"), unique=True)
    agencia_id: Mapped[int] = mapped_column(ForeignKey("agencias.id"))
    hoja_ruta_activa_id: Mapped[int | None] = mapped_column(ForeignKey("hojas_ruta.id", ondelete="SET NULL"))
    latitud: Mapped[float] = mapped_column(Float)
    longitud: Mapped[float] = mapped_column(Float)
    velocidad_kmh: Mapped[float] = mapped_column(Float, default=0)
    bateria_porcentaje: Mapped[int] = mapped_column(Integer, default=100)
    estado_actividad: Mapped[str] = mapped_column(String(20), default="DISPONIBLE")
    barrio_actual: Mapped[str] = mapped_column(String(120), default="")
    ultima_actualizacion: Mapped[datetime] = mapped_column(DateTime, default=ahora)

    agencia: Mapped[Agencia] = relationship()
    hoja_ruta_activa: Mapped[HojaRutaSemanal | None] = relationship()


class HistorialTrackingOficial(Base):
    __tablename__ = "historial_tracking_oficial"
    id: Mapped[int] = mapped_column(primary_key=True)
    oficial_id: Mapped[int] = mapped_column(ForeignKey("ubicaciones_oficial_vivo.id"), index=True)
    latitud: Mapped[float] = mapped_column(Float)
    longitud: Mapped[float] = mapped_column(Float)
    timestamp: Mapped[datetime] = mapped_column(DateTime, default=ahora)


class ArchivoCargaCSV(Base):
    __tablename__ = "archivos_carga_csv"
    id: Mapped[int] = mapped_column(primary_key=True)
    nombre_archivo: Mapped[str] = mapped_column(String(255))
    tipo_dataset: Mapped[str] = mapped_column(String(30))
    total_filas: Mapped[int] = mapped_column(Integer, default=0)
    filas_validas: Mapped[int] = mapped_column(Integer, default=0)
    filas_con_error: Mapped[int] = mapped_column(Integer, default=0)
    estado_procesamiento: Mapped[str] = mapped_column(String(30))
    errores: Mapped[list] = mapped_column(JSON, default=list)  # [{fila, motivo, datos}]
    usuario_responsable: Mapped[str] = mapped_column(String(120), default="")
    fecha_carga: Mapped[datetime] = mapped_column(DateTime, default=ahora)

    # Estados que ya consume el frontend (Ingesta.tsx): se conservan sus valores para no romper el contrato JSON.
    PROCESANDO = "PROCESANDO"
    PROCESADO = "COMPLETADO"  # todas las filas válidas
    CON_OBSERVACIONES = "COMPLETADO_CON_ERRORES"  # errores aislados; las válidas se cargaron
    FALLIDO = "RECHAZADO"  # archivo ilegible o ninguna fila válida

    def validar_conteos(self) -> None:
        if min(self.filas_validas, self.filas_con_error) < 0:
            raise ReglaDeNegocio("Los conteos de filas no pueden ser negativos")
        if self.filas_validas + self.filas_con_error > self.total_filas:
            raise ReglaDeNegocio("filas_validas + filas_con_error supera total_filas")

    def calcular_estado(self) -> str:
        if not self.filas_con_error:
            return self.PROCESADO
        return self.CON_OBSERVACIONES if self.filas_validas else self.FALLIDO

    def registrar_resultado(self, total_filas: int, errores: list[dict]) -> None:
        """Cierra el procesamiento: conteos coherentes y estado derivado de ellos."""
        self.total_filas, self.filas_con_error = total_filas, len(errores)
        self.filas_validas = total_filas - len(errores)
        self.errores = errores
        self.validar_conteos()
        self.estado_procesamiento = self.calcular_estado()

    def rechazar(self, motivo: str) -> None:
        """El archivo completo no es procesable (formato, cabeceras o tamaño)."""
        self.estado_procesamiento = self.FALLIDO
        self.errores = [{"fila": 1, "motivo": motivo, "datos": {}}]


class ParametroAnalitico(Base):
    __tablename__ = "parametros_analiticos"
    id: Mapped[int] = mapped_column(primary_key=True)
    clave_parametro: Mapped[str] = mapped_column(String(60), unique=True)
    descripcion: Mapped[str] = mapped_column(String(300), default="")
    valor_numerico: Mapped[float] = mapped_column(Float)

    @staticmethod
    def error_valor(clave: str, valor: float) -> str | None:
        """Motivo por el que `valor` dejaría al motor en un estado inválido, o None si es aceptable."""
        if clave not in DESCRIPCION_PARAMETROS:
            return None
        if clave in _FRACCIONES:
            return None if 0 <= valor <= 1 else f"{clave} debe estar entre 0 y 1"
        if clave.startswith("corte_") or clave.endswith("_pct") or clave == "umbral_mora_max":
            return None if 0 < valor <= 100 else f"{clave} debe ser mayor que 0 y hasta 100"
        return None if valor > 0 else f"{clave} debe ser mayor que 0"

    @classmethod
    def validar_valor(cls, clave: str, valor: float) -> None:
        if error := cls.error_valor(clave, valor):
            raise ReglaDeNegocio(error)

    @property
    def es_del_motor(self) -> bool:
        """Los parámetros del motor analítico se editan, no se eliminan."""
        return self.clave_parametro in DESCRIPCION_PARAMETROS


class BitacoraAuditoria(Base):
    __tablename__ = "bitacora_auditoria"
    id: Mapped[int] = mapped_column(primary_key=True)
    usuario_responsable: Mapped[str] = mapped_column(String(120))
    tipo_evento: Mapped[str] = mapped_column(String(40), index=True)
    entidad_afectada: Mapped[str] = mapped_column(String(60))
    detalle_cambio: Mapped[str] = mapped_column(Text)
    direccion_ip: Mapped[str] = mapped_column(String(45), default="")
    fecha_hora: Mapped[datetime] = mapped_column(DateTime, default=ahora, index=True)


# RF-014: la bitácora es inmutable también a nivel de base de datos.
for _operacion in ("UPDATE", "DELETE"):
    event.listen(
        BitacoraAuditoria.__table__,
        "after_create",
        DDL(
            f"CREATE TRIGGER IF NOT EXISTS bitacora_sin_{_operacion.lower()} "
            f"BEFORE {_operacion} ON bitacora_auditoria "
            "BEGIN SELECT RAISE(ABORT, 'La bitacora de auditoria es inmutable'); END"
        ),
    )
