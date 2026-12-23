"""Vista JSON (contratos Pydantic v2): estructura, tipos y serialización hacia React, /movil y /demo-dual.

Aquí no se duplican reglas de negocio: los límites que dependen del dominio se toman de `models.py`.
"""
from datetime import date, datetime
from enum import Enum
from typing import Annotated

from pydantic import AfterValidator, AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from .database import ahora, en_ecuador
from .models import Barrio

# Límites de Ecuador: la regla vive en Barrio; aquí solo se declaran en el contrato (y en /docs).
LAT_MIN, LAT_MAX = Barrio.LAT_MIN, Barrio.LAT_MAX
LNG_MIN, LNG_MAX = Barrio.LNG_MIN, Barrio.LNG_MAX

Latitud = Annotated[float, Field(ge=LAT_MIN, le=LAT_MAX)]
Longitud = Annotated[float, Field(ge=LNG_MIN, le=LNG_MAX)]
Monto = Annotated[float, Field(ge=0, le=1e12, allow_inf_nan=False)]
Entero = Annotated[int, Field(ge=0, le=100_000_000)]
Texto = Annotated[str, Field(min_length=1, max_length=120)]


class ActividadEconomica(str, Enum):
    MICROEMPRESA = "MICROEMPRESA"
    COMERCIO = "COMERCIO"
    AGROPECUARIO = "AGROPECUARIO"
    SERVICIOS = "SERVICIOS"


class EstadoProspecto(str, Enum):
    NUEVO = "NUEVO"
    EN_EVALUACION = "EN_EVALUACION"
    APROBADO = "APROBADO"
    DESCARTADO = "DESCARTADO"


class OrigenRegistro(str, Enum):
    MOVIL_CAMPO = "MOVIL_CAMPO"
    WEB = "WEB"
    CSV = "CSV"


class EstadoRuta(str, Enum):
    PLANIFICADA = "PLANIFICADA"
    EN_CURSO = "EN_CURSO"
    COMPLETADA = "COMPLETADA"


class TipoGestion(str, Enum):
    PROSPECCION = "PROSPECCION"
    COBRANZA = "COBRANZA"
    NOVACION = "NOVACION"
    BRIGADA = "BRIGADA"


class Rol(str, Enum):
    ADMIN_BI = "ADMIN_BI"
    JEFE_AGENCIA = "JEFE_AGENCIA"
    OFICIAL_CREDITO = "OFICIAL_CREDITO"
    SUPERVISOR_METODOLOGICO = "SUPERVISOR_METODOLOGICO"


class Cuadrante(str, Enum):
    ALTA_FUERTE = "ALTA_FUERTE"
    ALTA_DEBIL = "ALTA_DEBIL"
    BAJA_FUERTE = "BAJA_FUERTE"
    BAJA_DEBIL = "BAJA_DEBIL"


class CapaCalor(str, Enum):
    CARTERA = "CARTERA"
    CREDITOS = "CREDITOS"
    MOROSIDAD = "MOROSIDAD"
    POTENCIALES = "POTENCIALES"
    DENSIDAD_INEC = "DENSIDAD_INEC"


class TipoDataset(str, Enum):
    CARTERA_MOROSIDAD = "CARTERA_MOROSIDAD"
    DENSIDAD_INEC = "DENSIDAD_INEC"
    POTENCIALES_SOCIOS = "POTENCIALES_SOCIOS"


class Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid", use_enum_values=True, validate_default=True, str_strip_whitespace=True)


class Edicion(Entrada):
    """Edición parcial: los campos omitidos no cambian; `null` explícito no es válido."""

    model_config = ConfigDict(validate_default=False)

    @model_validator(mode="before")
    @classmethod
    def _sin_nulos(cls, datos):
        if isinstance(datos, dict) and (nulos := [k for k, v in datos.items() if v is None]):
            raise ValueError(f"No se admite null en: {', '.join(nulos)}")
        return datos


class CapturaCampo(Entrada):
    """Momento real del registro en la app: con Modo Rural puede ser muy anterior a su envío."""

    capturado_en: AwareDatetime | None = Field(None, description="Con zona horaria. Reenviar la misma captura no la duplica")
    sin_senal: bool = False

    @field_validator("capturado_en")
    @classmethod
    def _hora_local(cls, valor: datetime | None) -> datetime | None:
        """Hora de Ecuador sin tzinfo, como el resto de la base. Un reloj adelantado no registra visitas futuras."""
        return min(en_ecuador(valor), ahora()) if valor else None


