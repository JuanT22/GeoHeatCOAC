import { CircleCheck, LocateFixed, MapPinCheck, Minus, Navigation, Plus, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { BotonIcono, Boton, Campo, Cargando, MensajeError } from '../componentes/ui'
import { useAviso } from '../contexto/Avisos'
import { useSesion } from '../contexto/Sesion'
import { distanciaMetros, leerGps, type Lectura, textoDistancia } from '../lib/geo'
import { textoError } from '../services/api'
import type { Parada, Ruta } from '../types'
import type { Campo as Datos } from './AppMovil'

/** Prospectos que este usuario ya registró hoy en el barrio: valor inicial del contador. */
function captadosHoy({ prospectos, cola }: Datos, barrioId: number, nombre: string | undefined) {
  const hoy = new Date().toLocaleDateString('en-CA')
  return prospectos.filter((p) => p.barrio_id === barrioId && p.registrado_por === nombre && p.fecha_registro.startsWith(hoy)).length +
    cola.pendientes.filter((c) => c.tipo === 'prospecto' && c.cuerpo.barrio_id === barrioId && new Date(c.cuerpo.capturado_en).toLocaleDateString('en-CA') === hoy).length
}

export function CheckIn({ campo, parada, alCerrar }: { campo: Datos; parada: Parada; alCerrar: () => void }) {
  const avisar = useAviso()
  const { usuario } = useSesion()
  const { oficial, cola, reemplazar, recargar } = campo
  const dialogo = useRef<HTMLDialogElement>(null)
  const [lectura, setLectura] = useState<Lectura | null>(null)
  const [captados, setCaptados] = useState(() => captadosHoy(campo, parada.barrio_id, usuario?.nombre_completo))
  const [observaciones, setObservaciones] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Sin GPS se propone la última posición registrada; nunca se da por hecho que el oficial está en el barrio.
  const leer = async () => {
    setLectura(null)
    setLectura(await leerGps(oficial))
  }
  useEffect(() => {
    dialogo.current?.showModal()
    leer()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una lectura al abrir
  }, [])

  const metros = lectura && distanciaMetros(lectura, parada)
  const dentro = metros !== null && metros <= parada.radio_metros

  const confirmar = async () => {
    if (!lectura) return
    setEnviando(true)
    setError(null)
    try {
      const r = await cola.registrar<{ checkin: { distancia_metros: number; dentro_geocerca: boolean }; ruta: Ruta }>('checkin', parada.nombre_barrio, {
        oficial_id: oficial.id, detalle_visita_id: parada.id, latitud: lectura.latitud, longitud: lectura.longitud,
        prospectos_captados: captados, observaciones_campo: observaciones,
      })
      navigator.vibrate?.(80)
      if (!r) {
        avisar('exito', `Check-in en ${parada.nombre_barrio} guardado en el teléfono`)
        return alCerrar()
      }
      const { checkin, ruta } = r
      const siguiente = ruta.paradas.find((p) => p.estado_visita === 'PENDIENTE' || p.estado_visita === 'EN_SITIO')
      reemplazar({ ...oficial, latitud: lectura.latitud, longitud: lectura.longitud, barrio_actual: checkin.dentro_geocerca ? parada.nombre_barrio : oficial.barrio_actual, hoja_ruta: ruta, siguiente_parada_id: siguiente?.id ?? null })
      recargar()
      avisar('exito', `${parada.nombre_barrio} visitado${checkin.dentro_geocerca ? '' : `, a ${textoDistancia(checkin.distancia_metros)} del barrio`}. Avance: ${ruta.paradas_visitadas} de ${ruta.total_paradas}`)
      alCerrar()
    } catch (e) {
      setError(textoError(e))
      setEnviando(false)
    }
  }

  return (
    <dialog
      ref={dialogo}
      aria-label={`Check-in en ${parada.nombre_barrio}`}
      onCancel={(e) => {
        e.preventDefault()
        alCerrar()
      }}
      className="mx-auto mt-auto mb-0 max-h-[92dvh] w-full max-w-lg animate-subir overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-slate-800 backdrop:bg-noche/60"
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-slate-500">Parada {parada.orden_secuencial} · Check-in GPS</p>
          <h2 className="text-xl font-extrabold text-noche">{parada.nombre_barrio}</h2>
        </div>
        <BotonIcono icono={X} etiqueta="Cerrar" className="size-11" onClick={alCerrar} />
      </header>

      <section className={`mt-4 rounded-2xl border p-3.5 ${!lectura ? 'border-slate-200' : dentro ? 'border-emerald-300 bg-emerald-50' : 'border-amber-300 bg-amber-50'}`}>
        {!lectura || metros === null ? <Cargando texto="Leyendo el GPS…" /> : (
          <>
            <p className="flex items-center gap-2 font-bold text-noche">
              {dentro ? <CircleCheck className="size-5 shrink-0 text-emerald-700" /> : <TriangleAlert className="size-5 shrink-0 text-amber-700" />}
              {dentro ? 'Dentro de la geocerca' : `A ${textoDistancia(metros)} del barrio`}
            </p>
            <p className="mt-1 text-sm tabular-nums">{lectura.latitud.toFixed(5)}, {lectura.longitud.toFixed(5)}</p>
            <p className="text-xs text-slate-600">
              {lectura.respaldo ? `Posición de respaldo: ${lectura.respaldo}.` : `GPS con precisión de ${Math.round(lectura.precision ?? 0)} m.`}
              {!dentro && ' La visita se puede registrar, pero quedará señalada fuera de geocerca.'}
            </p>
          </>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Boton icono={LocateFixed} className="min-h-11" disabled={!lectura} onClick={leer}>Leer GPS</Boton>
          <Boton icono={Navigation} className="min-h-11" onClick={() => setLectura({ latitud: parada.latitud, longitud: parada.longitud, velocidad_kmh: 0, precision: null, respaldo: 'llegada simulada para la demostración' })}>Simular llegada</Boton>
        </div>
      </section>

      <div className="mt-4 space-y-4">
        <div>
          <p className="mb-1 text-xs font-semibold text-slate-600">Prospectos captados</p>
          <div className="flex items-center gap-3">
            <Boton icono={Minus} aria-label="Un prospecto menos" className="size-12" disabled={captados === 0} onClick={() => setCaptados(captados - 1)} />
            <output aria-label="Prospectos captados" className="w-12 text-center text-2xl font-extrabold text-noche">{captados}</output>
            <Boton icono={Plus} aria-label="Un prospecto más" className="size-12" disabled={captados === 500} onClick={() => setCaptados(captados + 1)} />
          </div>
        </div>
        <Campo etiqueta="Observaciones de campo">
          <textarea className="control h-24 resize-none py-2 text-base" maxLength={1000} placeholder="Ej.: tres negocios interesados en microcrédito" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} />
        </Campo>
        {error && <MensajeError texto={error} />}
        <Boton variante="exito" icono={MapPinCheck} className="h-13 w-full text-base" cargando={enviando} disabled={!lectura} onClick={confirmar}>Confirmar visita</Boton>
      </div>
    </dialog>
  )
}
