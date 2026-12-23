import type { EChartsOption } from 'echarts'
import { ClipboardCheck, ClipboardList, CircleAlert, CircleCheck, Clock3, Download, Lock, type LucideIcon, OctagonAlert, Search, Target, TrendingUp, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EJE_CATEGORIA, EJE_VALOR, filaTooltip, LEYENDA, SERIE, TarjetaGrafica, TINTA, TITULO_PANEL } from '../componentes/Grafica'
import { TarjetaKpi } from '../componentes/TarjetaKpi'
import { Boton, Cargando, type Columna, Insignia, MensajeError, Pestanas, Selector, Tabla, Tarjeta } from '../componentes/ui'
import { unicos, useFiltros } from '../contexto/Filtros'
import { useSesion } from '../contexto/Sesion'
import { useConsulta } from '../hooks/useConsulta'
import { DICTAMENES, ESTADOS_VISITA, GESTIONES, nombreEvento, type Tono } from '../lib/dominio'
import { conSigno, decimal, dinero, dineroCorto, entero, escapar, fechaHora, normalizar, porcentaje } from '../lib/formato'
import { guardarArchivo } from '../services/api'
import type { EventoBitacora, ReporteSupervision, ResumenSupervision } from '../types'

type Fila = ResumenSupervision & { nombre: string; detalle?: string }
const ICONO_TONO: Record<Tono, LucideIcon> = { verde: CircleCheck, ambar: CircleAlert, rojo: OctagonAlert, azul: Clock3, gris: Clock3 }
const SIN_CORTE = 'Sin corte posterior'
const puntos = (v: number | null) => (v === null ? SIN_CORTE : `${conSigno(v, decimal(v, 2))} pp`)

const colorMora = (v: number | null) => (v !== null && v > 0 ? SERIE.mora : '#059669')

function Dictamen({ dictamen }: { dictamen: ResumenSupervision['dictamen'] }) {
  if (!dictamen) return <>—</>
  const { nombre, tono } = DICTAMENES[dictamen.codigo]
  return (
    <>
      <Insignia tono={tono} icono={ICONO_TONO[tono]}>{nombre}</Insignia>
      <span className="mt-1 block max-w-72 text-xs text-slate-500">{dictamen.detalle}</span>
    </>
  )
}

function opcionCumplimiento(filas: Fila[]): EChartsOption {
  return {
    grid: { left: 130, right: 56, top: 8, bottom: 24 },
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const f = filas[(p as unknown as { dataIndex: number }).dataIndex]
        return `<b>${escapar(f.nombre)}</b>` + filaTooltip(SERIE.principal, 'Cumplimiento', porcentaje(f.cumplimiento_pct, 1)) +
          filaTooltip('transparent', 'Paradas visitadas', `${f.paradas_visitadas} de ${f.paradas_programadas}`)
      },
    },
    xAxis: { ...EJE_VALOR, type: 'value', min: 0, max: 100, axisLabel: { ...EJE_VALOR.axisLabel, formatter: '{value} %' } },
    yAxis: { ...EJE_CATEGORIA, type: 'category', inverse: true, data: filas.map((f) => f.nombre), axisLabel: { color: TINTA.fuerte, fontSize: 11, width: 120, overflow: 'break' } },
    series: [{
      type: 'bar', barMaxWidth: 20, itemStyle: { color: SERIE.principal, borderRadius: [0, 4, 4, 0] }, data: filas.map((f) => f.cumplimiento_pct),
      label: { show: true, position: 'right', color: TINTA.fuerte, fontSize: 11, formatter: (p) => porcentaje(Number(p.value), 1) },
    }],
  }
}