class Salida(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int


# --- Usuarios -------------------------------------------------------------
def _limite_bcrypt(clave: str) -> str:
    if len(clave.encode()) > 72:
        raise ValueError("La contraseña no puede superar 72 bytes")
    return clave


# str_strip_whitespace no debe alterar las contraseñas: de ahí strip_whitespace=False.
Clave = Annotated[str, Field(min_length=8), StringConstraints(strip_whitespace=False), AfterValidator(_limite_bcrypt)]
NombreAcceso = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, pattern=r"^[a-zA-Z0-9._-]{3,50}$")]


class LoginEntrada(Entrada):
    username: Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, max_length=50)]
    password: Annotated[str, StringConstraints(strip_whitespace=False, max_length=200)]


class UsuarioCrear(Entrada):
    username: NombreAcceso
    nombre_completo: str = Field(min_length=3, max_length=120)
    cargo: str = Field("", max_length=120)
    rol: Rol
    agencia_id: int | None = Field(None, description="Obligatoria para JEFE_AGENCIA y OFICIAL_CREDITO")
    password: Clave


class UsuarioEditar(Edicion):
    nombre_completo: str | None = Field(None, min_length=3, max_length=120)
    cargo: str | None = Field(None, max_length=120)
    rol: Rol | None = None
    agencia_id: int | None = None
    password: Clave | None = None
    activo: bool | None = None


class UsuarioSalida(Salida):
    username: str
    nombre_completo: str
    cargo: str
    rol: Rol
    agencia_id: int | None
    activo: bool
    # Solo el bloqueo vigente: la regla es de Usuario.bloqueo_vigente; el JSON conserva el nombre `bloqueado_hasta`.
    bloqueado_hasta: datetime | None = Field(validation_alias="bloqueo_vigente")
    ultimo_acceso: datetime | None


# --- Zonas y agencias -----------------------------------------------------
class ZonaSalida(Salida):
    codigo_zona: str
    nombre_zona: str
    descripcion: str


class AgenciaCrear(Entrada):
    zona_id: int
    nombre_agencia: Texto
    canton: Texto
    provincia: Texto
    direccion: str = Field("", max_length=200)
    latitud: Latitud
    longitud: Longitud
    meta_cartera_mensual: Monto = 0


class AgenciaEditar(Edicion):
    zona_id: int | None = None
    nombre_agencia: Texto | None = None
    canton: Texto | None = None
    provincia: Texto | None = None
    direccion: str | None = Field(None, max_length=200)
    latitud: Latitud | None = None
    longitud: Longitud | None = None
    meta_cartera_mensual: Monto | None = None


class AgenciaSalida(Salida):
    zona_id: int
    nombre_agencia: str
    canton: str
    provincia: str
    direccion: str
    latitud: float
    longitud: float
    meta_cartera_mensual: float


# --- Barrios --------------------------------------------------------------
class BarrioCrear(Entrada):
    agencia_id: int
    codigo_inec: str = Field(min_length=1, max_length=20)
    nombre_barrio: Texto
    parroquia: str = Field("", max_length=80)
    canton: Texto
    provincia: Texto
    latitud: Latitud
    longitud: Longitud
    radio_metros: float = Field(400, gt=0, le=20_000)
    densidad_poblacional_inec: Monto = 0
    numero_familias: Entero = 0


class BarrioEditar(Edicion):
    agencia_id: int | None = None
    codigo_inec: str | None = Field(None, min_length=1, max_length=20)
    nombre_barrio: Texto | None = None
    parroquia: str | None = Field(None, max_length=80)
    canton: Texto | None = None
    provincia: Texto | None = None
    latitud: Latitud | None = None
    longitud: Longitud | None = None
    radio_metros: float | None = Field(None, gt=0, le=20_000)
    densidad_poblacional_inec: Monto | None = None
    numero_familias: Entero | None = None


class BarrioSalida(Salida):
    agencia_id: int
    codigo_inec: str
    nombre_barrio: str
    parroquia: str
    canton: str
    provincia: str
    latitud: float
    longitud: float
    radio_metros: float
    densidad_poblacional_inec: float
    numero_familias: int


# --- Potenciales socios ---------------------------------------------------
class PotencialSocioCrear(Entrada):
    barrio_id: int | None = Field(None, description="Si se omite, se homologa al barrio más cercano")
    identificacion: str = Field(pattern=r"^([0-9]{10}|[0-9]{13})$", description="Cédula (10) o RUC (13)")
    nombre_completo: str = Field(min_length=3, max_length=150)
    nombre_negocio: str = Field("", max_length=150)
    telefono: str = Field("", max_length=20)
    actividad_economica: ActividadEconomica
    latitud: Latitud
    longitud: Longitud
    direccion_referencia: str = Field("", max_length=250)
    ingresos_mensuales: Monto = 0
    gastos_mensuales: Monto = 0
    activos_totales: Monto = 0
    pasivos_totales: Monto = 0
    monto_credito_solicitado: Monto = 0
    estado_prospecto: EstadoProspecto = EstadoProspecto.NUEVO
    origen_registro: OrigenRegistro = OrigenRegistro.WEB


