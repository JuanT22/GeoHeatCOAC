import type { EChartsOption } from 'echarts'
import { ArrowRight, CircleDollarSign, RotateCcw, Shuffle, TrendingUp, UsersRound } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { EJE_CATEGORIA, EJE_VALOR, filaTooltip, LEYENDA, SERIE, TarjetaGrafica, TINTA } from '../componentes/Grafica'
import { TarjetaKpi } from '../componentes/TarjetaKpi'
import { Boton, Cargando, MensajeError, Punto, Tabla, Tarjeta } from '../componentes/ui'
import { useFiltros } from '../contexto/Filtros'
import { CUADRANTES, ORDEN_CUADRANTES } from '../lib/dominio'
import { conSigno, decimal, dinero, entero, escapar, porcentaje } from '../lib/formato'
import { api, esCancelacion, textoError } from '../services/api'
import type { BarrioSimulado, Parametro, RespuestaSimulacion } from '../types'
import { useConsulta } from '../hooks/useConsulta'

interface Escenario {
  umbral_mora_max: number
  umbral_densidad_inec: number
  peso_prospectos: number
  incremento_meta_pct: number
}

const CONTROLES: { id: keyof Escenario; texto: string; ayuda: string; min: number; max: number; paso: number; formato: (v: number) => string }[] = [
  { id: 'umbral_mora_max', texto: 'Umbral máximo de morosidad', ayuda: 'Un barrio con más mora pasa a oportunidad baja', min: 1, max: 15, paso: 0.25, formato: (v) => porcentaje(v) },
  { id: 'umbral_densidad_inec', texto: 'Densidad mínima INEC', ayuda: 'Densidad que aporta medio puntaje de oportunidad', min: 100, max: 6000, paso: 100, formato: (v) => `${entero(v)} hab/km²` },
  { id: 'peso_prospectos', texto: 'Peso de potenciales socios', ayuda: 'Cuánto influyen en el score de oportunidad', min: 0, max: 1, paso: 0.05, formato: (v) => `${entero(v * 100)} %` },
  { id: 'incremento_meta_pct', texto: 'Incremento esperado de colocación', ayuda: 'Crecimiento de la meta que se reparte por cuadrante', min: 0, max: 50, paso: 1, formato: (v) => `${entero(v)} %` },
]
const BARRA = { barMaxWidth: 20, barGap: '15%' } as const

function opcionCuadrantes(r: RespuestaSimulacion): EChartsOption {
  const nombres = ORDEN_CUADRANTES.map((c) => CUADRANTES[c].nombre)
  const serie = (name: string, color: string, conteo: RespuestaSimulacion['conteo_actual']) => ({
    type: 'bar' as const, name, ...BARRA, itemStyle: { color, borderRadius: [4, 4, 0, 0] },
    label: { show: true, position: 'top' as const, color: TINTA.fuerte, fontSize: 11 }, data: ORDEN_CUADRANTES.map((c) => conteo[c]),
  })
  return {
    grid: { left: 34, right: 8, top: 40, bottom: 28 },
    legend: { ...LEYENDA, left: 0, top: 0 },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: { ...EJE_CATEGORIA, type: 'category', data: nombres, axisLabel: { ...EJE_CATEGORIA.axisLabel, interval: 0, width: 80, overflow: 'break' } },
    yAxis: { ...EJE_VALOR, type: 'value', minInterval: 1 },
    series: [serie('Escenario actual', SERIE.referencia, r.conteo_actual), serie('Escenario simulado', SERIE.principal, r.conteo_simulado)],
  }
}

function opcionRanking(barrios: BarrioSimulado[]): EChartsOption {
  return {
    grid: { left: 130, right: 70, top: 8, bottom: 8 },
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const b = barrios[(p as unknown as { dataIndex: number }).dataIndex]
        const { nombre, color } = CUADRANTES[b.cuadrante_simulado]
        return `<b>${escapar(b.nombre_barrio)}</b> · ${escapar(b.agencia)}` + filaTooltip(color, nombre, dinero(b.impacto_cartera)) +
          filaTooltip('transparent', 'Oportunidad', decimal(b.score_oportunidad))
      },
    },
    xAxis: { ...EJE_VALOR, type: 'value', splitNumber: 4, axisLabel: { show: false } },
    yAxis: { ...EJE_CATEGORIA, type: 'category', inverse: true, data: barrios.map((b) => b.nombre_barrio), axisLabel: { color: TINTA.fuerte, fontSize: 11, width: 120, overflow: 'truncate' } },
    series: [{
      type: 'bar', barMaxWidth: 18, label: { show: true, position: 'right', color: TINTA.fuerte, fontSize: 11, formatter: (p) => dinero(Number(p.value)) },
      data: barrios.map((b) => ({ value: b.impacto_cartera, itemStyle: { color: CUADRANTES[b.cuadrante_simulado].color, borderRadius: [0, 4, 4, 0] } })),
    }],
  }
}

