/** Opciones de ECharts del tablero. Cartera y morosidad van en paneles propios: nunca comparten un doble eje. */
import type { EChartsOption } from 'echarts'
import { ACTIVIDADES, CUADRANTES, ORDEN_ACTIVIDADES, ORDEN_CUADRANTES } from '../lib/dominio'
import { decimal, dinero, dineroCorto, entero, escapar, mes, porcentaje } from '../lib/formato'
import type { Actividad, BarrioMapa, Cuadrante, RankingAgencia, RespuestaKpis } from '../types'
import { EJE_CATEGORIA, EJE_VALOR, filaTooltip, LEYENDA, SERIE, TINTA, TITULO_PANEL } from './Grafica'

const BORDE_BARRA = [4, 4, 0, 0]

interface PuntoMatriz { value: [number, number]; barrio: BarrioMapa }

export function opcionMatriz(barrios: BarrioMapa[], corteX: number, corteY: number, seleccionado: number | null): EChartsOption {
  const zona = (c: Cuadrante, desde: [number, number], hasta: [number, number], position: 'insideTopLeft' | 'insideTopRight' | 'insideBottomLeft' | 'insideBottomRight') => [
    { coord: desde, name: CUADRANTES[c].nombre, itemStyle: { color: CUADRANTES[c].color, opacity: 0.08 }, label: { position, color: TINTA.fuerte, fontSize: 11, fontWeight: 600 as const } },
    { coord: hasta },
  ]
  return {
    grid: { left: 44, right: 14, top: 12, bottom: 94 },
    legend: { ...LEYENDA, icon: 'circle', bottom: 0, itemWidth: 10, itemHeight: 10, itemGap: 12, data: ORDEN_CUADRANTES.map((c) => CUADRANTES[c].nombre) },
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const { barrio: b } = (p as unknown as { data: PuntoMatriz }).data
        const { nombre, color } = CUADRANTES[b.cuadrante_matriz_2x2]
        return `<b>${escapar(b.nombre_barrio)}</b> · ${escapar(b.agencia)}` +
          filaTooltip(color, nombre, '') +
          filaTooltip('transparent', 'Oportunidad', decimal(b.score_oportunidad)) +
          filaTooltip('transparent', 'Posicionamiento', decimal(b.score_posicionamiento)) +
          filaTooltip('transparent', 'Morosidad', porcentaje(b.indice_morosidad_porcentaje))
      },
    },
    xAxis: { ...EJE_VALOR, type: 'value', min: 0, max: 100, name: 'Posicionamiento →', nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: TINTA.suave } },
    yAxis: { ...EJE_VALOR, type: 'value', min: 0, max: 100, name: 'Oportunidad →', nameLocation: 'middle', nameGap: 30, nameTextStyle: { color: TINTA.suave } },
    series: [
      ...ORDEN_CUADRANTES.map((c) => ({
        type: 'scatter' as const,
        name: CUADRANTES[c].nombre,
        symbolSize: 14,
        cursor: 'pointer',
        itemStyle: { color: CUADRANTES[c].color, borderColor: '#FFFFFF', borderWidth: 2 },
        emphasis: { scale: 1.5 },
        data: barrios
          .filter((b) => b.cuadrante_matriz_2x2 === c)
          .map((b) => ({
            value: [b.score_posicionamiento, b.score_oportunidad] as [number, number],
            barrio: b,
            ...(b.id === seleccionado && { symbolSize: 24, itemStyle: { borderColor: '#0F172A', borderWidth: 3 } }),
          })),
      })),
      {
        type: 'scatter',
        data: [],
        markArea: {
          silent: true,
          data: [
            zona('ALTA_DEBIL', [0, 100], [corteX, corteY], 'insideTopLeft'),
            zona('ALTA_FUERTE', [corteX, 100], [100, corteY], 'insideTopRight'),
            zona('BAJA_DEBIL', [0, corteY], [corteX, 0], 'insideBottomLeft'),
            zona('BAJA_FUERTE', [corteX, corteY], [100, 0], 'insideBottomRight'),
          ] as never,
        },
      },
    ],
  }
}

/** Dos paneles apilados que comparten el eje de categorías y la guía del cursor. */
function dosPaneles(categorias: string[], inclinar: boolean): EChartsOption {
  const pie = inclinar ? 66 : 28
  return {
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    grid: [
      { left: 62, right: 16, top: 34, height: '46%' },
      { left: 62, right: 16, top: '68%', bottom: pie },
    ],
    xAxis: [
      { ...EJE_CATEGORIA, type: 'category', data: categorias, gridIndex: 0, axisLabel: { show: false } },
      { ...EJE_CATEGORIA, type: 'category', data: categorias, gridIndex: 1, axisLabel: { ...EJE_CATEGORIA.axisLabel, interval: 0, rotate: inclinar ? 35 : 0 } },
    ],
  }
}
const titulos = (arriba: string, abajo: string): EChartsOption['title'] => [
  { ...TITULO_PANEL, text: arriba, left: 0, top: 0 },
  { ...TITULO_PANEL, text: abajo, left: 0, top: '58.5%' },
]
const ejesY = (minimoMora: number): EChartsOption['yAxis'] => [
  { ...EJE_VALOR, type: 'value', gridIndex: 0, splitNumber: 4, axisLabel: { ...EJE_VALOR.axisLabel, formatter: (v: number) => dineroCorto(v) } },
  { ...EJE_VALOR, type: 'value', gridIndex: 1, splitNumber: 2, min: minimoMora, axisLabel: { ...EJE_VALOR.axisLabel, formatter: (v: number) => `${decimal(v)} %` } },
]
const serieMora = (datos: number[]) => ({
  type: 'line' as const, name: 'Morosidad', xAxisIndex: 1, yAxisIndex: 1, symbol: 'circle', symbolSize: 8,
  itemStyle: { color: SERIE.mora, borderColor: '#FFFFFF', borderWidth: 2 }, lineStyle: { width: 2, color: SERIE.mora }, data: datos,
})

