import { BatteryFull, BatteryLow, BatteryMedium, Check, Download, Gauge, MapPin, Play, Radio, RotateCcw, Route as IconoRuta, Sparkles, StepForward, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { MapaRutas } from '../componentes/mapa/MapaRutas'
import { Boton, BotonIcono, Campo, Cargando, Confirmar, Insignia, MensajeError, Progreso, Tabla, Tarjeta, Vacio } from '../componentes/ui'
import { useAviso } from '../contexto/Avisos'
import { unicos, useFiltros } from '../contexto/Filtros'
import { useSesion } from '../contexto/Sesion'
import { useEnVivo } from '../hooks/useEnVivo'
import { useSimulacion } from '../hooks/useSimulacion'
import { ESTADOS_RUTA, ESTADOS_VISITA, GESTIONES } from '../lib/dominio'
import { decimal, dinero, fecha, fechaHora, hora, iniciales } from '../lib/formato'
import { api, textoError } from '../services/api'
import type { OficialVivo, Ruta } from '../types'

const ACTIVIDAD: Record<string, string> = { EN_RUTA: 'En ruta', EN_VISITA: 'En visita', DISPONIBLE: 'Disponible' }

function useExportar() {
  const avisar = useAviso()
  return async (ruta: Ruta) => {
    try {
      await api.descargar(`/rutas/${ruta.id}/exportar`, `${ruta.codigo_ruta}.xlsx`)
      avisar('exito', `${ruta.codigo_ruta}.xlsx descargado`)
    } catch (e) {
      avisar('error', textoError(e))
    }
  }
}

function Secuencia({ ruta, siguiente }: { ruta: Ruta; siguiente?: number | null }) {
  return (
    <ol className="space-y-1">
      {ruta.paradas.map((p) => {
        const { nombre, color } = ESTADOS_VISITA[p.estado_visita]
        return (
          <li key={p.id} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${p.id === siguiente ? 'bg-amber-50 ring-1 ring-amber-200' : ''}`}>
            <span className="grid size-5 shrink-0 place-items-center rounded-full text-[0.65rem] font-bold text-white" style={{ background: color }}>
              {p.estado_visita === 'VISITADO' ? <Check className="size-3" /> : p.orden_secuencial}
            </span>
            <span className="min-w-0 flex-1 font-semibold text-noche">{p.nombre_barrio} <span className="font-normal text-slate-500">· {GESTIONES[p.tipo_gestion]}</span></span>
            <span className="text-slate-600">{p.hora_checkin ? hora(p.hora_checkin) : p.id === siguiente ? 'Siguiente' : nombre}</span>
          </li>
        )
      })}
    </ol>
  )
}

function TarjetaOficial({ oficial: o, elegido, alElegir }: { oficial: OficialVivo; elegido: boolean; alElegir: () => void }) {
  const Bateria = o.bateria_porcentaje > 70 ? BatteryFull : o.bateria_porcentaje > 25 ? BatteryMedium : BatteryLow
  const ultimo = o.hoja_ruta?.paradas.filter((p) => p.hora_checkin).sort((a, b) => b.hora_checkin!.localeCompare(a.hora_checkin!))[0]
  return (
    <div className={`rounded-xl border transition ${elegido ? 'border-emerald-600 bg-emerald-50/40 ring-1 ring-emerald-600' : 'border-slate-200 hover:border-slate-400'}`}>
      <button type="button" aria-pressed={elegido} onClick={alElegir} className="w-full p-3 text-left">
        <span className="flex items-center gap-3">
          <span className={`grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${elegido ? 'bg-emerald-700' : 'bg-noche'}`}>{iniciales(o.oficial_nombre)}</span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-noche">{o.oficial_nombre}</span>
            <span className="block text-xs text-slate-500">{o.agencia} · {o.barrio_actual || 'En tránsito'}</span>
          </span>
          <Insignia tono={o.estado_actividad === 'EN_VISITA' ? 'verde' : o.estado_actividad === 'EN_RUTA' ? 'ambar' : 'gris'}>{ACTIVIDAD[o.estado_actividad] ?? o.estado_actividad}</Insignia>
        </span>
        <span className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1"><Bateria className={`size-4 ${o.bateria_porcentaje <= 25 ? 'text-carmesi' : 'text-emerald-700'}`} /> {o.bateria_porcentaje} %</span>
          <span className="inline-flex items-center gap-1"><Gauge className="size-4" /> {Math.round(o.velocidad_kmh)} km/h</span>
          <span className="inline-flex items-center gap-1"><MapPin className="size-4" /> {ultimo ? `${ultimo.nombre_barrio}, ${hora(ultimo.hora_checkin!)}` : 'Sin check-in'}</span>
        </span>
        {o.hoja_ruta && (
          <span className="mt-2.5 block">
            <span className="mb-1 flex justify-between text-xs text-slate-600"><span>{o.hoja_ruta.codigo_ruta}</span><b>{o.hoja_ruta.paradas_visitadas} de {o.hoja_ruta.total_paradas} paradas</b></span>
            <Progreso valor={o.hoja_ruta.avance_pct} etiqueta={`Avance de ${o.oficial_nombre}`} />
          </span>
        )}
      </button>
      {elegido && o.hoja_ruta && <div className="border-t border-emerald-200 p-2"><Secuencia ruta={o.hoja_ruta} siguiente={o.siguiente_parada_id} /></div>}
    </div>
  )
}

function Generador({ alGenerar }: { alGenerar: (ruta: Ruta) => void }) {
  const avisar = useAviso()
  const exportar = useExportar()
  const { usuario, puede, operaAgencia } = useSesion()
  const { filtros, agencias, rutas, recargarCatalogos } = useFiltros()
  const [eleccion, setEleccion] = useState<number | null>(null)
  const [oficialEscrito, setOficialEscrito] = useState<string | null>(null)
  const [paradas, setParadas] = useState(5)
  const [inicio, setInicio] = useState('')
  const [generando, setGenerando] = useState(false)
  const [generada, setGenerada] = useState<Ruta | null>(null)

  const permitidas = agencias.filter((a) => operaAgencia(a.id))
  const agenciaId = [eleccion, filtros.agencia_id, usuario?.agencia_id].find((id) => permitidas.some((a) => a.id === id)) ?? permitidas[0]?.id
  const oficiales = unicos(rutas.filter((r) => r.agencia_id === agenciaId).map((r) => r.oficial_credito))
  const oficial = oficialEscrito ?? oficiales[0] ?? ''

  if (!puede('rutas:planificar')) {
    return <Tarjeta titulo="Generador de ruta óptima"><Vacio texto="Las hojas de ruta las planifican el Administrador BI y los Jefes de Agencia. Usted puede consultarlas y exportarlas." /></Tarjeta>
  }

  const generar = async () => {
    setGenerando(true)
    try {
      const ruta = await api.post<Ruta>('/rutas/generar-optima', {
        agencia_id: agenciaId, oficial_credito: oficial, max_paradas: paradas, ...(inicio && { fecha_inicio: inicio }),
      })
      setGenerada(ruta)
      alGenerar(ruta)
      recargarCatalogos()
      avisar('exito', `${ruta.codigo_ruta} generada con ${ruta.total_paradas} paradas`)
    } catch (e) {
      avisar('error', textoError(e))
    } finally {
      setGenerando(false)
    }
  }

  return (
    <Tarjeta titulo="Generador de ruta óptima" subtitulo="Prioriza barrios con la Matriz 2x2 y los ordena por cercanía desde la agencia.">
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta="Agencia">
          <select className="control" value={agenciaId ?? ''} onChange={(e) => { setEleccion(Number(e.target.value)); setOficialEscrito(null) }}>
            {permitidas.map((a) => <option key={a.id} value={a.id}>{a.nombre_agencia}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Oficial de crédito">
          <input className="control" list="oficiales-generador" maxLength={80} placeholder="Nombre del oficial" value={oficial} onChange={(e) => setOficialEscrito(e.target.value)} />
          <datalist id="oficiales-generador">{oficiales.map((o) => <option key={o} value={o} />)}</datalist>
        </Campo>
        <Campo etiqueta={`Máximo de paradas: ${paradas}`}>
          <input className="deslizador my-3.5" type="range" min={1} max={15} value={paradas} onChange={(e) => setParadas(Number(e.target.value))} />
        </Campo>
        <Campo etiqueta="Semana del (vacío: actual)">
          <input className="control" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
        </Campo>
      </div>
      <Boton variante="primario" icono={Sparkles} cargando={generando} disabled={!agenciaId || oficial.trim().length < 2} onClick={generar} className="mt-4 w-full">Calcular ruta óptima</Boton>
      {generada && (
        <div className="mt-4 animate-aparecer rounded-xl border border-slate-200 p-3">
          <div className="mb-2 flex flex-wrap justify-between gap-2 text-sm">
            <b className="text-noche">{generada.codigo_ruta}</b>
            <span className="text-slate-600">{decimal(generada.distancia_total_km)} km en línea recta · objetivo {dinero(generada.cartera_objetivo)}</span>
          </div>
          <Secuencia ruta={generada} />
          <Boton variante="exito" icono={Download} className="mt-3 w-full" onClick={() => exportar(generada)}>Exportar Hoja de Ruta (.xlsx)</Boton>
        </div>
      )}
    </Tarjeta>
  )
}

export default function RutasVivo() {
  const avisar = useAviso()
  const exportar = useExportar()
  const { usuario, puede, operaAgencia } = useSesion()
  const { filtros, agencias, opciones, rutas, recargarCatalogos } = useFiltros()
  const { oficiales, error, actualizado, reemplazar } = useEnVivo(true)
  const [eleccion, setEleccion] = useState<number | null>(null)
  const [rutaVista, setRutaVista] = useState<Ruta | null>(null)
  const { simulando, simular } = useSimulacion(reemplazar, recargarCatalogos)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [porEliminar, setPorEliminar] = useState<Ruta | null>(null)

  const agenciasVisibles = useMemo(
    () => new Set(opciones.agencias.filter((a) => filtros.agencia_id === null || a.id === filtros.agencia_id).map((a) => a.id)),
    [opciones.agencias, filtros.agencia_id],
  )
  const visibles = useMemo(() => oficiales.filter((o) => agenciasVisibles.has(o.agencia_id)), [oficiales, agenciasVisibles])
  const elegido = visibles.find((o) => o.id === eleccion) ?? visibles.find((o) => o.id === usuario?.oficial_id) ?? visibles[0]
  // Una ruta ya asignada a un oficial en vivo se muestra con su estado más reciente.
  const ruta = rutaVista ? (oficiales.find((o) => o.hoja_ruta?.id === rutaVista.id)?.hoja_ruta ?? rutaVista) : (elegido?.hoja_ruta ?? null)
  const planificado = ruta && elegido?.hoja_ruta?.id === ruta.id ? elegido.trazado_planificado : null

  const ejecutar = async (clave: string, accion: () => Promise<string>) => {
    setOcupado(clave)
    try {
      avisar('exito', await accion())
      recargarCatalogos()
    } catch (e) {
      avisar('error', textoError(e))
    } finally {
      setOcupado(null)
      setPorEliminar(null)
    }
  }
  const activar = (r: Ruta) =>
    ejecutar(`activar-${r.id}`, async () => {
      setRutaVista(await api.put<Ruta>(`/rutas/${r.id}`, { estado: 'EN_CURSO' }))
      return `${r.codigo_ruta} está en curso para ${r.oficial_credito}`
    })
  const eliminar = (r: Ruta) =>
    ejecutar('eliminar', async () => {
      await api.eliminar(`/rutas/${r.id}`)
      if (rutaVista?.id === r.id) setRutaVista(null)
      return `${r.codigo_ruta} eliminada`
    })

  if (!actualizado && !error) return <Cargando texto="Conectando con los oficiales en campo…" />

  return (
    <>
      {error && <MensajeError texto={`Seguimiento sin actualizar: ${error}. Se reintenta cada 3 segundos.`} />}
      <div className="grid gap-4 xl:grid-cols-12">
        <Tarjeta
          className="xl:col-span-4"
          titulo="Oficiales activos en campo"
          subtitulo={actualizado && `Última lectura: ${hora(actualizado)}`}
          acciones={error ? <Insignia tono="rojo" icono={Radio}>Sin señal</Insignia> : <Insignia tono="verde" icono={Radio}>En vivo · cada 3 s</Insignia>}
        >
          <div className="space-y-2.5 overflow-y-auto xl:max-h-[35rem]">
            {visibles.length ? visibles.map((o) => (
              <TarjetaOficial key={o.id} oficial={o} elegido={o.id === elegido?.id} alElegir={() => { setEleccion(o.id); setRutaVista(null) }} />
            )) : <Vacio texto="No hay oficiales con GPS activo en las agencias filtradas" />}
          </div>
        </Tarjeta>

        <Tarjeta
          className="xl:col-span-8"
          titulo={ruta ? `${ruta.codigo_ruta} · ${ruta.oficial_credito}` : 'Mapa de seguimiento'}
          subtitulo={ruta?.paradas.map((p) => p.nombre_barrio).join(' → ')}
          acciones={ruta && <Boton icono={Download} onClick={() => exportar(ruta)}>Exportar .xlsx</Boton>}
        >
          <div className="h-[30rem] overflow-hidden rounded-xl border border-slate-200">
            <MapaRutas oficiales={visibles} elegido={elegido?.id ?? null} alElegir={(id) => { setEleccion(id); setRutaVista(null) }} ruta={ruta} planificado={planificado} agencia={agencias.find((a) => a.id === ruta?.agencia_id)} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Boton variante="exito" icono={StepForward} cargando={simulando === 'paso'} disabled={!elegido || simulando !== null} onClick={() => { setRutaVista(null); simular(elegido!.id) }}>Simular Siguiente Paso GPS</Boton>
            <Boton icono={RotateCcw} cargando={simulando === 'reinicio'} disabled={!elegido || simulando !== null} onClick={() => { setRutaVista(null); simular(elegido!.id, true) }}>Reiniciar Recorrido Demo</Boton>
            {elegido && <p className="text-xs text-slate-500">Simulación de {elegido.oficial_nombre}: cuatro pasos por parada.</p>}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5"><span className="h-1 w-5 rounded bg-emerald-700" /> Recorrido GPS</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-5 border-t-4 border-dotted border-marino/70" /> {planificado?.length || !ruta ? 'Trazado planificado' : 'Orden de visita (línea recta)'}</span>
          </div>
        </Tarjeta>
      </div>

      <div className="grid gap-4 xl:grid-cols-12">
        <div className="xl:col-span-4"><Generador alGenerar={setRutaVista} /></div>
        <Tarjeta className="xl:col-span-8" titulo="Hojas de ruta" subtitulo="Semanas planificadas, en curso y completadas.">
          <Tabla
            maxAlto="32rem"
            filas={rutas.filter((r) => agenciasVisibles.has(r.agencia_id))}
            clave={(r) => r.id}
            vacio="No hay hojas de ruta en las agencias filtradas"
            columnas={[
              { titulo: 'Código', celda: (r) => <><b className="whitespace-nowrap text-noche">{r.codigo_ruta}</b><span className="block text-xs text-slate-500">{fecha(r.fecha_inicio)}</span></> },
              { titulo: 'Oficial', celda: (r) => <>{r.oficial_credito}<span className="block text-xs text-slate-500">{r.agencia}</span></> },
              { titulo: 'Estado', celda: (r) => <Insignia tono={ESTADOS_RUTA[r.estado].tono}>{ESTADOS_RUTA[r.estado].nombre}</Insignia> },
              { titulo: 'Paradas', numerica: true, celda: (r) => `${r.paradas_visitadas} / ${r.total_paradas}` },
              { titulo: 'Km', numerica: true, celda: (r) => decimal(r.distancia_total_km) },
              {
                titulo: 'Acciones',
                celda: (r) => {
                  const editable = r.estado === 'PLANIFICADA' && puede('rutas:planificar') && operaAgencia(r.agencia_id)
                  return (
                    <span className="flex gap-0.5">
                      <BotonIcono icono={IconoRuta} etiqueta={`Ver ${r.codigo_ruta} en el mapa`} onClick={() => { setRutaVista(r); window.scrollTo({ top: 0, behavior: 'smooth' }) }} />
                      <BotonIcono icono={Download} etiqueta={`Exportar ${r.codigo_ruta}`} onClick={() => exportar(r)} />
                      {editable && <BotonIcono icono={Play} etiqueta={`Iniciar ${r.codigo_ruta}`} disabled={ocupado !== null} onClick={() => activar(r)} />}
                      {editable && <BotonIcono icono={Trash2} etiqueta={`Eliminar ${r.codigo_ruta}`} onClick={() => setPorEliminar(r)} />}
                    </span>
                  )
                },
              },
            ]}
          />
        </Tarjeta>
      </div>
      {porEliminar && (
        <Confirmar
          titulo="Eliminar hoja de ruta"
          texto={`Se eliminará ${porEliminar.codigo_ruta} de ${porEliminar.oficial_credito}, planificada desde el ${fechaHora(porEliminar.fecha_inicio).split(',')[0]}. La acción queda en la bitácora.`}
          accion="Eliminar"
          cargando={ocupado === 'eliminar'}
          alConfirmar={() => eliminar(porEliminar)}
          alCerrar={() => setPorEliminar(null)}
        />
      )}
    </>
  )
}
