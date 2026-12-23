import { ArrowLeft, MonitorSmartphone } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { Isotipo } from '../componentes/Marca'
import { MarcoTelefono } from '../componentes/MarcoTelefono'
import { EMBEBIDA } from '../lib/entorno'
import { AppMovil } from '../movil/AppMovil'

// Un celular (también en horizontal) o una tableta usan la pantalla completa; el marco es solo para escritorio.
const ESCRITORIO = matchMedia('(min-width: 640px) and (min-height: 480px) and (pointer: fine)')
const suscribir = (alCambiar: () => void) => {
  ESCRITORIO.addEventListener('change', alCambiar)
  return () => ESCRITORIO.removeEventListener('change', alCambiar)
}

export default function Movil() {
  const enMarco = useSyncExternalStore(suscribir, () => ESCRITORIO.matches) && !EMBEBIDA
  if (!enMarco) return <AppMovil />
  return (
    <main className="flex h-dvh flex-col bg-linear-to-br from-slate-100 to-slate-300">
      <header className="flex items-center gap-3 px-5 py-3">
        <Isotipo />
        <h1 className="flex-1 text-sm font-bold text-noche">App Móvil de Campo</h1>
        <a href="/" className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-marino hover:border-marino">
          <ArrowLeft className="size-4" /> Dashboard Web
        </a>
        <a href="/demo-dual" className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-700 px-3.5 text-sm font-semibold text-white hover:bg-emerald-800">
          <MonitorSmartphone className="size-4" /> Vista dual
        </a>
      </header>
      <div className="flex min-h-0 flex-1 justify-center px-4 pb-4"><MarcoTelefono /></div>
    </main>
  )
}
