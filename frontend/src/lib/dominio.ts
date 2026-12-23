/** Etiquetas y colores del dominio. Las dos paletas categóricas están validadas para daltonismo. */
import type {
  Actividad, Capa, CodigoDictamen, Cuadrante, EstadoProspecto, EstadoRuta, EstadoVisita, Rol, TipoDataset, TipoGestion,
} from '../types'

export type Tono = 'gris' | 'verde' | 'ambar' | 'rojo' | 'azul'

export const CUADRANTES: Record<Cuadrante, { nombre: string; criterio: string; color: string }> = {
  ALTA_FUERTE: { nombre: 'Visitas Frecuentes', criterio: 'Oportunidad alta · posicionamiento fuerte', color: '#047857' },
  ALTA_DEBIL: { nombre: 'Reforzar Posición', criterio: 'Oportunidad alta · posicionamiento débil', color: '#D97706' },
  BAJA_FUERTE: { nombre: 'Visitas Moderadas', criterio: 'Oportunidad baja · posicionamiento fuerte', color: '#3B82F6' },
  BAJA_DEBIL: { nombre: 'Visitas Mínimas', criterio: 'Oportunidad baja · posicionamiento débil', color: '#86198F' },
}
export const ORDEN_CUADRANTES = Object.keys(CUADRANTES) as Cuadrante[]

export const ACTIVIDADES: Record<Actividad, { nombre: string; color: string }> = {
  MICROEMPRESA: { nombre: 'Microempresa', color: '#0891B2' },
  COMERCIO: { nombre: 'Comercio', color: '#C2410C' },
  AGROPECUARIO: { nombre: 'Agropecuario', color: '#A3A30D' },
  SERVICIOS: { nombre: 'Servicios', color: '#4338CA' },
}
export const ORDEN_ACTIVIDADES = Object.keys(ACTIVIDADES) as Actividad[]

export const CAPAS: Record<Capa, string> = {
  CARTERA: 'Cartera Colocada',
  CREDITOS: 'Créditos por Barrio',
  MOROSIDAD: 'Índice de Morosidad',
  POTENCIALES: 'Potenciales Socios',
  DENSIDAD_INEC: 'Densidad Poblacional INEC',
}

export const ROLES: Record<Rol, string> = {
  ADMIN_BI: 'Administrador BI',
  JEFE_AGENCIA: 'Jefe de Agencia',
  OFICIAL_CREDITO: 'Oficial de Crédito',
  SUPERVISOR_METODOLOGICO: 'Supervisor Metodológico',
}

export const GESTIONES: Record<TipoGestion, string> = {
  PROSPECCION: 'Prospección', COBRANZA: 'Cobranza', NOVACION: 'Novación', BRIGADA: 'Brigada',
}

export const ESTADOS_PROSPECTO: Record<EstadoProspecto, { nombre: string; tono: Tono }> = {
  NUEVO: { nombre: 'Nuevo', tono: 'azul' },
  EN_EVALUACION: { nombre: 'En evaluación', tono: 'ambar' },
  APROBADO: { nombre: 'Aprobado', tono: 'verde' },
  DESCARTADO: { nombre: 'Descartado', tono: 'gris' },
}

export const ESTADOS_RUTA: Record<EstadoRuta, { nombre: string; tono: Tono }> = {
  PLANIFICADA: { nombre: 'Planificada', tono: 'azul' },
  EN_CURSO: { nombre: 'En curso', tono: 'ambar' },
  COMPLETADA: { nombre: 'Completada', tono: 'verde' },
}

export const ESTADOS_VISITA: Record<EstadoVisita, { nombre: string; color: string }> = {
  PENDIENTE: { nombre: 'Pendiente', color: '#64748B' },
  EN_SITIO: { nombre: 'En sitio', color: '#B45309' },
  VISITADO: { nombre: 'Visitado', color: '#047857' },
  REPROGRAMADO: { nombre: 'Reprogramado', color: '#DC2626' },
}

export const DICTAMENES: Record<CodigoDictamen, { nombre: string; tono: Tono }> = {
  SATISFACTORIO: { nombre: 'Óptimo', tono: 'verde' },
  EN_OBSERVACION: { nombre: 'En seguimiento', tono: 'ambar' },
  REVISAR_EFECTIVIDAD: { nombre: 'En seguimiento', tono: 'ambar' },
  CRITICO: { nombre: 'Requiere intervención', tono: 'rojo' },
  EN_EJECUCION: { nombre: 'En ejecución', tono: 'azul' },
}

export const DATASETS: Record<TipoDataset, { nombre: string; descripcion: string }> = {
  CARTERA_MOROSIDAD: { nombre: 'Cartera y morosidad', descripcion: 'Montos, créditos y cartera vencida por barrio' },
  DENSIDAD_INEC: { nombre: 'Densidad INEC', descripcion: 'Densidad poblacional y familias por barrio' },
  POTENCIALES_SOCIOS: { nombre: 'Potenciales socios', descripcion: 'Prospectos georreferenciados y microbalance' },
}

const EVENTOS: Record<string, string> = {
  CREACION: 'Creación', MODIFICACION: 'Modificación', ELIMINACION: 'Eliminación', INICIO_SESION: 'Inicio de sesión',
  LOGIN_FALLIDO: 'Acceso fallido', RUTA_OPTIMA: 'Ruta óptima', REINICIO_SIMULACION: 'Reinicio de simulación',
  CARGA_ARCHIVO: 'Carga de archivo', CHECKIN_GPS: 'Check-in GPS', CHECKIN_SIMULADO: 'Check-in simulado',
  CUENTA_BLOQUEADA: 'Cuenta bloqueada', CUENTA_DESBLOQUEADA: 'Desbloqueo',
}
export const nombreEvento = (codigo: string) => EVENTOS[codigo] ?? codigo.charAt(0) + codigo.slice(1).toLowerCase().replaceAll('_', ' ')