/** Cartera y mora en paneles contiguos con las mismas filas. Los valores sin corte posterior no se dibujan como cero. */
function opcionImpacto(filas: Fila[]): EChartsOption {
  const nombres = filas.map((f) => f.nombre)
  const eje = { ...EJE_CATEGORIA, type: 'category' as const, inverse: true, data: nombres }
  return {
    title: [{ ...TITULO_PANEL, text: 'Cartera', left: 130, top: 0 }, { ...TITULO_PANEL, text: 'Mora (pp): izquierda, mejora', left: '70%', top: 0 }],
    legend: { ...LEYENDA, bottom: 0, left: 'center', data: ['Cartera colocada', 'Objetivo medible'] },
    grid: [{ left: 130, right: '38%', top: 26, bottom: 50 }, { left: '70%', right: 24, top: 26, bottom: 50 }],
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (p) => {
        const f = filas[(p as unknown as { dataIndex: number }[])[0].dataIndex]
        return `<b>${escapar(f.nombre)}</b>` +
          filaTooltip(SERIE.principal, 'Cartera colocada', f.cartera_colocada === null ? SIN_CORTE : dinero(f.cartera_colocada)) +
          filaTooltip(SERIE.referencia, 'Objetivo medible', dinero(f.cartera_objetivo_medible)) +
          filaTooltip(colorMora(f.variacion_mora_pp), 'Variación de mora', puntos(f.variacion_mora_pp))
      },
    },
    xAxis: [
      { ...EJE_VALOR, type: 'value', gridIndex: 0, splitNumber: 3, axisLabel: { ...EJE_VALOR.axisLabel, formatter: (v: number) => dineroCorto(v) } },
      { ...EJE_VALOR, type: 'value', gridIndex: 1, splitNumber: 2, axisLabel: { ...EJE_VALOR.axisLabel, formatter: (v: number) => decimal(v) } },
    ],
    yAxis: [
      { ...eje, gridIndex: 0, axisLabel: { color: TINTA.fuerte, fontSize: 11, width: 120, overflow: 'break' } },
      { ...eje, gridIndex: 1, axisLabel: { show: false }, axisLine: { onZero: true, lineStyle: { color: '#94A3B8' } } },
    ],
    series: [
      { type: 'bar', name: 'Cartera colocada', barMaxWidth: 14, barGap: '15%', itemStyle: { color: SERIE.principal, borderRadius: [0, 4, 4, 0] }, data: filas.map((f) => f.cartera_colocada) },
      { type: 'bar', name: 'Objetivo medible', barMaxWidth: 14, itemStyle: { color: SERIE.referencia, borderRadius: [0, 4, 4, 0] }, data: filas.map((f) => f.cartera_objetivo_medible) },
      { type: 'bar', name: 'Variación de mora', xAxisIndex: 1, yAxisIndex: 1, barMaxWidth: 14, data: filas.map((f) => ({ value: f.variacion_mora_pp, itemStyle: { color: colorMora(f.variacion_mora_pp), borderRadius: 4 } })) },
    ],
  }
}

