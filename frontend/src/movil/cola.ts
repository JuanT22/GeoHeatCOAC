/**
 * Cola de capturas sin señal. Vive en localStorage: sobrevive a recargas y al cierre de sesión hasta que se sube.
 * Contiene datos personales sin cifrar: cada registro se borra del teléfono en cuanto el servidor lo confirma.
 */
import { useCallback, useEffect, useState } from 'react'
import { api, ErrorApi, textoError } from '../services/api'

const CLAVE = 'geoheat.cola'
const ESPERA_MS = 10_000

export type TipoCaptura = 'checkin' | 'prospecto'
const DESTINOS: Record<TipoCaptura, string> = { checkin: '/movil/checkin', prospecto: '/potenciales-socios' }

export interface Captura {
  id: string
  usuario_id: number
  tipo: TipoCaptura
  titulo: string
  cuerpo: Record<string, unknown> & { capturado_en: string }
  /** Motivo por el que el servidor lo rechazó; null si solo espera señal. */
  rechazo: string | null
}

function leer(): Captura[] {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE) ?? '[]')
    return Array.isArray(guardado) ? guardado : []
  } catch {
    return []
  }
}

const enviar = <T,>(tipo: TipoCaptura, cuerpo: Captura['cuerpo']) => api.post<T>(DESTINOS[tipo], cuerpo, { senal: AbortSignal.timeout(ESPERA_MS) })
/** Sin red, tiempo agotado o servidor caído: conviene reintentar. Un 4xx es un rechazo. */
const sinServidor = (e: unknown) => e instanceof ErrorApi && (e.estado === 0 || e.estado >= 500)

export function useCola(usuarioId: number, rural: boolean) {
  const [todas, setTodas] = useState(leer)
  const [sincronizando, setSincronizando] = useState(false)

  const modificar = useCallback((cambio: (previas: Captura[]) => Captura[]) => {
    const nuevas = cambio(leer())
    localStorage.setItem(CLAVE, JSON.stringify(nuevas))
    setTodas(nuevas)
  }, [])

  // Otra pestaña del mismo teléfono pudo encolar o subir registros.
  useEffect(() => {
    const actualizar = (e: StorageEvent) => {
      if (e.key === CLAVE || e.key === null) setTodas(leer())
    }
    window.addEventListener('storage', actualizar)
    return () => window.removeEventListener('storage', actualizar)
  }, [])

  const pendientes = todas.filter((c) => c.usuario_id === usuarioId)

  /** Envía la captura o, sin señal, la guarda en el teléfono y devuelve null. */
  const registrar = async <T,>(tipo: TipoCaptura, titulo: string, datos: Record<string, unknown>): Promise<T | null> => {
    const cuerpo = { ...datos, capturado_en: new Date().toISOString() }
    if (!rural) {
      try {
        return await enviar<T>(tipo, cuerpo)
      } catch (e) {
        if (!sinServidor(e)) throw e
      }
    }
    if (tipo === 'prospecto' && pendientes.some((c) => c.tipo === tipo && c.cuerpo.identificacion === datos.identificacion)) {
      throw new Error('Esa identificación ya está en la cola de este teléfono')
    }
    try {
      modificar((previas) => [...previas, { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, usuario_id: usuarioId, tipo, titulo, cuerpo: { ...cuerpo, sin_senal: true }, rechazo: null }])
    } catch {
      throw new Error('El teléfono no tiene espacio para guardar el registro. No cierre esta pantalla hasta recuperar la señal')
    }
    return null
  }

  /** Sube la cola en el orden en que se capturó. Lo rechazado queda señalado y no detiene al resto. */
  const sincronizar = async () => {
    setSincronizando(true)
    let subidos = 0
    let rechazados = 0
    let corte: string | null = null
    for (const captura of leer().filter((c) => c.usuario_id === usuarioId)) {
      try {
        await enviar(captura.tipo, captura.cuerpo)
        modificar((previas) => previas.filter((c) => c.id !== captura.id))
        subidos += 1
      } catch (e) {
        if (sinServidor(e) || (e instanceof ErrorApi && e.estado === 401)) {
          corte = textoError(e)
          break
        }
        modificar((previas) => previas.map((c) => (c.id === captura.id ? { ...c, rechazo: textoError(e) } : c)))
        rechazados += 1
      }
    }
    setSincronizando(false)
    return { subidos, rechazados, corte }
  }

  const descartar = (id: string) => modificar((previas) => previas.filter((c) => c.id !== id))
  return { pendientes, sincronizando, registrar, sincronizar, descartar }
}
export type Cola = ReturnType<typeof useCola>
