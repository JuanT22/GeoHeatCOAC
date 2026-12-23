import { useCallback, useEffect, useState } from 'react'
import { api, esCancelacion, type Parametros, textoError } from '../services/api'

/**
 * GET con cancelación: una respuesta vieja nunca pisa a una nueva. Conserva los datos previos mientras recarga.
 * Con `ruta` nula no consulta. Con `cadaMs` repite la consulta mientras la pestaña esté visible.
 */
export function useConsulta<T>(ruta: string | null, parametros?: Parametros, cadaMs?: number) {
  const [datos, setDatos] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(ruta !== null)
  const [version, setVersion] = useState(0)
  const clave = JSON.stringify(parametros ?? {})

  useEffect(() => {
    if (ruta === null) return
    const control = new AbortController()
    let temporizador = 0
    const programar = () => {
      if (cadaMs) temporizador = window.setTimeout(() => (document.hidden ? programar() : setVersion((v) => v + 1)), cadaMs)
    }
    setCargando(true)
    api
      .get<T>(ruta, JSON.parse(clave), control.signal)
      .then((respuesta) => {
        setDatos(respuesta)
        setError(null)
        setCargando(false)
        programar()
      })
      .catch((e) => {
        if (esCancelacion(e)) return
        setError(textoError(e))
        setCargando(false)
        programar()
      })
    return () => {
      control.abort()
      clearTimeout(temporizador)
    }
  }, [ruta, clave, version, cadaMs])

  const recargar = useCallback(() => setVersion((v) => v + 1), [])
  return { datos, error, cargando, recargar }
}
