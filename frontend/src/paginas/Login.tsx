import { ChartNoAxesCombined, ClipboardCheck, Eye, EyeOff, Info, LoaderCircle, Lock, LogIn, type LucideIcon, MapPinned, MonitorSmartphone, Smartphone, Store } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Isotipo } from '../componentes/Marca'
import { MODULOS } from '../componentes/Marco'
import { Boton, Campo, MensajeError } from '../componentes/ui'
import { useSesion } from '../contexto/Sesion'
import { useAcceso } from '../hooks/useAcceso'
import { ROLES } from '../lib/dominio'
import type { Rol } from '../types'

// Documento de Visión, anexo 3.A. El login es público y /kpis exige sesión: por eso van fijas aquí.
const IMPACTO = [
  { valor: '$43,99 M', texto: 'de cartera colocada' },
  { valor: '18.813', texto: 'créditos activos' },
  { valor: '1.852', texto: 'barrios atendidos' },
]
const ICONO_ROL: Record<Rol, LucideIcon> = {
  ADMIN_BI: ChartNoAxesCombined,
  JEFE_AGENCIA: Store,
  OFICIAL_CREDITO: MapPinned,
  SUPERVISOR_METODOLOGICO: ClipboardCheck,
}

export function Login() {
  const { usuario, mensaje } = useSesion()
  const ubicacion = useLocation()
  const { perfiles, errorPerfiles, reintentar, entrando, fallo, acceder } = useAcceso()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)

  if (usuario) {
    // Vuelve al módulo donde expiró la sesión, salvo que el rol que entra no tenga acceso.
    const solicitada = (ubicacion.state as { desde?: string } | null)?.desde
    if (solicitada === '/demo-dual') return <Navigate to={solicitada} replace />
    const desde = MODULOS.find((m) => m.ruta === solicitada)
    const permitido = desde && (!desde.permisos || desde.permisos.some((p) => usuario.permisos.includes(p)))
    return <Navigate to={permitido ? desde.ruta : '/'} replace />
  }

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    acceder(username, password)
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <section className="relative flex flex-col justify-between gap-8 overflow-hidden bg-linear-to-br from-noche to-marino p-6 text-white sm:p-10 lg:p-14">
        {/* Curvas de nivel: relieve andino sobre el que opera la cooperativa */}
        <svg aria-hidden viewBox="0 0 600 600" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 size-full opacity-25">
          {Array.from({ length: 9 }, (_, i) => (
            <path
              key={i}
              d="M300 130c70-20 150 10 175 80s30 150-40 195-190 40-245-15-60-130-25-185 75-58 135-75z"
              fill="none"
              stroke={i < 3 ? '#F59E0B' : i < 6 ? '#10B981' : '#94A3B8'}
              strokeWidth={1.2 / (0.25 + i * 0.23)}
              transform={`translate(390 290) rotate(${i * 5}) scale(${0.25 + i * 0.23}) translate(-315 -270)`}
            />
          ))}
        </svg>
        <div className="relative flex items-center gap-3">
          <Isotipo className="size-12" />
          <div>
            <p className="font-titulo text-xl font-extrabold">GeoHeat COAC</p>
            <p className="text-sm text-slate-300">Inteligencia geoespacial comercial</p>
          </div>
        </div>
        <div className="relative max-w-xl">
          <h1 className="text-3xl leading-tight font-extrabold text-balance sm:text-4xl">Cooperativa de Ahorro y Crédito Padre Julián Lorente</h1>
          <p className="mt-4 max-w-lg text-slate-300">
            Dónde crecer, dónde reforzar y dónde cuidar la mora: cada barrio de Loja, Zamora Chinchipe y El Oro sobre un mismo mapa.
          </p>
        </div>
        <dl className="relative grid grid-cols-3 gap-3 border-t border-white/15 pt-6">
          {IMPACTO.map(({ valor, texto }) => (
            <div key={texto} className="flex flex-col-reverse">
              <dt className="text-xs text-slate-300 sm:text-sm">{texto}</dt>
              <dd className="font-titulo text-xl font-extrabold sm:text-3xl">{valor}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="flex flex-col p-6 sm:p-10">
        <div className="flex flex-wrap justify-end gap-2">
          <Link to="/demo-dual" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-800">
            <MonitorSmartphone className="size-4 shrink-0" /> Modo Demo en Vivo (Supervisor + Móvil)
          </Link>
          <a href="/movil" target="_blank" rel="noopener" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-marino shadow-xs hover:border-marino">
            <Smartphone className="size-4 shrink-0" /> Abrir App Móvil de Campo (/movil)
          </a>
        </div>
        <div className="m-auto w-full max-w-md py-8">
          <h2 className="text-2xl font-extrabold text-noche">Iniciar sesión</h2>
          <form onSubmit={enviar} className="mt-5 space-y-4">
            {mensaje && !fallo && (
              <p role="status" className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <Info className="size-5 shrink-0" /> {mensaje}
              </p>
            )}
            {fallo?.bloqueada ? (
              <p role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
                <Lock className="size-5 shrink-0" /> {fallo.texto}
              </p>
            ) : (
              fallo && <MensajeError texto={fallo.texto} />
            )}
            <Campo etiqueta="Usuario">
              <input className="control h-11" autoComplete="username" autoCapitalize="none" required value={username} onChange={(e) => setUsername(e.target.value)} />
            </Campo>
            <div className="relative">
              <Campo etiqueta="Contraseña">
                <input className="control h-11 pr-11" type={visible ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </Campo>
              <button type="button" aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'} onClick={() => setVisible(!visible)} className="absolute right-1.5 bottom-1.5 grid size-8 place-items-center text-slate-500 hover:text-noche">
                {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            <Boton type="submit" variante="primario" icono={LogIn} cargando={entrando === username && username !== ''} disabled={entrando !== null} className="h-11 w-full">Ingresar</Boton>
            <p className="text-xs text-slate-500">Por seguridad, la cuenta se bloquea 15 minutos tras 3 intentos fallidos.</p>
          </form>

          {errorPerfiles ? (
            <div className="mt-8"><MensajeError texto={errorPerfiles} reintentar={reintentar} /></div>
          ) : perfiles?.length ? (
            <div className="mt-8 border-t border-slate-200 pt-6">
              <h3 className="text-sm font-bold text-noche">Acceso Rápido Demo (1 Clic)</h3>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                {perfiles.map((p) => {
                  const Icono = ICONO_ROL[p.rol]
                  return (
                    <button
                      key={p.username}
                      type="button"
                      disabled={entrando !== null}
                      onClick={() => acceder(p.username, p.password)}
                      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-xs transition hover:border-marino hover:shadow-tarjeta disabled:opacity-60"
                    >
                      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-marino text-white">
                        {entrando === p.username ? <LoaderCircle className="size-5 animate-spin" /> : <Icono className="size-5" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-noche">{ROLES[p.rol]}</span>
                        <span className="block text-xs text-slate-500">{p.nombre_completo}{p.agencia && ` · ${p.agencia}`}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  )
}
