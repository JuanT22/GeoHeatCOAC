import { CircleAlert, CircleCheck, CircleCheckBig, LocateFixed, type LucideIcon, MapPinned, Navigation, OctagonAlert, Plus, Save, Smartphone, TriangleAlert } from 'lucide-react'
import { type Dispatch, type FormEvent, type SetStateAction, useEffect, useState } from 'react'
import { Boton, Campo, Dato, MensajeError } from '../componentes/ui'
import { ACTIVIDADES, ORDEN_ACTIVIDADES, type Tono } from '../lib/dominio'
import { dinero } from '../lib/formato'
import { distanciaMetros, leerGps, textoDistancia } from '../lib/geo'
import { evaluar, PLAZO_REFERENCIA } from '../lib/viabilidad'
import { textoError } from '../services/api'
import type { Actividad, Prospecto } from '../types'
import type { Campo as Datos } from './AppMovil'
import { MapaUbicacion, type Posicion } from './MapaUbicacion'

const TEXTOS = { identificacion: '', nombre_completo: '', nombre_negocio: '', telefono: '', direccion_referencia: '' }
const MONTOS = { ingresos_mensuales: '', gastos_mensuales: '', activos_totales: '', pasivos_totales: '', monto_credito_solicitado: '' }
type ClaveMonto = keyof typeof MONTOS

export interface Borrador {
  posicion: Posicion | null
  origen: string
  /** Barrio elegido a mano; null usa el más cercano al pin. */
  barrioId: number | null
  actividad: Actividad | null
  textos: typeof TEXTOS
  montos: typeof MONTOS
}
export const SIN_BORRADOR: Borrador = { posicion: null, origen: '', barrioId: null, actividad: null, textos: TEXTOS, montos: MONTOS }

const ETIQUETA_MONTO: Record<ClaveMonto, string> = {
  ingresos_mensuales: 'Ingresos mensuales', gastos_mensuales: 'Gastos mensuales', activos_totales: 'Activos totales',
  pasivos_totales: 'Pasivos totales', monto_credito_solicitado: 'Crédito solicitado',
}
const SEMAFORO: Partial<Record<Tono, { clase: string; icono: LucideIcon }>> = {
  verde: { clase: 'bg-emerald-50 text-emerald-900 ring-emerald-300', icono: CircleCheck },
  ambar: { clase: 'bg-amber-50 text-amber-900 ring-amber-300', icono: CircleAlert },
  rojo: { clase: 'bg-red-50 text-red-900 ring-red-300', icono: OctagonAlert },
}
const ENTRADA = 'control h-12 text-base'

