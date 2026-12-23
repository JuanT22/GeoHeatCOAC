import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { alExpirarSesion, api, ErrorApi, token } from '../services/api'
import type { Perfil, Permiso } from '../types'

interface Sesion {
  usuario: Perfil | null
  cargando: boolean
  /** Motivo del último cierre, para mostrarlo en el login. */
  mensaje: string | null
  entrar: (username: string, password: string) => Promise<void>
  salir: () => void
  puede: (permiso: Permiso) => boolean
  /** Jefes y oficiales solo modifican datos de su agencia. */
  operaAgencia: (agenciaId: number) => boolean
}

const Contexto = createContext<Sesion | null>(null)

export function useSesion(): Sesion {
  const sesion = useContext(Contexto)
  if (!sesion) throw new Error('useSesion requiere ProveedorSesion')
  return sesion
}

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Perfil | null>(null)
  const [cargando, setCargando] = useState(() => token.leer() !== null)
  const [mensaje, setMensaje] = useState<string | null>(null)

  const cerrar = useCallback((motivo: string | null) => {
    token.borrar()
    setUsuario(null)
    setMensaje(motivo)
  }, [])

  useEffect(() => {
    alExpirarSesion(() => cerrar('Su sesión expiró. Ingrese nuevamente para continuar.'))
    if (!token.leer()) return
    api
      .get<Perfil>('/auth/me')
      .then(setUsuario)
      .catch((e) => {
        // El 401 ya lo atiende alExpirarSesion.
        if (!(e instanceof ErrorApi && e.estado === 401)) cerrar('No se pudo recuperar la sesión: el servidor no responde.')
      })
      .finally(() => setCargando(false))
  }, [cerrar])

  const entrar = useCallback(async (username: string, password: string) => {
    const r = await api.post<{ access_token: string; usuario: Perfil }>('/auth/login', { username, password })
    token.guardar(r.access_token)
    setMensaje(null)
    setUsuario(r.usuario)
  }, [])

  const valor = useMemo<Sesion>(() => {
    const limitado = usuario?.rol === 'JEFE_AGENCIA' || usuario?.rol === 'OFICIAL_CREDITO'
    return {
      usuario,
      cargando,
      mensaje,
      entrar,
      salir: () => cerrar(null),
      puede: (permiso) => usuario?.permisos.includes(permiso) ?? false,
      operaAgencia: (agenciaId) => usuario !== null && (!limitado || usuario.agencia_id === agenciaId),
    }
  }, [usuario, cargando, mensaje, entrar, cerrar])
  return <Contexto value={valor}>{children}</Contexto>
}
