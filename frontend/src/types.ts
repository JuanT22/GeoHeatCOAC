/** Contratos del API. */
export type Rol = 'ADMIN_BI' | 'JEFE_AGENCIA' | 'OFICIAL_CREDITO' | 'SUPERVISOR_METODOLOGICO'
export type Cuadrante = 'ALTA_FUERTE' | 'ALTA_DEBIL' | 'BAJA_FUERTE' | 'BAJA_DEBIL'
export type Capa = 'CARTERA' | 'CREDITOS' | 'MOROSIDAD' | 'POTENCIALES' | 'DENSIDAD_INEC'
export type Actividad = 'MICROEMPRESA' | 'COMERCIO' | 'AGROPECUARIO' | 'SERVICIOS'
export type EstadoProspecto = 'NUEVO' | 'EN_EVALUACION' | 'APROBADO' | 'DESCARTADO'
export type EstadoRuta = 'PLANIFICADA' | 'EN_CURSO' | 'COMPLETADA'
export type EstadoVisita = 'PENDIENTE' | 'EN_SITIO' | 'VISITADO' | 'REPROGRAMADO'
export type TipoGestion = 'PROSPECCION' | 'COBRANZA' | 'NOVACION' | 'BRIGADA'
export type TipoDataset = 'CARTERA_MOROSIDAD' | 'DENSIDAD_INEC' | 'POTENCIALES_SOCIOS'
export type Permiso =
  | 'prospectos:registrar' | 'prospectos:editar' | 'prospectos:eliminar' | 'rutas:planificar' | 'campo:operar'
  | 'supervision:ver' | 'territorio:administrar' | 'ingesta:procesar' | 'parametros:administrar'
  | 'usuarios:administrar' | 'bitacora:ver'

export interface Perfil {
  id: number
  username: string
  nombre_completo: string
  cargo: string
  rol: Rol
  agencia_id: number | null
  agencia: string | null
  oficial_id: number | null
  permisos: Permiso[]
}

export interface Usuario {
  id: number
  username: string
  nombre_completo: string
  cargo: string
  rol: Rol
  agencia_id: number | null
  activo: boolean
  /** Solo si el bloqueo sigue vigente. */
  bloqueado_hasta: string | null
  ultimo_acceso: string | null
}

export interface PerfilDemo {
  username: string
  password: string
  nombre_completo: string
  cargo: string
  rol: Rol
  agencia: string | null
}

export interface Zona { id: number; codigo_zona: string; nombre_zona: string; descripcion: string }

export interface Agencia {
  id: number
  zona_id: number
  nombre_agencia: string
  canton: string
  provincia: string
  direccion: string
  latitud: number
  longitud: number
  meta_cartera_mensual: number
}

export interface Barrio {
  id: number
  agencia_id: number
  codigo_inec: string
  nombre_barrio: string
  parroquia: string
  canton: string
  provincia: string
  latitud: number
  longitud: number
  radio_metros: number
  densidad_poblacional_inec: number
  numero_familias: number
}

export interface BarrioMapa extends Barrio {
  agencia: string
  periodo_corte: string
  monto_cartera_colocada: number
  numero_creditos_activos: number
  monto_cartera_vencida: number
  indice_morosidad_porcentaje: number
  total_socios_activos: number
  total_potenciales_socios: number
  cuadrante_matriz_2x2: Cuadrante
  estrategia_sugerida: string
  score_oportunidad: number
  score_posicionamiento: number
  valor_capa: number
  peso: number
}

export interface Prospecto {
  id: number
  barrio_id: number
  identificacion: string
  nombre_completo: string
  nombre_negocio: string
  telefono: string
  actividad_economica: Actividad
  latitud: number
  longitud: number
  direccion_referencia: string
  ingresos_mensuales: number
  gastos_mensuales: number
  activos_totales: number
  pasivos_totales: number
  capacidad_pago_mensual: number
  monto_credito_solicitado: number
  estado_prospecto: EstadoProspecto
  registrado_por: string
  origen_registro: string
  fecha_registro: string
}

export interface RespuestaMapa {
  capa: Capa
  valor_maximo: number
  total_barrios: number
  aviso: string | null
  barrios: BarrioMapa[]
  agencias: Agencia[]
  potenciales_socios: Prospecto[]
}

export interface Referencia {
  alcance: string
  barrios: number
  cartera: number
  creditos: number
  creditos_por_barrio: number
  cartera_por_barrio: number
}

export interface Agregado {
  total_barrios: number
  cartera_total: number
  creditos_activos: number
  cartera_vencida: number
  indice_morosidad: number
  creditos_por_barrio: number
  cartera_por_barrio: number
  socios_activos: number
  potenciales_socios: number
}

export interface RankingAgencia extends Agregado {
  posicion: number
  agencia_id: number
  agencia: string
  zona_id: number
  canton: string
  meta_cartera_mensual: number
  en_filtro: boolean
  referencia: Referencia | null
}