function Cumplimiento() {
  const { filtros, rutas } = useFiltros()
  const [vista, setVista] = useState<'oficial' | 'agencia'>('oficial')
  const [oficial, setOficial] = useState<string | null>(null)
  const [semana, setSemana] = useState<string | null>(null)
  const [anio, semanaNumero] = semana?.split('-').map(Number) ?? [null, null]
  const { datos, error, cargando, recargar } = useConsulta<ReporteSupervision>('/supervision/reporte', {
    agencia_id: filtros.agencia_id, oficial_credito: oficial, semana_numero: semanaNumero, anio,
  })

  const filas = useMemo<Fila[]>(() => {
    if (!datos) return []
    return vista === 'oficial'
      ? datos.por_oficial.map((f) => ({ ...f, nombre: f.oficial_credito, detalle: f.agencias.join(', ') }))
      : datos.por_agencia.map((f) => ({ ...f, nombre: f.agencia }))
  }, [datos, vista])
  const cumplimiento = useMemo(() => opcionCumplimiento(filas), [filas])
  const impacto = useMemo(() => opcionImpacto(filas), [filas])

  // El año ISO es el del jueves de la semana; la ruta empieza en lunes.
  const semanas = unicos(rutas.map((r) => {
    const jueves = new Date(`${r.fecha_inicio}T12:00:00`)
    jueves.setDate(jueves.getDate() + 3)
    return `${jueves.getFullYear()}-${String(r.semana_numero).padStart(2, '0')}`
  })).reverse()

  const columnas: Columna<Fila>[] = [
    { titulo: vista === 'oficial' ? 'Oficial' : 'Agencia', celda: (f) => <><b className="text-noche">{f.nombre}</b><span className="block text-xs text-slate-500">{f.detalle}</span></> },
    { titulo: 'Rutas', numerica: true, celda: (f) => `${f.rutas_completadas} / ${f.rutas_asignadas}` },
    { titulo: 'Paradas', numerica: true, celda: (f) => `${f.paradas_visitadas} / ${f.paradas_programadas}` },
    { titulo: 'Cumplimiento', numerica: true, celda: (f) => porcentaje(f.cumplimiento_pct, 1) },
    { titulo: 'Cartera colocada', numerica: true, celda: (f) => (f.cartera_colocada === null ? SIN_CORTE : dinero(f.cartera_colocada)) },
    { titulo: 'Var. mora', numerica: true, celda: (f) => puntos(f.variacion_mora_pp) },
    { titulo: 'Dictamen', celda: (f) => <Dictamen dictamen={f.dictamen} /> },
  ]
  const alto = Math.max(240, filas.length * 54 + 90)

  if (error && !datos) return <MensajeError texto={error} reintentar={recargar} />
  if (!datos) return <Cargando texto="Preparando el reporte…" />
  const r = datos.resumen

  return (
    <div className={`flex flex-col gap-4 transition-opacity ${cargando ? 'opacity-70' : ''}`}>
      {error && <MensajeError texto={error} reintentar={recargar} />}
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-tarjeta">
        <div className="w-52"><Selector etiqueta="Oficial de crédito" valor={oficial} alCambiar={setOficial} opciones={unicos(rutas.filter((x) => filtros.agencia_id === null || x.agencia_id === filtros.agencia_id).map((x) => x.oficial_credito)).map((o) => ({ valor: o, texto: o }))} /></div>
        <div className="w-44"><Selector etiqueta="Semana" vacio="Todas" valor={semana} alCambiar={setSemana} opciones={semanas.map((s) => ({ valor: s, texto: `Semana ${Number(s.slice(5))} de ${s.slice(0, 4)}` }))} /></div>
        <div className="ml-auto"><Pestanas activa={vista} alCambiar={setVista} opciones={[{ id: 'oficial', texto: 'Por oficial' }, { id: 'agencia', texto: 'Por agencia' }]} /></div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <TarjetaKpi icono={ClipboardCheck} color="#047857" etiqueta="Cumplimiento de paradas" valor={r.cumplimiento_pct} formato={(v) => porcentaje(v, 1)} detalle={`${r.paradas_visitadas} de ${r.paradas_programadas} · ${r.rutas_completadas} de ${r.rutas_asignadas} rutas completas`} />
        <TarjetaKpi icono={TrendingUp} color="#1B365D" etiqueta="Cartera colocada observada" valor={r.cartera_colocada ?? 0} formato={(v) => (r.cartera_colocada === null ? '—' : dinero(v))} detalle={r.cartera_colocada === null ? SIN_CORTE : `Objetivo medible: ${dinero(r.cartera_objetivo_medible)}`} />
        <TarjetaKpi icono={Target} color="#DC2626" etiqueta="Mora en barrios visitados" valor={r.indice_morosidad} formato={porcentaje} detalle={`Variación: ${puntos(r.variacion_mora_pp)}`} />
        <TarjetaKpi icono={UserPlus} color="#B45309" etiqueta="Prospectos captados" valor={r.prospectos_captados} formato={entero} detalle={`${r.checkins_fuera_geocerca} check-ins fuera de geocerca`} />
      </div>

      <div className="grid gap-4 xl:grid-cols-12">
        <TarjetaGrafica className="xl:col-span-5" titulo="Cumplimiento de rutas" subtitulo="Paradas visitadas sobre programadas." opcion={cumplimiento} alto={alto} filas={filas} clave={(f) => f.nombre} columnas={columnas.slice(0, 4)} />
        <TarjetaGrafica className="xl:col-span-7" titulo="Impacto en cartera y mora" subtitulo="Variación observada en los barrios de la ruta; no demuestra que la visita la causó." opcion={impacto} alto={alto} filas={filas} clave={(f) => f.nombre} columnas={[columnas[0], columnas[4], columnas[5]]} />
      </div>

      <Tarjeta
        titulo="Dictamen metodológico"
        subtitulo={`Sobre rutas cerradas: óptimo desde ${entero(datos.criterios_dictamen.cumplimiento_alto_pct)} % de cumplimiento; intervención bajo ${entero(datos.criterios_dictamen.cumplimiento_minimo_pct)} %; seguimiento si la mora sube más de ${decimal(datos.criterios_dictamen.tolerancia_mora_pp, 2)} pp. Umbrales propuestos, por validar.`}
      >
        <Tabla filas={filas} clave={(f) => f.nombre} columnas={columnas} vacio="No hay rutas con estos filtros" />
      </Tarjeta>

      <Tarjeta titulo="Paradas sin visitar" subtitulo="Barrios programados que aún no tienen check-in.">
        <Tabla
          maxAlto="22rem"
          filas={datos.incumplimientos}
          clave={(i) => `${i.codigo_ruta}-${i.barrio_id}`}
          vacio="Todas las paradas tienen check-in"
          columnas={[
            { titulo: 'Ruta', celda: (i) => i.codigo_ruta },
            { titulo: 'Oficial', celda: (i) => i.oficial_credito },
            { titulo: 'Barrio', celda: (i) => <b className="text-noche">{i.nombre_barrio}</b> },
            { titulo: 'Gestión', celda: (i) => GESTIONES[i.tipo_gestion] },
            { titulo: 'Estado', celda: (i) => ESTADOS_VISITA[i.estado_visita].nombre },
          ]}
        />
      </Tarjeta>
    </div>
  )
}

const LIMITE = 1000

