import { Check, CircleCheckBig, LocateFixed, MapPinCheck, RotateCcw, StepForward } from 'lucide-react'
import { useState } from 'react'
import { Boton, Insignia, Progreso, Punto, Vacio } from '../componentes/ui'
import { useAviso } from '../contexto/Avisos'
import { useSimulacion } from '../hooks/useSimulacion'
import { CUADRANTES, ESTADOS_VISITA, GESTIONES } from '../lib/dominio'
import { decimal, dinero, hora } from '../lib/formato'
import { leerGps } from '../lib/geo'
import { api, textoError } from '../services/api'
import type { OficialVivo, Parada } from '../types'
import type { Campo } from './AppMovil'
import { CheckIn } from './CheckIn'

export function MiRuta({ campo }: { campo: Campo }) {
  const avisar = useAviso()
  const { oficial, agencia, barrios, cola, rural, reemplazar, recargar } = campo
  const { simulando, simular } = useSimulacion(reemplazar, recargar)
  const [reportando, setReportando] = useState(false)
  const [enCheckIn, setEnCheckIn] = useState<Parada | null>(null)
  const ruta = oficial.hoja_ruta
  const ocupado = simulando !== null || reportando
  const enCola = new Set(cola.pendientes.filter((c) => c.tipo === 'checkin').map((c) => c.cuerpo.detalle_visita_id))
  const porSubir = ruta?.paradas.filter((p) => p.estado_visita !== 'VISITADO' && enCola.has(p.id)).length ?? 0
  // Sin señal el servidor no avanza la ruta: la siguiente es la primera que tampoco está en la cola.
  const siguiente = ruta?.paradas.find((p) => (p.estado_visita === 'PENDIENTE' || p.estado_visita === 'EN_SITIO') && !enCola.has(p.id))

  const reportar = async () => {
    setReportando(true)
    const lectura = await leerGps(agencia ?? oficial)
    try {
      reemplazar(
        await api.post<OficialVivo>('/movil/ubicacion', {
          oficial_id: oficial.id, latitud: lectura.latitud, longitud: lectura.longitud, velocidad_kmh: lectura.velocidad_kmh,
        }),
      )
      avisar('exito', lectura.respaldo ? `Se reportó la posición de la agencia como respaldo: ${lectura.respaldo}` : `Ubicación reportada (precisión de ${Math.round(lectura.precision ?? 0)} m)`)
    } catch (e) {
      avisar('error', textoError(e))
    } finally {
      setReportando(false)
    }
  }

  return (
    <>
      <header className="bg-linear-to-br from-noche to-marino px-5 pt-4 pb-6 text-white">
        <p className="text-sm text-slate-300">{oficial.oficial_nombre} · {oficial.agencia}</p>
        {ruta ? (
          <>
            <h1 className="mt-1 text-xl font-extrabold">Ruta Semanal {agencia?.canton ?? ''}</h1>
            <p className="mt-1 text-xs text-slate-300">{ruta.paradas.map((p) => p.nombre_barrio).join(' → ')}</p>
            <div className="mt-4 mb-1.5 flex justify-between text-sm">
              <span>{ruta.codigo_ruta}</span>
              <b>{ruta.paradas_visitadas} de {ruta.total_paradas} paradas{porSubir > 0 && ` · ${porSubir} por subir`}</b>
            </div>
            <Progreso valor={ruta.avance_pct} etiqueta="Avance de la ruta" />
            <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
              {[
                [`${decimal(ruta.distancia_total_km)} km`, 'línea recta'],
                [dinero(ruta.cartera_objetivo), 'cartera objetivo'],
                [String(ruta.prospectos_captados), 'captados'],
              ].map(([valor, texto]) => (
                <div key={texto} className="flex flex-col-reverse rounded-xl bg-white/10 px-1 py-2">
                  <dt className="text-[0.68rem] text-slate-300">{texto}</dt>
                  <dd className="text-sm font-bold">{valor}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : <h1 className="mt-1 text-xl font-extrabold">Sin hoja de ruta activa</h1>}
      </header>

      <div className="-mt-3 space-y-4 rounded-t-2xl bg-fondo p-4">
        <section aria-label="Controles de demostración" className="grid grid-cols-2 gap-2">
          <Boton variante="exito" icono={StepForward} className="col-span-2 h-13 text-base" cargando={simulando === 'paso'} disabled={ocupado || rural || !ruta} onClick={() => simular(oficial.id)}>Simular Siguiente Paso GPS</Boton>
          <Boton icono={LocateFixed} className="min-h-12 px-2" cargando={reportando} disabled={ocupado || rural} onClick={reportar}>Reportar Mi GPS Actual</Boton>
          <Boton icono={RotateCcw} className="min-h-12 px-2" cargando={simulando === 'reinicio'} disabled={ocupado || rural || !ruta} onClick={() => simular(oficial.id, true)}>Reiniciar Recorrido</Boton>
          {rural && <p className="col-span-2 text-center text-xs text-slate-600">Estos controles necesitan señal. El check-in y los prospectos se guardan en el teléfono.</p>}
        </section>

        {!ruta && <Vacio texto="Cuando el Jefe de Agencia inicie su hoja de ruta, las paradas aparecerán aquí." />}
        {ruta?.estado === 'COMPLETADA' && (
          <p role="status" className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 font-semibold text-emerald-900 ring-1 ring-emerald-200">
            <CircleCheckBig className="size-7 shrink-0" /> Ruta completada: visitó los {ruta.total_paradas} barrios.
          </p>
        )}
        <ol className="space-y-3">
          {ruta?.paradas.map((p) => {
            const barrio = barrios.find((b) => b.id === p.barrio_id)
            const estado = ESTADOS_VISITA[p.estado_visita]
            const esSiguiente = p.id === siguiente?.id
            const visitada = p.estado_visita === 'VISITADO'
            const guardada = !visitada && enCola.has(p.id)
            return (
              <li key={p.id} className={`rounded-2xl border bg-white p-4 shadow-tarjeta ${esSiguiente ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-slate-200'}`}>
                <div className="flex items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full font-bold text-white" style={{ background: estado.color }}>
                    {visitada ? <Check aria-label="Visitada" className="size-5" /> : p.orden_secuencial}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-noche">{p.nombre_barrio}</p>
                    {barrio && <p className="text-xs text-slate-600"><Punto color={CUADRANTES[barrio.cuadrante_matriz_2x2].color}>{CUADRANTES[barrio.cuadrante_matriz_2x2].nombre}</Punto></p>}
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <Insignia tono={guardada ? 'ambar' : visitada ? 'verde' : p.estado_visita === 'EN_SITIO' ? 'ambar' : p.estado_visita === 'REPROGRAMADO' ? 'rojo' : 'gris'}>{guardada ? 'Por subir' : estado.nombre}</Insignia>
                    <span className="text-xs font-semibold text-slate-600">{GESTIONES[p.tipo_gestion]}</span>
                  </div>
                </div>
                {visitada ? (
                  <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-600">
                    {p.hora_checkin && `Check-in ${hora(p.hora_checkin)} · `}{p.prospectos_captados} {p.prospectos_captados === 1 ? 'prospecto' : 'prospectos'}
                    {p.observaciones_campo && <span className="mt-0.5 block break-words">{p.observaciones_campo}</span>}
                  </p>
                ) : guardada ? (
                  <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-600">Check-in guardado en el teléfono. Sincronice para confirmarlo.</p>
                ) : (
                  <Boton variante={esSiguiente ? 'primario' : 'secundario'} icono={MapPinCheck} className="mt-3 h-12 w-full" disabled={ocupado} onClick={() => setEnCheckIn(p)}>Check-in GPS en Sitio</Boton>
                )}
              </li>
            )
          })}
        </ol>
      </div>
      {enCheckIn && <CheckIn campo={campo} parada={enCheckIn} alCerrar={() => setEnCheckIn(null)} />}
    </>
  )
}