export interface RespuestaKpis {
  aviso: string | null
  kpis: Agregado & {
    barrios_en_alerta_mora: number
    prospectos_registrados: number
    rutas_en_curso: number
    oficiales_en_campo: number
    meta_cartera_mensual: number
  }
  referencia_institucional: Referencia | null
  matriz_2x2: { cuadrante: Cuadrante; estrategia: string; total_barrios: number; cartera: number }[]
  ranking_agencias: RankingAgencia[]
  serie_temporal: {
    periodo: string
    cartera_colocada: number
    cartera_vencida: number
    creditos_activos: number
    indice_morosidad: number
  }[]
}

export interface Parada {
  id: number
  orden_secuencial: number
  barrio_id: number
  nombre_barrio: string
  latitud: number
  longitud: number
  radio_metros: number
  tipo_gestion: TipoGestion
  estado_visita: EstadoVisita
  hora_checkin: string | null
  lat_checkin: number | null
  lng_checkin: number | null
  prospectos_captados: number
  observaciones_campo: string
}

export interface Ruta {
  id: number
  codigo_ruta: string
  agencia_id: number
  agencia: string
  oficial_credito: string
  semana_numero: number
  fecha_inicio: string
  fecha_fin: string
  estado: EstadoRuta
  distancia_total_km: number
  cartera_objetivo: number
  observaciones: string
  total_paradas: number
  paradas_visitadas: number
  avance_pct: number
  prospectos_captados: number
  paradas: Parada[]
}

export interface OficialVivo {
  id: number
  oficial_nombre: string
  cargo: string
  agencia_id: number
  agencia: string
  latitud: number
  longitud: number
  velocidad_kmh: number
  bateria_porcentaje: number
  estado_actividad: string
  barrio_actual: string
  ultima_actualizacion: string
  historial: { latitud: number; longitud: number; timestamp: string }[]
  hoja_ruta: Ruta | null
  siguiente_parada_id: number | null
  trazado_planificado: [number, number][]
}

export interface PasoSimulado {
  evento: 'EN_TRANSITO' | 'CHECKIN' | 'RUTA_COMPLETADA' | 'SIN_PARADAS_PENDIENTES' | 'REINICIADO'
  barrio: string
  oficial: OficialVivo
}

export interface BarrioSimulado {
  barrio_id: number
  nombre_barrio: string
  agencia: string
  latitud: number
  longitud: number
  cuadrante_actual: Cuadrante
  cuadrante_simulado: Cuadrante
  score_oportunidad: number
  score_posicionamiento: number
  estrategia_simulada: string
  impacto_cartera: number
}

export interface RespuestaSimulacion {
  parametros_vigentes: Record<string, number>
  parametros_simulados: Record<string, number>
  resumen: {
    barrios_evaluados: number
    barrios_que_cambian: number
    brigadas_recomendadas: number
    cartera_actual: number
    impacto_cartera: number
    impacto_con_parametros_vigentes: number
    cartera_proyectada: number
    crecimiento_pct: number
    extrapolacion_institucional: number
  }
  conteo_actual: Record<Cuadrante, number>
  conteo_simulado: Record<Cuadrante, number>
  cambios: BarrioSimulado[]
  brigadas: BarrioSimulado[]
  barrios: BarrioSimulado[]
}

export interface Parametro { id: number; clave_parametro: string; descripcion: string; valor_numerico: number }

export interface Carga {
  id: number
  nombre_archivo: string
  tipo_dataset: TipoDataset
  total_filas: number
  filas_validas: number
  filas_con_error: number
  estado_procesamiento: string
  usuario_responsable: string
  fecha_carga: string
  errores: { fila: number; motivo: string }[]
}

export interface EventoBitacora {
  id: number
  usuario_responsable: string
  tipo_evento: string
  entidad_afectada: string
  detalle_cambio: string
  direccion_ip: string
  fecha_hora: string
}

export type CodigoDictamen = 'SATISFACTORIO' | 'EN_OBSERVACION' | 'REVISAR_EFECTIVIDAD' | 'CRITICO' | 'EN_EJECUCION'

export interface ResumenSupervision {
  rutas_asignadas: number
  rutas_completadas: number
  paradas_programadas: number
  paradas_visitadas: number
  paradas_pendientes: number
  cumplimiento_pct: number
  cumplimiento_rutas_cerradas_pct: number | null
  checkins_fuera_geocerca: number
  prospectos_captados: number
  cartera_objetivo: number
  cartera_objetivo_medible: number
  cartera_colocada: number | null
  avance_cartera_pct: number | null
  cartera_vigente: number
  indice_morosidad: number
  variacion_mora_pp: number | null
  dictamen: { codigo: CodigoDictamen; detalle: string } | null
}

export interface ReporteSupervision {
  resumen: ResumenSupervision
  por_oficial: (ResumenSupervision & { oficial_credito: string; agencias: string[] })[]
  por_agencia: (ResumenSupervision & { agencia_id: number; agencia: string })[]
  incumplimientos: {
    codigo_ruta: string
    oficial_credito: string
    semana_numero: number
    barrio_id: number
    nombre_barrio: string
    tipo_gestion: TipoGestion
    estado_visita: EstadoVisita
  }[]
  criterios_dictamen: { cumplimiento_alto_pct: number; cumplimiento_minimo_pct: number; tolerancia_mora_pp: number }
}
