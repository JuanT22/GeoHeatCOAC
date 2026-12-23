/** Formato de los documentos de la cooperativa: punto de miles y coma decimal ($43.998.961). */
const formateador = (decimales: number) =>
  new Intl.NumberFormat('de-DE', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })
const CERO = formateador(0)
const UNO = formateador(1)
const DOS = formateador(2)

export const entero = (v: number) => CERO.format(v)
export const decimal = (v: number, decimales: 1 | 2 = 1) => (decimales === 1 ? UNO : DOS).format(v)
export const porcentaje = (v: number, decimales: 1 | 2 = 2) => `${decimal(v, decimales)} %`

const conMoneda = (v: number, texto: string) => `${v < 0 ? '−' : ''}$${texto}`
export const dinero = (v: number) => conMoneda(v, CERO.format(Math.abs(v)))
export function dineroCorto(v: number): string {
  const abs = Math.abs(v)
  if (abs >= 1e6) return conMoneda(v, `${DOS.format(abs / 1e6)} M`)
  if (abs >= 1e4) return conMoneda(v, `${CERO.format(abs / 1e3)} mil`)
  return dinero(v)
}

export const conSigno = (v: number, texto: string) => (v > 0 ? `+${texto}` : texto)

const formatoFecha = (opciones: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-EC', { hour12: false, ...opciones })
const FECHA = formatoFecha({ day: '2-digit', month: 'short', year: 'numeric' })
const FECHA_HORA = formatoFecha({ day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
const HORA = formatoFecha({ hour: '2-digit', minute: '2-digit', second: '2-digit' })
const MES = formatoFecha({ month: 'short', year: '2-digit' })

/** El API envía hora de Ecuador sin zona; una fecha sola se ancla al mediodía para que no retroceda un día. */
const aFecha = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
export const fecha = (iso: string) => FECHA.format(aFecha(iso))
export const fechaHora = (iso: string) => FECHA_HORA.format(aFecha(iso))
export const hora = (valor: string | Date) => HORA.format(typeof valor === 'string' ? aFecha(valor) : valor)
export const mes = (iso: string) => MES.format(aFecha(iso))

export const iniciales = (nombre: string) =>
  nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('')

/** Para buscar sin distinguir tildes ni mayúsculas. */
export const normalizar = (texto: string) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Los nombres vienen de usuarios y archivos: Leaflet y ECharts los insertan como HTML. */
export const escapar = (texto: string) =>
  texto.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