export function Prospectar({ campo, borrador: b, setBorrador, verMapa }: {
  campo: Datos
  borrador: Borrador
  setBorrador: Dispatch<SetStateAction<Borrador>>
  verMapa: () => void
}) {
  const { oficial, barrios, factorCapacidad, cola, recargar } = campo
  const [leyendo, setLeyendo] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [registrado, setRegistrado] = useState<{ nombre: string; barrio_id: number; capacidad: number; monto: number; enCola: boolean } | null>(null)

  const ubicar = async () => {
    setLeyendo(true)
    const l = await leerGps(oficial)
    setBorrador((previo) => ({
      ...previo,
      posicion: { latitud: l.latitud, longitud: l.longitud },
      origen: l.respaldo ? `Última posición registrada: ${l.respaldo}. Ajuste el pin si hace falta.` : `GPS con precisión de ${Math.round(l.precision ?? 0)} m.`,
    }))
    setLeyendo(false)
  }
  const sinPosicion = b.posicion === null
  useEffect(() => {
    if (sinPosicion && !registrado) ubicar()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- captura automática al empezar cada ficha
  }, [sinPosicion, registrado])

  const cercanos = b.posicion
    ? barrios.map((barrio) => ({ barrio, metros: distanciaMetros(b.posicion!, barrio) })).sort((x, y) => x.metros - y.metros)
    : []
  const sugerido = cercanos[0]
  const barrio = barrios.find((x) => x.id === b.barrioId) ?? sugerido?.barrio
  const metros = cercanos.find((c) => c.barrio.id === barrio?.id)?.metros
  const lejos = barrio !== undefined && metros !== undefined && metros > Math.max(1500, barrio.radio_metros * 2)

  const montos = Object.fromEntries(Object.entries(b.montos).map(([k, v]) => [k, Number(v) || 0])) as Record<ClaveMonto, number>
  const r = evaluar(
    { ingresos: montos.ingresos_mensuales, gastos: montos.gastos_mensuales, activos: montos.activos_totales, pasivos: montos.pasivos_totales, monto: montos.monto_credito_solicitado },
    factorCapacidad,
  )
  const semaforo = r.dictamen && SEMAFORO[r.dictamen.tono]

  const guardar = async (e: FormEvent) => {
    e.preventDefault()
    if (!b.posicion || !barrio) return setError('Ubique al prospecto en el mapa')
    if (!b.actividad) return setError('Elija la actividad económica')
    setGuardando(true)
    setError(null)
    try {
      const nombre = b.textos.nombre_negocio || b.textos.nombre_completo
      const creado = await cola.registrar<Prospecto>('prospecto', nombre, {
        ...b.textos, ...montos, ...b.posicion, barrio_id: barrio.id, actividad_economica: b.actividad, origen_registro: 'MOVIL_CAMPO',
      })
      navigator.vibrate?.(80)
      setRegistrado({ nombre, barrio_id: creado?.barrio_id ?? barrio.id, capacidad: creado?.capacidad_pago_mensual ?? r.capacidad, monto: montos.monto_credito_solicitado, enCola: !creado })
      setBorrador(SIN_BORRADOR)
      if (creado) recargar()
    } catch (fallo) {
      setError(textoError(fallo))
    } finally {
      setGuardando(false)
    }
  }

  if (registrado) {
    const destino = barrios.find((x) => x.id === registrado.barrio_id)
    return (
      <div role="status" className="flex min-h-full flex-col items-center justify-center gap-5 p-6 text-center">
        {registrado.enCola ? <Smartphone className="size-16 animate-aparecer text-amber-700" /> : <CircleCheckBig className="size-16 animate-aparecer text-emerald-700" />}
        <div>
          <h1 className="text-xl font-extrabold text-noche">{registrado.enCola ? 'Guardado en el teléfono' : 'Prospecto registrado'}</h1>
          <p className="mt-1 break-words text-slate-600">{registrado.nombre}</p>
          {registrado.enCola && <p className="mt-1 text-sm text-amber-800">Se contará en el barrio al sincronizar.</p>}
        </div>
        <div className="grid w-full grid-cols-2 gap-2 text-left">
          <Dato etiqueta="Barrio">{destino?.nombre_barrio ?? '—'}</Dato>
          <Dato etiqueta="Potenciales del barrio">{destino?.total_potenciales_socios ?? '—'}</Dato>
          <Dato etiqueta="Capacidad de pago">{dinero(registrado.capacidad)}/mes</Dato>
          <Dato etiqueta="Crédito solicitado">{dinero(registrado.monto)}</Dato>
        </div>
        <div className="w-full space-y-2">
          <Boton variante="exito" icono={Plus} className="h-12 w-full" onClick={() => setRegistrado(null)}>Registrar otro</Boton>
          {!registrado.enCola && <Boton icono={MapPinned} className="h-12 w-full" onClick={verMapa}>Ver en el mapa</Boton>}
        </div>
      </div>
    )
  }

  const texto = (clave: keyof typeof TEXTOS) => ({
    className: ENTRADA,
    value: b.textos[clave],
    onChange: (e: { target: { value: string } }) => setBorrador({ ...b, textos: { ...b.textos, [clave]: e.target.value } }),
  })
  const monto = (clave: ClaveMonto) => (
    <Campo key={clave} etiqueta={ETIQUETA_MONTO[clave]} className={clave === 'monto_credito_solicitado' ? 'col-span-2' : ''}>
      <span className="relative block">
        <span className="absolute top-3 left-3 text-slate-500">$</span>
        <input
          className={`${ENTRADA} pl-7 font-semibold`} type="number" inputMode="decimal" min={0} step="0.01" placeholder="0"
          value={b.montos[clave]} onChange={(e) => setBorrador({ ...b, montos: { ...b.montos, [clave]: e.target.value } })}
        />
      </span>
    </Campo>
  )

  return (
    <form onSubmit={guardar} className="space-y-4 p-4">
      <h1 className="text-xl font-extrabold text-noche">Nuevo prospecto</h1>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-tarjeta">
        <h2 className="text-sm font-bold text-noche">Ubicación</h2>
        <p className="text-xs text-slate-500">Toque el mapa o arrastre el pin para corregirla.</p>
        <div className="mt-2 h-52 overflow-hidden rounded-xl border border-slate-200">
          <MapaUbicacion posicion={b.posicion} centro={oficial} alMover={(posicion) => setBorrador((previo) => ({ ...previo, posicion, origen: 'Ubicación ajustada a mano.' }))} />
        </div>
        <p className="mt-2 text-xs text-slate-600" aria-live="polite">
          {b.posicion && <b className="tabular-nums">{b.posicion.latitud.toFixed(5)}, {b.posicion.longitud.toFixed(5)}. </b>}
          {leyendo ? 'Leyendo el GPS…' : b.origen}
        </p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Boton icono={LocateFixed} className="min-h-11 px-2" cargando={leyendo} onClick={ubicar}>Usar GPS</Boton>
          <Boton icono={Navigation} className="min-h-11 px-2" disabled={leyendo} onClick={() => setBorrador({ ...b, posicion: { latitud: oficial.latitud, longitud: oficial.longitud }, origen: 'Posición actual en la ruta.' })}>Posición en ruta</Boton>
        </div>
        <Campo etiqueta="Barrio" className="mt-3">
          <select className={ENTRADA} value={b.barrioId ?? ''} onChange={(e) => setBorrador({ ...b, barrioId: Number(e.target.value) || null })}>
            <option value="">{sugerido ? `${sugerido.barrio.nombre_barrio} (el más cercano, ${textoDistancia(sugerido.metros)})` : 'El más cercano'}</option>
            {[...barrios].sort((x, y) => x.nombre_barrio.localeCompare(y.nombre_barrio, 'es')).map((x) => <option key={x.id} value={x.id}>{x.nombre_barrio}</option>)}
          </select>
        </Campo>
        {lejos && (
          <p className="mt-2 flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
            <TriangleAlert className="size-4 shrink-0" /> El pin está a {textoDistancia(metros!)} de {barrio!.nombre_barrio}. Revise la ubicación antes de guardar.
          </p>
        )}
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-tarjeta">
        <h2 className="text-sm font-bold text-noche">Datos del prospecto</h2>
        <Campo etiqueta="Cédula o RUC *"><input {...texto('identificacion')} inputMode="numeric" required maxLength={13} pattern="([0-9]{10}|[0-9]{13})" title="10 dígitos de cédula o 13 de RUC" placeholder="10 o 13 dígitos" /></Campo>
        <Campo etiqueta="Nombre completo *"><input {...texto('nombre_completo')} required minLength={3} maxLength={150} autoComplete="off" /></Campo>
        <Campo etiqueta="Nombre del negocio o finca"><input {...texto('nombre_negocio')} maxLength={150} autoComplete="off" /></Campo>
        <Campo etiqueta="Teléfono"><input {...texto('telefono')} type="tel" maxLength={20} autoComplete="off" /></Campo>
        <Campo etiqueta="Referencia"><input {...texto('direccion_referencia')} maxLength={250} autoComplete="off" placeholder="Ej.: frente al mercado" /></Campo>
        <div>
          <p className="mb-1 text-xs font-semibold text-slate-600">Actividad económica *</p>
          <div role="radiogroup" aria-label="Actividad económica" className="grid grid-cols-2 gap-2">
            {ORDEN_ACTIVIDADES.map((a) => (
              <button
                key={a} type="button" role="radio" aria-checked={a === b.actividad} onClick={() => setBorrador({ ...b, actividad: a })}
                className={`min-h-12 rounded-xl border text-sm font-semibold ${a === b.actividad ? 'border-marino bg-marino text-white' : 'border-slate-300 bg-white text-slate-700'}`}
              >
                {ACTIVIDADES[a].nombre}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-tarjeta">
        <h2 className="text-sm font-bold text-noche">Microbalance</h2>
        <div className="mt-2 grid grid-cols-2 gap-3">{(Object.keys(MONTOS) as ClaveMonto[]).map(monto)}</div>
        <div aria-live="polite" className="mt-4 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Dato etiqueta="Flujo neto mensual"><span className={r.flujo < 0 ? 'text-carmesi' : ''}>{dinero(r.flujo)}</span></Dato>
            <Dato etiqueta="Patrimonio neto"><span className={r.patrimonio < 0 ? 'text-carmesi' : ''}>{dinero(r.patrimonio)}</span></Dato>
          </div>
          <div className="rounded-xl bg-noche px-4 py-3 text-white">
            <p className="text-xs text-slate-300">Capacidad de pago estimada</p>
            <p className="text-2xl font-extrabold">{dinero(r.capacidad)} <span className="text-sm font-medium text-slate-300">al mes</span></p>
            {montos.monto_credito_solicitado > 0 && <p className="text-xs text-slate-300">Cuota de referencia: {dinero(r.cuota)} ({PLAZO_REFERENCIA} meses, sin intereses)</p>}
          </div>
          {r.dictamen && semaforo ? (
            <div className={`flex items-start gap-3 rounded-xl p-3.5 ring-1 ${semaforo.clase}`}>
              <semaforo.icono className="size-7 shrink-0" />
              <p><b className="block">{r.dictamen.nombre}</b><span className="text-xs">{r.dictamen.detalle}</span></p>
            </div>
          ) : <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">Ingrese los ingresos y el crédito solicitado para ver la viabilidad.</p>}
          <p className="text-xs text-slate-500">Guía orientativa: no aprueba ni niega el crédito.</p>
        </div>
      </section>

      {error && <MensajeError texto={error} />}
      <Boton type="submit" variante="exito" icono={Save} className="h-13 w-full text-base" cargando={guardando} disabled={leyendo}>Guardar prospecto</Boton>
    </form>
  )
}