export default function Simulador() {
  const { filtros } = useFiltros()
  const { datos: ajustes, error: errorAjustes, recargar } = useConsulta<Parametro[]>('/parametros')
  const vigentes = useMemo<Escenario | null>(() => {
    if (!ajustes) return null
    const valor = (clave: string, defecto: number) => ajustes.find((p) => p.clave_parametro === clave)?.valor_numerico ?? defecto
    return {
      umbral_mora_max: valor('umbral_mora_max', 6), umbral_densidad_inec: valor('umbral_densidad_inec', 1200),
      peso_prospectos: valor('peso_prospectos', 0.4), incremento_meta_pct: 10,
    }
  }, [ajustes])
  const [cambios, setCambios] = useState<Partial<Escenario>>({})
  const [resultado, setResultado] = useState<RespuestaSimulacion | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [calculando, setCalculando] = useState(false)

  const escenario = useMemo(() => vigentes && { ...vigentes, ...cambios }, [vigentes, cambios])
  useEffect(() => {
    if (!escenario) return
    const control = new AbortController()
    setCalculando(true)
    // Espera a que el deslizador se detenga un instante para no saturar el API.
    const temporizador = setTimeout(async () => {
      try {
        const cuerpo = { ...escenario, ...(filtros.zona_id && { zona_id: filtros.zona_id }), ...(filtros.agencia_id && { agencia_id: filtros.agencia_id }) }
        setResultado(await api.post<RespuestaSimulacion>('/analitica/simular', cuerpo, { senal: control.signal }))
        setError(null)
      } catch (e) {
        if (esCancelacion(e)) return
        setError(textoError(e))
      }
      setCalculando(false)
    }, 180)
    return () => {
      clearTimeout(temporizador)
      control.abort()
    }
  }, [escenario, filtros.zona_id, filtros.agencia_id])

  const expansion = useMemo(
    () => (resultado?.barrios ?? []).filter((b) => b.cuadrante_simulado.startsWith('ALTA')).sort((a, b) => b.impacto_cartera - a.impacto_cartera).slice(0, 10),
    [resultado],
  )
  const graficaCuadrantes = useMemo(() => (resultado ? opcionCuadrantes(resultado) : {}), [resultado])
  const graficaRanking = useMemo(() => opcionRanking(expansion), [expansion])

  if (errorAjustes) return <MensajeError texto={errorAjustes} reintentar={recargar} />
  if (!escenario) return <Cargando />
  const r = resultado?.resumen

  return (
    <div className="grid gap-4 xl:grid-cols-12">
      <Tarjeta
        className="self-start xl:sticky xl:top-20 xl:col-span-3"
        titulo="Escenario"
        subtitulo="Mueva los controles: el resultado se recalcula al instante. Nada se guarda."
        acciones={<Boton variante="texto" icono={RotateCcw} disabled={!Object.keys(cambios).length} onClick={() => setCambios({})}>Valores vigentes</Boton>}
      >
        <div className="space-y-5">
          {CONTROLES.map(({ id, texto, ayuda, min, max, paso, formato }) => (
            <label key={id} className="block">
              <span className="flex items-baseline justify-between gap-2 text-sm font-semibold text-noche">
                {texto} <output className="whitespace-nowrap text-emerald-800 tabular-nums">{formato(escenario[id])}</output>
              </span>
              <input className="deslizador my-2" type="range" min={min} max={Math.max(max, vigentes![id])} step={paso} value={escenario[id]} onChange={(e) => setCambios({ ...cambios, [id]: Number(e.target.value) })} />
              <span className="block text-xs text-slate-500">{ayuda}{id !== 'incremento_meta_pct' && `. Vigente: ${formato(vigentes![id])}`}</span>
            </label>
          ))}
        </div>
      </Tarjeta>

      <div className="flex min-w-0 flex-col gap-4 xl:col-span-9">
        {error && <MensajeError texto={error} />}
        {!resultado || !r ? (!error && <Cargando texto="Simulando…" />) : (
          <div className={`flex flex-col gap-4 transition-opacity ${calculando ? 'opacity-70' : ''}`}>
            <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
              <TarjetaKpi icono={TrendingUp} color="#047857" etiqueta="Cartera proyectada" valor={r.cartera_proyectada} formato={dinero} detalle={`Actual ${dinero(r.cartera_actual)} · ${conSigno(r.crecimiento_pct, porcentaje(r.crecimiento_pct))}`} />
              <TarjetaKpi icono={CircleDollarSign} color="#1B365D" etiqueta="Impacto en cartera" valor={r.impacto_cartera} formato={dinero} detalle={`Con parámetros vigentes: ${dinero(r.impacto_con_parametros_vigentes)}`} />
              <TarjetaKpi icono={UsersRound} color="#B45309" etiqueta="Brigadas comerciales sugeridas" valor={r.brigadas_recomendadas} formato={entero} detalle="Una por barrio en Reforzar Posición" />
              <TarjetaKpi icono={Shuffle} color="#86198F" etiqueta="Barrios que cambian de cuadrante" valor={r.barrios_que_cambian} formato={entero} detalle={`De ${r.barrios_evaluados} evaluados`} />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <TarjetaGrafica
                titulo="Escenario actual y simulado"
                subtitulo="Barrios en cada cuadrante de la Matriz 2x2."
                opcion={graficaCuadrantes}
                alto={320}
                filas={ORDEN_CUADRANTES}
                clave={(c) => c}
                columnas={[
                  { titulo: 'Cuadrante', celda: (c) => <Punto color={CUADRANTES[c].color}>{CUADRANTES[c].nombre}</Punto> },
                  { titulo: 'Actual', numerica: true, celda: (c) => resultado.conteo_actual[c] },
                  { titulo: 'Simulado', numerica: true, celda: (c) => resultado.conteo_simulado[c] },
                ]}
              />
              <TarjetaGrafica
                titulo="Barrios recomendados para expansión"
                subtitulo="Los 10 de oportunidad alta con mayor impacto estimado en cartera."
                opcion={graficaRanking}
                alto={320}
                filas={expansion}
                clave={(b) => b.barrio_id}
                columnas={[
                  { titulo: 'Barrio', celda: (b) => b.nombre_barrio },
                  { titulo: 'Agencia', celda: (b) => b.agencia },
                  { titulo: 'Oportunidad', numerica: true, celda: (b) => decimal(b.score_oportunidad) },
                  { titulo: 'Impacto', numerica: true, celda: (b) => dinero(b.impacto_cartera) },
                ]}
              >
                <p className="mt-1 flex flex-wrap gap-4 text-xs text-slate-600">
                  {(['ALTA_FUERTE', 'ALTA_DEBIL'] as const).map((c) => <Punto key={c} color={CUADRANTES[c].color}>{CUADRANTES[c].nombre}</Punto>)}
                </p>
              </TarjetaGrafica>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Tarjeta titulo="Brigadas comerciales sugeridas" subtitulo="Barrios con alta oportunidad donde la cooperativa aún es débil.">
                <Tabla
                  maxAlto="22rem"
                  filas={resultado.brigadas}
                  clave={(b) => b.barrio_id}
                  vacio="Este escenario no sugiere brigadas"
                  columnas={[
                    { titulo: 'Barrio', celda: (b) => <b className="text-noche">{b.nombre_barrio}</b> },
                    { titulo: 'Agencia', celda: (b) => b.agencia },
                    { titulo: 'Oportunidad', numerica: true, celda: (b) => decimal(b.score_oportunidad) },
                    { titulo: 'Impacto', numerica: true, celda: (b) => dinero(b.impacto_cartera) },
                  ]}
                />
              </Tarjeta>
              <Tarjeta titulo="Barrios que cambian de cuadrante" subtitulo="Respecto de los parámetros vigentes.">
                <Tabla
                  maxAlto="22rem"
                  filas={resultado.cambios}
                  clave={(b) => b.barrio_id}
                  vacio="Ningún barrio cambia con este escenario"
                  columnas={[
                    { titulo: 'Barrio', celda: (b) => <><b className="text-noche">{b.nombre_barrio}</b><span className="block text-xs text-slate-500">{b.agencia}</span></> },
                    {
                      titulo: 'Cambio',
                      celda: (b) => (
                        <span className="flex flex-wrap items-center gap-2 text-xs">
                          <Punto color={CUADRANTES[b.cuadrante_actual].color}>{CUADRANTES[b.cuadrante_actual].nombre}</Punto>
                          <ArrowRight aria-label="pasa a" className="size-3.5 text-slate-400" />
                          <Punto color={CUADRANTES[b.cuadrante_simulado].color}>{CUADRANTES[b.cuadrante_simulado].nombre}</Punto>
                        </span>
                      ),
                    },
                  ]}
                />
              </Tarjeta>
            </div>
            <p className="text-xs text-slate-500">
              Simulación por reglas sobre la muestra cargada, no un pronóstico estadístico: supone qué fracción del incremento captura cada cuadrante.
              {r.extrapolacion_institucional > 0 && ` Con el mismo crecimiento, la cartera institucional sumaría ${dinero(r.extrapolacion_institucional)}.`}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
