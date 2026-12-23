import { useEffect, useState } from 'react'
import { useSesion } from '../contexto/Sesion'
import { api, ErrorApi, textoError } from '../services/api'
import type { PerfilDemo } from '../types'

/** Inicio de sesión y cuentas de 1 clic, comunes a la web, la app de campo y /demo-dual. */
export function useAcceso() {
  const { entrar } = useSesion()
  const [perfiles, setPerfiles] = useState<PerfilDemo[] | null>(null)
  const [errorPerfiles, setErrorPerfiles] = useState<string | null>(null)
  const [entrando, setEntrando] = useState<string | null>(null)
  const [fallo, setFallo] = useState<{ texto: string; bloqueada: boolean } | null>(null)
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    let vigente = true
    api
      .get<PerfilDemo[]>('/auth/perfiles-demo')
      .then((r) => {
        if (!vigente) return
        setPerfiles(r)
        setErrorPerfiles(null)
      })
      .catch((e) => {
        if (!vigente) return
        // 404: el modo de demostración está desactivado; queda solo el acceso con contraseña.
        if (e instanceof ErrorApi && e.estado === 404) setPerfiles([])
        else setErrorPerfiles(textoError(e))
      })
    return () => {
      vigente = false
    }
  }, [intento])

  const acceder = async (cuenta: string, clave: string) => {
    setEntrando(cuenta)
    setFallo(null)
    try {
      await entrar(cuenta, clave)
    } catch (e) {
      setFallo({ texto: textoError(e), bloqueada: e instanceof ErrorApi && e.estado === 423 })
    } finally {
      setEntrando(null)
    }
  }
  return { perfiles, errorPerfiles, reintentar: () => setIntento((i) => i + 1), entrando, fallo, acceder }
}
