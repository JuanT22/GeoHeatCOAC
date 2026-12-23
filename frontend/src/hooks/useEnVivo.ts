import { useCallback, useEffect, useRef, useState } from 'react'
import { api, esCancelacion, textoError } from '../services/api'
import type { OficialVivo } from '../types'

/** Sondeo de /movil/en-vivo; con `activo` en falso conserva lo último leído. Se pausa con la pestaña oculta y al volver consulta de inmediato. */
export function useEnVivo(activo: boolean, cadaMs = 3000) {
  const [oficiales, setOficiales] = useState<OficialVivo[]>([])
  const [error, setError] = useState<string | null>(null)
  const [actualizado, setActualizado] = useState<Date | null>(null)
  const cambios = useRef(0)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!activo) return
    const control = new AbortController()
    let temporizador = 0
    let enVuelo = false

    const consultar = async () => {
      clearTimeout(temporizador)
      if (enVuelo || document.hidden) return
      enVuelo = true
      const alIniciar = cambios.current
      try {
        const r = await api.get<{ oficiales: OficialVivo[] }>('/movil/en-vivo', undefined, control.signal)
        // Si hubo una simulación mientras viajaba la respuesta, esta ya es antigua.
        if (alIniciar === cambios.current) setOficiales(r.oficiales)
        setError(null)
        setActualizado(new Date())
      } catch (e) {
        if (esCancelacion(e)) return
        setError(textoError(e))
      }
      enVuelo = false
      if (!control.signal.aborted) temporizador = window.setTimeout(consultar, cadaMs)
    }

    consultar()
    document.addEventListener('visibilitychange', consultar)
    return () => {
      control.abort()
      clearTimeout(temporizador)
      document.removeEventListener('visibilitychange', consultar)
    }
  }, [activo, cadaMs, version])

  /** Aplica el estado que devuelve una acción sin esperar al siguiente sondeo. */
  const reemplazar = useCallback((oficial: OficialVivo) => {
    cambios.current += 1
    setOficiales((previos) => previos.map((o) => (o.id === oficial.id ? oficial : o)))
  }, [])

  /** Consulta ya, sin esperar al siguiente sondeo. */
  const recargar = useCallback(() => setVersion((v) => v + 1), [])

  return { oficiales, error, actualizado, reemplazar, recargar }
}