function Bitacora() {
  const { datos, error, recargar } = useConsulta<EventoBitacora[]>('/bitacora', { limite: LIMITE })
  const [texto, setTexto] = useState('')
  const [usuario, setUsuario] = useState<string | null>(null)
  const [tipo, setTipo] = useState<string | null>(null)
  const [entidad, setEntidad] = useState<string | null>(null)

  if (error) return <MensajeError texto={error} reintentar={recargar} />
  if (!datos) return <Cargando />
  const buscado = normalizar(texto.trim())
  const visibles = datos.filter(
    (e) =>
      (!usuario || e.usuario_responsable === usuario) && (!tipo || e.tipo_evento === tipo) && (!entidad || e.entidad_afectada === entidad) &&
      normalizar(`${e.detalle_cambio} ${e.direccion_ip}`).includes(buscado),
  )
  const opciones = (campo: 'usuario_responsable' | 'tipo_evento' | 'entidad_afectada') =>
    unicos(datos.map((e) => e[campo])).map((v) => ({ valor: v, texto: campo === 'tipo_evento' ? nombreEvento(v) : v }))

  const exportar = () => {
    // El apóstrofo evita que Excel ejecute como fórmula un texto que empiece con =, +, - o @.
    const celda = (v: string | number) => `"${String(v).replace(/^([=+\-@])/, "'$1").replaceAll('"', '""')}"`
    const filas = visibles.map((e) => [e.id, e.fecha_hora, e.usuario_responsable, e.tipo_evento, e.entidad_afectada, e.detalle_cambio, e.direccion_ip].map(celda).join(','))
    guardarArchivo(new Blob([`﻿id,fecha_hora,usuario,evento,entidad,detalle,ip\r\n${filas.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }), 'bitacora_geoheat.csv')
  }

  return (
    <Tarjeta
      titulo="Bitácora inmutable de auditoría"
      subtitulo={datos.length === LIMITE ? `Últimos ${entero(LIMITE)} eventos.` : 'Todos los eventos registrados.'}
      acciones={<><Insignia tono="verde" icono={Lock}>Solo lectura</Insignia><Boton icono={Download} disabled={!visibles.length} onClick={exportar}>Exportar CSV</Boton></>}
    >
      <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Selector etiqueta="Usuario" valor={usuario} alCambiar={setUsuario} opciones={opciones('usuario_responsable')} />
        <Selector etiqueta="Evento" valor={tipo} alCambiar={setTipo} opciones={opciones('tipo_evento')} />
        <Selector etiqueta="Entidad" vacio="Todas" valor={entidad} alCambiar={setEntidad} opciones={opciones('entidad_afectada')} />
        <label className="relative flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-600">Detalle o IP</span>
          <Search className="pointer-events-none absolute bottom-2.5 left-3 size-4 text-slate-400" />
          <input type="search" className="control pl-9" value={texto} onChange={(e) => setTexto(e.target.value)} />
        </label>
      </div>
      <p aria-live="polite" className="mb-1 text-sm text-slate-500">{entero(visibles.length)} {visibles.length === 1 ? 'evento' : 'eventos'}</p>
      <Tabla
        maxAlto="36rem"
        filas={visibles}
        clave={(e) => e.id}
        vacio="Ningún evento coincide con los filtros"
        columnas={[
          { titulo: 'Fecha y hora', celda: (e) => <span className="whitespace-nowrap">{fechaHora(e.fecha_hora)}</span> },
          { titulo: 'Usuario', celda: (e) => <b className="text-noche">{e.usuario_responsable}</b> },
          { titulo: 'Evento', celda: (e) => <Insignia tono={/FALLIDO|BLOQUEADA|RECHAZADA|ELIMINACION/.test(e.tipo_evento) ? 'rojo' : 'gris'}>{nombreEvento(e.tipo_evento)}</Insignia> },
          { titulo: 'Entidad', celda: (e) => e.entidad_afectada },
          { titulo: 'Detalle', celda: (e) => <span className="break-words">{e.detalle_cambio}</span> },
          { titulo: 'IP', celda: (e) => e.direccion_ip || '—' },
        ]}
      />
    </Tarjeta>
  )
}

export default function Supervision() {
  const { puede } = useSesion()
  const [pestana, setPestana] = useState<'cumplimiento' | 'bitacora'>(puede('supervision:ver') ? 'cumplimiento' : 'bitacora')
  return (
    <>
      {puede('supervision:ver') && puede('bitacora:ver') && (
        <Pestanas
          activa={pestana}
          alCambiar={setPestana}
          opciones={[
            { id: 'cumplimiento', texto: 'Cumplimiento e impacto', icono: ClipboardCheck },
            { id: 'bitacora', texto: 'Bitácora de auditoría', icono: ClipboardList },
          ]}
        />
      )}
      {pestana === 'cumplimiento' ? <Cumplimiento /> : <Bitacora />}
    </>
  )
}
