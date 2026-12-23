import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts'
import { AriaComponent, GridComponent, LegendPlainComponent, MarkAreaComponent, TitleComponent, TooltipComponent } from 'echarts/components'
import * as echarts from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import type { ECElementEvent, EChartsOption } from 'echarts'
import { ChartLine, Table2 } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { type Columna, Tabla, Tarjeta, Vacio } from './ui'

// Solo lo que usan las opciones del proyecto. Leyenda simple: ninguna declara type: 'scroll'.
echarts.use([
  BarChart, LineChart, PieChart, ScatterChart, AriaComponent, GridComponent, LegendPlainComponent, MarkAreaComponent,
  TitleComponent, TooltipComponent, CanvasRenderer,
])

export const TINTA = { fuerte: '#334155', suave: '#64748B', reja: '#E2E8F0' }
/** Cartera y meta/escenario base: el mismo par en todas las gráficas. */
export const SERIE = { principal: '#1B365D', referencia: '#94A3B8', mora: '#DC2626' }

export const EJE_CATEGORIA = {
  axisLine: { lineStyle: { color: '#CBD5E1' } },
  axisTick: { show: false },
  axisLabel: { color: TINTA.suave, fontSize: 11 },
} as const
export const EJE_VALOR = {
  axisLine: { show: false },
  axisTick: { show: false },
  axisLabel: { color: TINTA.suave, fontSize: 11 },
  splitLine: { lineStyle: { color: TINTA.reja, width: 1 } },
} as const
export const TITULO_PANEL = { textStyle: { fontSize: 12, fontWeight: 600, color: TINTA.fuerte } } as const
export const LEYENDA = { icon: 'roundRect', itemWidth: 12, itemHeight: 8, textStyle: { color: TINTA.fuerte, fontSize: 12 } } as const

const BASE: EChartsOption = {
  textStyle: { fontFamily: "'Inter Variable', system-ui, sans-serif" },
  animationDuration: 500,
  aria: { enabled: true },
}

interface Propiedades {
  opcion: EChartsOption
  alto: number
  alClic?: (evento: ECElementEvent) => void
}

export function Grafica({ opcion, alto, alClic }: Propiedades) {
  const contenedor = useRef<HTMLDivElement>(null)
  const instancia = useRef<echarts.ECharts | null>(null)
  const manejador = useRef(alClic)
  manejador.current = alClic

  useEffect(() => {
    const grafica = echarts.init(contenedor.current!)
    instancia.current = grafica
    grafica.on('click', (e) => manejador.current?.(e as ECElementEvent))
    const observador = new ResizeObserver(() => grafica.resize())
    observador.observe(contenedor.current!)
    return () => {
      observador.disconnect()
      grafica.dispose()
    }
  }, [])

  useEffect(() => {
    instancia.current?.setOption(
      { ...BASE, ...opcion, tooltip: { confine: true, borderWidth: 0, padding: 10, textStyle: { color: '#1E293B', fontSize: 12 }, extraCssText: 'box-shadow:0 8px 24px -8px rgb(15 23 42/.35);border-radius:8px', ...opcion.tooltip } },
      { notMerge: true },
    )
  }, [opcion])

  return <div ref={contenedor} style={{ height: alto }} className="w-full" />
}

/** Tarjeta con gráfica y su gemela en tabla: ningún valor depende solo del tooltip. */
export function TarjetaGrafica<T>({ titulo, subtitulo, acciones, className, opcion, alto, alClic, columnas, filas, clave, children }: Propiedades & {
  titulo: string
  subtitulo?: ReactNode
  acciones?: ReactNode
  className?: string
  columnas: Columna<T>[]
  filas: T[]
  clave: (fila: T) => string | number
  children?: ReactNode
}) {
  const [enTabla, setEnTabla] = useState(false)
  const Icono = enTabla ? ChartLine : Table2
  const etiqueta = enTabla ? 'Ver gráfica' : 'Ver tabla'
  return (
    <Tarjeta
      titulo={titulo}
      subtitulo={subtitulo}
      className={className}
      acciones={
        <>
          {acciones}
          <button
            type="button"
            onClick={() => setEnTabla(!enTabla)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
          >
            <Icono className="size-3.5" /> {etiqueta}
          </button>
        </>
      }
    >
      {!filas.length ? (
        <Vacio texto="No hay datos para los filtros elegidos" />
      ) : enTabla ? (
        <Tabla columnas={columnas} filas={filas} clave={clave} maxAlto={`${alto}px`} />
      ) : (
        <Grafica opcion={opcion} alto={alto} alClic={alClic} />
      )}
      {children}
    </Tarjeta>
  )
}

/** Fila de tooltip con su marca de color. El texto debe venir escapado. */
export const filaTooltip = (color: string, etiqueta: string, valor: string) =>
  `<div style="display:flex;align-items:center;gap:8px;margin-top:4px"><span style="width:10px;height:10px;border-radius:3px;background:${color}"></span><span style="color:#64748B">${etiqueta}</span><b style="margin-left:auto;padding-left:12px">${valor}</b></div>`
