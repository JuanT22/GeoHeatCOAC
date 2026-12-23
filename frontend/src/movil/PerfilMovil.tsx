import { LayoutDashboard, LogOut, MonitorSmartphone, Wifi, WifiOff } from 'lucide-react'
import { Boton, Campo, Dato } from '../componentes/ui'
import { useSesion } from '../contexto/Sesion'
import { ROLES } from '../lib/dominio'
import { hora, iniciales } from '../lib/formato'
import type { Campo as Datos } from './AppMovil'

const ENLACE = 'flex min-h-13 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 font-semibold text-marino shadow-tarjeta'

export function PerfilMovil({ campo, error, actualizado, elegir }: { campo: Datos; error: string | null; actualizado: Date | null; elegir: (id: number) => void }) {
  const { usuario, salir } = useSesion()
  const { oficial, oficiales, agencia, prospectos, cola, rural } = campo
  const estado = rural ? 'Modo Rural activado' : error ? 'Sin conexión con la API' : 'Conectado con la API'
  const conectado = !rural && !error
  return (
    <div className="space-y-4 p-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-tarjeta">
        <span className="mx-auto grid size-16 place-items-center rounded-full bg-marino text-xl font-bold text-white">{iniciales(usuario!.nombre_completo)}</span>
        <h1 className="mt-3 text-xl font-extrabold text-noche">{usuario!.nombre_completo}</h1>
        <p className="text-sm text-slate-600">{ROLES[usuario!.rol]}</p>
      </section>

      {!usuario!.oficial_id && (
        <Campo etiqueta="Operar el recorrido de">
          <select className="control h-12 text-base" value={oficial.id} onChange={(e) => elegir(Number(e.target.value))}>
            {oficiales.map((o) => <option key={o.id} value={o.id}>{o.oficial_nombre} · {o.agencia}</option>)}
          </select>
        </Campo>
      )}

      <section className="grid grid-cols-2 gap-2">
        <Dato etiqueta="Agencia asignada">{oficial.agencia}</Dato>
        <Dato etiqueta="Cantón">{agencia?.canton ?? '—'}</Dato>
        <Dato etiqueta="Ubicación actual">{oficial.barrio_actual || 'En tránsito'}</Dato>
        <Dato etiqueta="Prospectos registrados por usted">{prospectos.filter((p) => p.registrado_por === usuario!.nombre_completo).length}</Dato>
      </section>

      <p role="status" className={`flex items-center gap-3 rounded-2xl p-4 text-sm ring-1 ${conectado ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : rural ? 'bg-amber-50 text-amber-900 ring-amber-200' : 'bg-red-50 text-red-900 ring-red-200'}`}>
        {conectado ? <Wifi className="size-6 shrink-0" /> : <WifiOff className="size-6 shrink-0" />}
        <span><b className="block">{estado}</b>{error ?? (actualizado && `Última sincronización: ${hora(actualizado)}`)}</span>
      </p>

      {cola.pendientes.length > 0 && <p className="rounded-2xl bg-amber-50 p-4 text-xs text-amber-900 ring-1 ring-amber-200">Tiene {cola.pendientes.length} por subir. Si cierra la sesión seguirán en este teléfono, pero solo usted podrá sincronizarlos.</p>}

      <a href="/demo-dual" target="_top" className={ENLACE}><MonitorSmartphone className="size-5" /> Modo Demo en Vivo (vista dual)</a>
      <a href="/" target="_top" className={ENLACE}><LayoutDashboard className="size-5" /> Dashboard Web</a>
      <Boton icono={LogOut} className="h-12 w-full text-carmesi" onClick={salir}>Cerrar sesión</Boton>
    </div>
  )
}