export function opcionAgencias(agencias: RankingAgencia[]): EChartsOption {
  return {
    ...dosPaneles(agencias.map((a) => a.agencia), true),
    title: titulos('Cartera y meta', 'Morosidad'),
    legend: { ...LEYENDA, right: 0, top: 0, data: ['Cartera colocada', 'Meta mensual'] },
    yAxis: ejesY(0),
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (p) => {
        const a = agencias[(p as unknown as { dataIndex: number }[])[0].dataIndex]
        return `<b>${escapar(a.agencia)}</b>` +
          filaTooltip(SERIE.principal, 'Cartera colocada', dinero(a.cartera_total)) +
          filaTooltip(SERIE.referencia, 'Meta mensual', dinero(a.meta_cartera_mensual)) +
          filaTooltip(SERIE.mora, 'Morosidad', porcentaje(a.indice_morosidad))
      },
    },
    series: [
      { type: 'bar', name: 'Cartera colocada', barMaxWidth: 20, barGap: '15%', itemStyle: { color: SERIE.principal, borderRadius: BORDE_BARRA }, data: agencias.map((a) => a.cartera_total) },
      { type: 'bar', name: 'Meta mensual', barMaxWidth: 20, itemStyle: { color: SERIE.referencia, borderRadius: BORDE_BARRA }, data: agencias.map((a) => a.meta_cartera_mensual) },
      serieMora(agencias.map((a) => a.indice_morosidad)),
    ],
  }
}

export function opcionEvolucion(serie: RespuestaKpis['serie_temporal']): EChartsOption {
  const minimo = Math.min(...serie.map((s) => s.indice_morosidad))
  const maximo = Math.max(...serie.map((s) => s.indice_morosidad))
  const eje = ejesY(Math.max(0, Math.floor((minimo - (maximo - minimo) * 0.5) * 10) / 10)) as object[]
  return {
    ...dosPaneles(serie.map((s) => mes(s.periodo)), false),
    title: titulos('Cartera colocada', 'Índice de morosidad'),
    // Una tendencia puede no partir de cero; las barras de las demás gráficas sí lo hacen.
    yAxis: [{ ...eje[0], scale: true }, eje[1]] as EChartsOption['yAxis'],
    tooltip: {
      trigger: 'axis',
      formatter: (p) => {
        const s = serie[(p as unknown as { dataIndex: number }[])[0].dataIndex]
        return `<b>${mes(s.periodo)}</b>` +
          filaTooltip(SERIE.principal, 'Cartera', dinero(s.cartera_colocada)) +
          filaTooltip(SERIE.mora, 'Morosidad', porcentaje(s.indice_morosidad)) +
          filaTooltip('transparent', 'Créditos activos', entero(s.creditos_activos))
      },
    },
    series: [
      {
        type: 'line', name: 'Cartera colocada', symbol: 'circle', symbolSize: 8, lineStyle: { width: 2, color: SERIE.principal },
        itemStyle: { color: SERIE.principal, borderColor: '#FFFFFF', borderWidth: 2 }, data: serie.map((s) => s.cartera_colocada),
      },
      serieMora(serie.map((s) => s.indice_morosidad)),
    ],
  }
}

export function opcionDistribucion(
  porActividad: Record<Actividad, number>, matriz: RespuestaKpis['matriz_2x2'],
): EChartsOption {
  const prospectos = ORDEN_ACTIVIDADES.reduce((t, a) => t + porActividad[a], 0)
  const barrios = matriz.reduce((t, m) => t + m.total_barrios, 0)
  const dona = (centro: string, unidad: string, datos: { name: string; value: number; filtro: object; itemStyle: { color: string } }[]) => ({
    type: 'pie' as const, name: unidad, radius: ['56%', '84%'], center: [centro, '50%'], cursor: 'pointer',
    itemStyle: { borderColor: '#FFFFFF', borderWidth: 2 },
    label: { show: false },
    data: datos.filter((d) => d.value > 0),
  })
  const centro = (left: string, total: number, texto: string) => ({
    text: entero(total), subtext: texto, left, top: '41%', textAlign: 'center' as const, itemGap: 2,
    textStyle: { fontSize: 20, fontWeight: 700 as const, color: '#0F172A' }, subtextStyle: { fontSize: 11, color: TINTA.suave },
  })
  return {
    title: [centro('24.5%', prospectos, 'prospectos'), centro('74.5%', barrios, 'barrios')],
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const { color, name, value, percent, seriesName } = p as unknown as { color: string; name: string; value: number; percent: number; seriesName: string }
        return filaTooltip(color, name, `${entero(value)} ${seriesName} · ${porcentaje(percent, 1)}`)
      },
    },
    series: [
      dona('25%', 'prospectos', ORDEN_ACTIVIDADES.map((a) => ({
        name: ACTIVIDADES[a].nombre, value: porActividad[a], filtro: { actividad_economica: a }, itemStyle: { color: ACTIVIDADES[a].color },
      }))),
      dona('75%', 'barrios', matriz.map((m) => ({
        name: CUADRANTES[m.cuadrante].nombre, value: m.total_barrios, filtro: { cuadrante: m.cuadrante }, itemStyle: { color: CUADRANTES[m.cuadrante].color },
      }))),
    ],
  }
}
