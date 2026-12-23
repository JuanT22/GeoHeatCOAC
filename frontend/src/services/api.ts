/** Cliente HTTP único: agrega el token, traduce los errores del API y avisa cuando la sesión caduca. */
import { ES_MOVIL } from '../lib/entorno'

// sessionStorage aísla cada pestaña, pero un iframe la comparte con su página: la app de campo usa su propia clave
// para que en /demo-dual convivan la sesión del supervisor y la del oficial.
const CLAVE_TOKEN = ES_MOVIL ? 'geoheat.token.movil' : 'geoheat.token'

export const token = {
  leer: () => sessionStorage.getItem(CLAVE_TOKEN),
  guardar: (valor: string) => sessionStorage.setItem(CLAVE_TOKEN, valor),
  borrar: () => sessionStorage.removeItem(CLAVE_TOKEN),
}

export class ErrorApi extends Error {
  constructor(readonly estado: number, mensaje: string) {
    super(mensaje)
    this.name = 'ErrorApi'
  }
}

let alExpirar: () => void = () => {}
export function alExpirarSesion(accion: () => void) {
  alExpirar = accion
}

export type Parametros = Record<string, string | number | boolean | null | undefined>
interface Opciones {
  parametros?: Parametros
  cuerpo?: unknown
  senal?: AbortSignal
}

function mensajeDe(estado: number, detalle: unknown): string {
  if (typeof detalle === 'string') return detalle
  if (Array.isArray(detalle)) {
    // Validación de FastAPI: [{ loc: ['body', 'campo'], msg }]
    return (detalle as { loc?: (string | number)[]; msg?: string }[])
      .map((e) => [e.loc?.slice(1).join('.'), e.msg].filter(Boolean).join(': '))
      .join(' · ')
  }
  if (estado === 403) return 'Su rol no tiene permiso para esta operación'
  if (estado >= 500) return 'El servidor no responde. Verifique que el backend esté activo en el puerto 8000'
  return `La solicitud falló (${estado})`
}

async function solicitar(metodo: string, ruta: string, { parametros, cuerpo, senal }: Opciones = {}): Promise<Response> {
  const consulta = new URLSearchParams()
  for (const [clave, valor] of Object.entries(parametros ?? {})) {
    if (valor !== null && valor !== undefined && valor !== '') consulta.set(clave, String(valor))
  }
  const cabeceras: Record<string, string> = {}
  const tokenUsado = token.leer()
  if (tokenUsado) cabeceras.Authorization = `Bearer ${tokenUsado}`
  const esFormulario = cuerpo instanceof FormData
  if (cuerpo !== undefined && !esFormulario) cabeceras['Content-Type'] = 'application/json'

  let respuesta: Response
  try {
    respuesta = await fetch(`/api${ruta}${consulta.size ? `?${consulta}` : ''}`, {
      method: metodo,
      headers: cabeceras,
      body: cuerpo === undefined ? undefined : esFormulario ? cuerpo : JSON.stringify(cuerpo),
      signal: senal,
    })
  } catch (error) {
    if (esCancelacion(error)) throw error
    throw new ErrorApi(0, 'No hay conexión con el servidor')
  }
  if (respuesta.ok) return respuesta

  const datos = await respuesta.json().catch(() => null)
  // Un 401 del propio login son credenciales erróneas; y si el token ya cambió, la respuesta es de una sesión anterior.
  if (respuesta.status === 401 && ruta !== '/auth/login' && tokenUsado && tokenUsado === token.leer()) alExpirar()
  throw new ErrorApi(respuesta.status, mensajeDe(respuesta.status, datos?.detail))
}

async function json<T>(metodo: string, ruta: string, opciones?: Opciones): Promise<T> {
  const respuesta = await solicitar(metodo, ruta, opciones)
  return respuesta.status === 204 ? (undefined as T) : respuesta.json()
}

export const api = {
  get: <T>(ruta: string, parametros?: Parametros, senal?: AbortSignal) => json<T>('GET', ruta, { parametros, senal }),
  post: <T>(ruta: string, cuerpo?: unknown, opciones?: Omit<Opciones, 'cuerpo'>) => json<T>('POST', ruta, { ...opciones, cuerpo }),
  put: <T>(ruta: string, cuerpo: unknown) => json<T>('PUT', ruta, { cuerpo }),
  eliminar: (ruta: string) => json<void>('DELETE', ruta),
  texto: async (ruta: string) => (await solicitar('GET', ruta)).text(),
  descargar: async (ruta: string, nombre: string) => guardarArchivo(await (await solicitar('GET', ruta)).blob(), nombre),
}

export function guardarArchivo(contenido: Blob, nombre: string) {
  const url = URL.createObjectURL(contenido)
  const enlace = document.createElement('a')
  enlace.href = url
  enlace.download = nombre
  enlace.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const esCancelacion = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'
export const textoError = (error: unknown) => (error instanceof Error ? error.message : 'Ocurrió un error inesperado')