class PotencialSocioCaptura(PotencialSocioCrear, CapturaCampo):
    pass


class PotencialSocioEditar(Edicion):
    barrio_id: int | None = None
    identificacion: str | None = Field(None, pattern=r"^([0-9]{10}|[0-9]{13})$")
    nombre_completo: str | None = Field(None, min_length=3, max_length=150)
    nombre_negocio: str | None = Field(None, max_length=150)
    telefono: str | None = Field(None, max_length=20)
    actividad_economica: ActividadEconomica | None = None
    latitud: Latitud | None = None
    longitud: Longitud | None = None
    direccion_referencia: str | None = Field(None, max_length=250)
    ingresos_mensuales: Monto | None = None
    gastos_mensuales: Monto | None = None
    activos_totales: Monto | None = None
    pasivos_totales: Monto | None = None
    monto_credito_solicitado: Monto | None = None
    estado_prospecto: EstadoProspecto | None = None


class PotencialSocioSalida(Salida):
    barrio_id: int
    identificacion: str
    nombre_completo: str
    nombre_negocio: str
    telefono: str
    actividad_economica: ActividadEconomica
    latitud: float
    longitud: float
    direccion_referencia: str
    ingresos_mensuales: float
    gastos_mensuales: float
    activos_totales: float
    pasivos_totales: float
    capacidad_pago_mensual: float
    monto_credito_solicitado: float
    estado_prospecto: EstadoProspecto
    registrado_por: str
    origen_registro: OrigenRegistro
    fecha_registro: datetime


# --- Rutas ----------------------------------------------------------------
class ParadaEntrada(Entrada):
    barrio_id: int
    tipo_gestion: TipoGestion | None = Field(None, description="Si se omite, se sugiere según la Matriz 2x2")


class RutaCrear(Entrada):
    agencia_id: int
    oficial_credito: Texto
    fecha_inicio: date | None = Field(None, description="Cualquier día de la semana a planificar; por defecto, hoy")
    observaciones: str = Field("", max_length=1000)
    paradas: list[ParadaEntrada] = Field(min_length=1, max_length=30)


class RutaEditar(Edicion):
    oficial_credito: Texto | None = None
    estado: EstadoRuta | None = None
    observaciones: str | None = Field(None, max_length=1000)
    paradas: list[ParadaEntrada] | None = Field(None, min_length=1, max_length=30)


class RutaOptima(Entrada):
    agencia_id: int
    oficial_credito: Texto
    max_paradas: int = Field(5, ge=1, le=15)
    fecha_inicio: date | None = None


# --- Móvil ----------------------------------------------------------------
class UbicacionEntrada(Entrada):
    oficial_id: int
    latitud: Latitud
    longitud: Longitud
    velocidad_kmh: float = Field(0, ge=0, le=250)
    bateria_porcentaje: int | None = Field(None, ge=0, le=100)


class CheckinEntrada(CapturaCampo):
    oficial_id: int
    detalle_visita_id: int
    latitud: Latitud
    longitud: Longitud
    prospectos_captados: int = Field(0, ge=0, le=500)
    observaciones_campo: str = Field("", max_length=1000)


# --- Analítica y administración -------------------------------------------
class SimulacionEntrada(Entrada):
    """Los umbrales omitidos conservan el valor vigente en ParametroAnalitico."""

    umbral_mora_max: float | None = Field(None, gt=0, le=100, description="% de mora que fuerza Oportunidad Baja")
    umbral_densidad_inec: float | None = Field(None, gt=0, le=100_000, description="hab/km²")
    peso_prospectos: float | None = Field(None, ge=0, le=1)
    incremento_meta_pct: float = Field(10, ge=0, le=100)
    zona_id: int | None = None
    agencia_id: int | None = None


class ParametroCrear(Entrada):
    clave_parametro: str = Field(pattern=r"^[a-z][a-z0-9_]{2,59}$")
    descripcion: str = Field("", max_length=300)
    valor_numerico: float = Field(allow_inf_nan=False)


class ParametroEditar(Edicion):
    descripcion: str | None = Field(None, max_length=300)
    valor_numerico: float | None = Field(None, allow_inf_nan=False)


class ParametroSalida(Salida):
    clave_parametro: str
    descripcion: str
    valor_numerico: float


class BitacoraSalida(Salida):
    usuario_responsable: str
    tipo_evento: str
    entidad_afectada: str
    detalle_cambio: str
    direccion_ip: str
    fecha_hora: datetime
