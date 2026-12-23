import { LogIn, MapPinned, UsersRound } from 'lucide-react'
import { useState } from 'react'
import { Isotipo } from '../componentes/Marca'
import { Boton, Campo, MensajeError } from '../componentes/ui'
import { useSesion } from '../contexto/Sesion'
import { useAcceso } from '../hooks/useAcceso'
import { ROLES } from '../lib/dominio'

export function Acceso() {
  const { mensaje } = useSesion()
  const { perfiles, errorPerfiles, reintentar, entrando, fallo, acceder } = useAcceso()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const oficiales = perfiles?.filter((p) => p.rol === 'OFICIAL_CREDITO') ?? []
  const administrador = perfiles?.find((p) => p.rol === 'ADMIN_BI')

  return (
    <main className="flex flex-1 flex-col overflow-y-auto bg-noche text-white">
      <div className="px-6 pt-6 pb-7">
        <Isotipo className="size-12" />
        <h1 className="mt-4 text-2xl font-extrabold">GeoHeat Campo</h1>
        <p className="mt-1 text-sm text-slate-300">COAC Padre Julián Lorente</p>
      </div>
      <div className="flex-1 space-y-5 rounded-t-3xl bg-fondo p-6 text-slate-800">
        {oficiales.map((p) => (
          <button
            key={p.username}
            type="button"
            disabled={entrando !== null}
            onClick={() => acceder(p.username, p.password)}
            className="flex w-full items-center gap-3 rounded-2xl bg-emerald-700 p-4 text-left text-white shadow-lg active:bg-emerald-800 disabled:opacity-60"
          >
            <MapPinned className="size-7 shrink-0" />
            <span>
              <span className="block font-bold">Entrar como {p.nombre_completo}</span>
              <span className="text-xs text-emerald-50">{ROLES[p.rol]}{p.agencia && ` · ${p.agencia}`}</span>
            </span>
          </button>
        ))}
        {administrador && (
          <Boton icono={UsersRound} className="min-h-12 w-full" disabled={entrando !== null} onClick={() => acceder(administrador.username, administrador.password)}>
            Elegir otro oficial (Administrador BI)
          </Boton>
        )}
        {errorPerfiles && <MensajeError texto={errorPerfiles} reintentar={reintentar} />}

        <form
          className="space-y-3 border-t border-slate-200 pt-5"
          onSubmit={(e) => {
            e.preventDefault()
            acceder(username, password)
          }}
        >
          <h2 className="text-sm font-bold text-noche">Con su usuario</h2>
          {fallo ? <MensajeError texto={fallo.texto} /> : mensaje && <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{mensaje}</p>}
          <Campo etiqueta="Usuario"><input className="control h-12 text-base" autoComplete="username" autoCapitalize="none" required value={username} onChange={(e) => setUsername(e.target.value)} /></Campo>
          <Campo etiqueta="Contraseña"><input className="control h-12 text-base" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Campo>
          <Boton type="submit" variante="primario" icono={LogIn} className="h-12 w-full" cargando={entrando !== null && entrando === username} disabled={entrando !== null}>Ingresar</Boton>
        </form>
      </div>
    </main>
  )
}
