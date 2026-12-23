import { CloudOff, CloudUpload, MapPinCheck, Store } from 'lucide-react'
import { useState } from 'react'
import { Boton, MensajeError, Modal, Vacio } from '../componentes/ui'
import { useAviso } from '../contexto/Avisos'
import { fechaHora } from '../lib/formato'
import type { Cola } from './cola'

const registros = (n: number) => `${n} ${n === 1 ? 'registro' : 'registros'}`

/** Interruptor de Modo Rural y, si hay capturas sin subir, la franja amarilla para sincronizarlas. */
export function BarraRural({ rural, cambiar, cola, alSincronizar }: { rural: boolean; cambiar: (activo: boolean) => void; cola: Cola; alSincronizar: () => void }) {
  const avisar = useAviso()
  const [abierta, setAbierta] = useState(false)
  const [porDescartar, setPorDescartar] = useState<string | null>(null)
  const { pendientes, sincronizando, sincronizar, descartar } = cola
  const rechazados = pendientes.filter((c) => c.rechazo).length

  const subir = async () => {
    const { subidos, rechazados: fallidos, corte } = await sincronizar()
    if (subidos) alSincronizar()
    if (corte) avisar('error', `${subidos ? `Se subieron ${registros(subidos)}. ` : ''}${corte}: el resto sigue guardado en el teléfono`)
    else if (fallidos) {
      avisar('error', `${subidos ? `Se subieron ${registros(subidos)}. ` : ''}El servidor rechazó ${registros(fallidos)}: revise el motivo`)
      setAbierta(true)
    } else avisar('exito', `${registros(subidos)} ${subidos === 1 ? 'sincronizado' : 'sincronizados'}`)
  }

  return (
    <div className="shrink-0 bg-noche text-white">
      <button type="button" role="switch" aria-checked={rural} onClick={() => cambiar(!rural)} className="flex min-h-10 w-full items-center gap-2 px-5 text-xs font-semibold">
        <CloudOff className={`size-4 ${rural ? 'text-amber-400' : 'text-slate-400'}`} />
        <span className="flex-1 text-left">Modo Rural (Sin Señal)</span>
        <span aria-hidden className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${rural ? 'bg-amber-400' : 'bg-slate-600'}`}>
          <span className={`size-4 rounded-full bg-white transition-transform ${rural ? 'translate-x-4' : ''}`} />
        </span>
      </button>
      {pendientes.length > 0 && (
        <div className="flex items-center gap-2 bg-amber-300 py-1.5 pr-3 pl-5 text-noche">
          <button type="button" onClick={() => setAbierta(true)} className="flex min-h-10 flex-1 items-center gap-2 text-left text-xs font-semibold">
            <span className="grid h-6 min-w-6 place-items-center rounded-full bg-noche px-1.5 text-amber-300">{pendientes.length}</span>
            <span>{rechazados ? 'por revisar' : 'por subir'} <span className="underline">Ver</span></span>
          </button>
          <Boton variante="primario" icono={CloudUpload} className="min-h-10" cargando={sincronizando} disabled={rural} onClick={subir}>Sincronizar Ahora</Boton>
        </div>
      )}
      {rural && pendientes.length > 0 && <p className="bg-amber-100 px-5 py-1 text-xs text-amber-950">Desactive el Modo Rural para sincronizar.</p>}

      {abierta && (
        <Modal titulo="Guardado en este teléfono" alCerrar={() => setAbierta(false)}>
          {!pendientes.length && <Vacio texto="No quedan registros por subir" />}
          <ul className="space-y-3">
            {pendientes.map((c) => (
              <li key={c.id} className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
                <p className="flex items-start gap-2">
                  {c.tipo === 'checkin' ? <MapPinCheck className="size-5 shrink-0 text-marino" /> : <Store className="size-5 shrink-0 text-marino" />}
                  <span className="min-w-0"><b className="block break-words text-noche">{c.titulo}</b><span className="text-xs text-slate-500">{c.tipo === 'checkin' ? 'Check-in' : 'Prospecto'} · {fechaHora(c.cuerpo.capturado_en)}</span></span>
                </p>
                {c.rechazo && (
                  <>
                    <MensajeError texto={c.rechazo} />
                    {porDescartar === c.id
                      ? <Boton variante="peligro" className="min-h-11 w-full" onClick={() => descartar(c.id)}>Borrar definitivamente</Boton>
                      : <Boton className="min-h-11 w-full" onClick={() => setPorDescartar(c.id)}>Descartar</Boton>}
                  </>
                )}
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </div>
  )
}
