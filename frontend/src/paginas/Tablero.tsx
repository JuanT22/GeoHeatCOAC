import { Banknote, FileCheck2, FilterX, Percent, Target, UsersRound } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { FichaBarrio } from '../componentes/FichaBarrio'
import { TarjetaGrafica } from '../componentes/Grafica'
import { opcionAgencias, opcionDistribucion, opcionEvolucion, opcionMatriz } from '../componentes/graficasTablero'
import { type CapasVisibles, DEGRADADO_CSS, MapaCalor, valorDeCapa } from '../componentes/mapa/MapaCalor'
import { TarjetaKpi } from '../componentes/TarjetaKpi'
import { Boton, Cargando, MensajeError, Punto, Selector, Tabla, Tarjeta } from '../componentes/ui'
import { type Filtros, useFiltros } from '../contexto/Filtros'
import { useConsulta } from '../hooks/useConsulta'
import { useEnVivo } from '../hooks/useEnVivo'
import { ACTIVIDADES, CAPAS, CUADRANTES, ORDEN_ACTIVIDADES, ORDEN_CUADRANTES } from '../lib/dominio'
import { decimal, dinero, dineroCorto, entero, mes, porcentaje } from '../lib/formato'
import type { Actividad, Capa, Parametro, RespuestaKpis, RespuestaMapa } from '../types'

const CONMUTADORES: { id: keyof CapasVisibles; texto: string }[] = [
  { id: 'calor', texto: 'Mapa de calor' },
  { id: 'barrios', texto: 'Barrios por Matriz 2x2' },
  { id: 'agencias', texto: 'Agencias' },
  { id: 'prospectos', texto: 'Potenciales socios' },
  { id: 'oficiales', texto: 'GPS de oficiales' },
]
const textos = (valores: string[]) => valores.map((v) => ({ valor: v, texto: v }))

function BarraFiltros({ total }: { total: number | undefined }) {
  const { filtros, cambiar, limpiar, activos, zonas, opciones } = useFiltros()
  return (
    <section aria-label="Filtros" className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-tarjeta">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-8">
        <Selector etiqueta="Zona comercial" vacio="Todas" valor={filtros.zona_id} alCambiar={(zona_id) => cambiar({ zona_id })} opciones={zonas.map((z) => ({ valor: z.id, texto: z.nombre_zona }))} />
        <Selector etiqueta="Agencia" vacio="Todas" valor={filtros.agencia_id} alCambiar={(agencia_id) => cambiar({ agencia_id })} opciones={opciones.agencias.map((a) => ({ valor: a.id, texto: a.nombre_agencia }))} />
        <Selector etiqueta="Cantón" valor={filtros.canton} alCambiar={(canton) => cambiar({ canton })} opciones={textos(opciones.cantones)} />
        <Selector etiqueta="Parroquia" vacio="Todas" valor={filtros.parroquia} alCambiar={(parroquia) => cambiar({ parroquia })} opciones={textos(opciones.parroquias)} />
        <Selector etiqueta="Barrio" valor={filtros.barrio_id} alCambiar={(barrio_id) => cambiar({ barrio_id })} opciones={opciones.barrios.map((b) => ({ valor: b.id, texto: b.nombre_barrio }))} />
        <Selector etiqueta="Cuadrante Matriz 2x2" valor={filtros.cuadrante} alCambiar={(cuadrante) => cambiar({ cuadrante })} opciones={ORDEN_CUADRANTES.map((c) => ({ valor: c, texto: CUADRANTES[c].nombre }))} />
        <Selector etiqueta="Actividad económica" vacio="Todas" valor={filtros.actividad_economica} alCambiar={(actividad_economica) => cambiar({ actividad_economica })} opciones={ORDEN_ACTIVIDADES.map((a) => ({ valor: a, texto: ACTIVIDADES[a].nombre }))} />
        <Selector etiqueta="Oficial de crédito" valor={filtros.oficial_credito} alCambiar={(oficial_credito) => cambiar({ oficial_credito })} opciones={textos(opciones.oficiales)} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="text-sm text-slate-600">
          <b className="text-noche">{total ?? '…'}</b> {total === 1 ? 'microzona' : 'microzonas'} {activos > 0 ? 'cumplen los filtros' : 'cargadas'}
        </p>
        <Boton icono={FilterX} disabled={activos === 0} onClick={limpiar}>Limpiar filtros</Boton>
      </div>
    </section>
  )
}

export default function Tablero() {
  const { filtros, cambiar } = useFiltros()
  const [capa, setCapa] = useState<Capa>('CARTERA')
  const [visibles, setVisibles] = useState<CapasVisibles>({ calor: true, barrios: true, agencias: true, prospectos: false, oficiales: true })
  const [seleccionado, setSeleccionado] = useState<number | null>(null)
  const tarjetaMapa = useRef<HTMLDivElement>(null)

  const parametros = { ...filtros }
  const tablero = useConsulta<RespuestaKpis>('/dashboard/kpis', parametros)
  const mapa = useConsulta<RespuestaMapa>('/mapa/calor', { capa, ...parametros })
  const { datos: ajustes } = useConsulta<Parametro[]>('/parametros')
  const { oficiales, error: errorGps } = useEnVivo(visibles.oficiales)
  const ajuste = (clave: string, defecto: number) => ajustes?.find((p) => p.clave_parametro === clave)?.valor_numerico ?? defecto
  const corteX = ajuste('corte_posicionamiento', 50)
  const corteY = ajuste('corte_oportunidad', 50)

  const barrios = mapa.datos?.barrios
  const prospectos = mapa.datos?.potenciales_socios
  const kpis = tablero.datos
  const elegido = barrios?.find((b) => b.id === seleccionado)

  const agencias = useMemo(
    () => (kpis?.ranking_agencias ?? []).filter((a) => a.en_filtro).sort((a, b) => b.cartera_total - a.cartera_total),
    [kpis],
  )
  const porActividad = useMemo(() => {
    const conteo = Object.fromEntries(ORDEN_ACTIVIDADES.map((a) => [a, 0])) as Record<Actividad, number>
    for (const p of prospectos ?? []) conteo[p.actividad_economica] += 1
    return conteo
  }, [prospectos])
  const matriz = useMemo(() => opcionMatriz(barrios ?? [], corteX, corteY, seleccionado), [barrios, corteX, corteY, seleccionado])
  const comparativa = useMemo(() => opcionAgencias(agencias), [agencias])
  const evolucion = useMemo(() => opcionEvolucion(kpis?.serie_temporal ?? []), [kpis])
  const distribucion = useMemo(() => opcionDistribucion(porActividad, kpis?.matriz_2x2 ?? []), [porActividad, kpis])

  if (!kpis || !mapa.datos) {
    const error = tablero.error ?? mapa.error
    if (!error) return <Cargando texto="Cargando el tablero…" />
    return <MensajeError texto={error} reintentar={() => { tablero.recargar(); mapa.recargar() }} />
  }

  const { kpis: k, referencia_institucional: referencia } = kpis
  const conteo = Object.fromEntries(kpis.matriz_2x2.map((m) => [m.cuadrante, m.total_barrios]))
  const umbralMora = ajuste('umbral_mora_max', 6)
  const irABarrio = (id: number) => {
    setSeleccionado(id)
    tarjetaMapa.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }
  const actualizando = tablero.cargando || mapa.cargando
  const error = tablero.error ?? mapa.error

  return (
    <>
      <BarraFiltros total={mapa.datos.total_barrios} />
      {error && <MensajeError texto={error} reintentar={() => { tablero.recargar(); mapa.recargar() }} />}
      {kpis.aviso && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{kpis.aviso}</p>}

      <div className={`flex flex-col gap-4 transition-opacity ${actualizando ? 'opacity-70' : ''}`}>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <TarjetaKpi icono={Banknote} color="#1B365D" etiqueta="Cartera colocada total" valor={k.cartera_total} formato={dinero} detalle={`Muestra de ${k.total_barrios} barrios`} />
          <TarjetaKpi icono={FileCheck2} color="#047857" etiqueta="Créditos activos" valor={k.creditos_activos} formato={entero} detalle={`${decimal(k.creditos_por_barrio)} por barrio`} />
          <TarjetaKpi icono={Percent} color="#DC2626" etiqueta="Índice de morosidad promedio" valor={k.indice_morosidad} formato={porcentaje} detalle={`${k.barrios_en_alerta_mora} barrios sobre ${porcentaje(umbralMora, 1)}`} />
          <TarjetaKpi icono={UsersRound} color="#B45309" etiqueta="Potenciales socios" valor={k.potenciales_socios} formato={entero} detalle={`Estimados · ${k.prospectos_registrados} georreferenciados`} />
          <TarjetaKpi icono={Target} color="#047857" etiqueta="Barrios en prioridad alta" valor={(conteo.ALTA_FUERTE ?? 0) + (conteo.ALTA_DEBIL ?? 0)} formato={entero} detalle={`Visitas frecuentes: ${conteo.ALTA_FUERTE ?? 0} · por reforzar: ${conteo.ALTA_DEBIL ?? 0}`} />
        </div>
        {referencia && (
          <p className="-mt-1 text-xs text-slate-500">
            Las tarjetas resumen los datos de demostración cargados. Cifra oficial de la cooperativa ({referencia.alcance}): <b className="text-slate-700">{dinero(referencia.cartera)}</b> de cartera,{' '}
            <b className="text-slate-700">{entero(referencia.creditos)}</b> créditos y <b className="text-slate-700">{entero(referencia.barrios)}</b> barrios.
          </p>
        )}

        <div className="grid gap-4 xl:grid-cols-12">
          <div ref={tarjetaMapa} className="scroll-mt-20 xl:col-span-8">
            <Tarjeta titulo="Mapa de calor cartográfico" subtitulo="Haga clic en un barrio para abrir su ficha. El tamaño del círculo sigue a la capa térmica." className="h-full">
              <div role="radiogroup" aria-label="Capa térmica" className="mb-2 flex flex-wrap gap-1.5">
                {(Object.keys(CAPAS) as Capa[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={c === capa}
                    onClick={() => setCapa(c)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${c === capa ? 'bg-marino text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
                  >
                    {CAPAS[c]}
                  </button>
                ))}
              </div>
              <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5">
                {CONMUTADORES.map(({ id, texto }) => (
                  <label key={id} className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
                    <input type="checkbox" className="size-4 accent-esmeralda" checked={visibles[id]} onChange={() => setVisibles({ ...visibles, [id]: !visibles[id] })} />
                    {texto}
                  </label>
                ))}
              </div>
              <div className="relative h-[34rem] overflow-hidden rounded-xl border border-slate-200 xl:h-auto xl:min-h-[34rem] xl:flex-1">
                <div className="absolute inset-0">
                  <MapaCalor datos={mapa.datos} visibles={visibles} oficiales={oficiales} seleccionado={seleccionado} alElegir={setSeleccionado} />
                </div>
                {elegido && <FichaBarrio key={elegido.id} barrio={elegido} umbralMora={umbralMora} alCerrar={() => setSeleccionado(null)} />}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-2">
                  {CAPAS[mapa.datos.capa]}: 0
                  <span className="h-2 w-28 rounded-full" style={{ background: DEGRADADO_CSS }} />
                  {valorDeCapa(mapa.datos.capa, mapa.datos.valor_maximo)}
                </span>
                {visibles.barrios && ORDEN_CUADRANTES.map((c) => <Punto key={c} color={CUADRANTES[c].color}>{CUADRANTES[c].nombre}</Punto>)}
              </div>
              {visibles.oficiales && errorGps && <p role="status" className="mt-2 text-xs text-carmesi">GPS en vivo sin actualizar: {errorGps}</p>}
            </Tarjeta>
          </div>

          <TarjetaGrafica
            className="xl:col-span-4"
            titulo="Matriz Estratégica 2x2"
            subtitulo="Clic en un punto: el mapa vuela a ese barrio."
            opcion={matriz}
            alto={640}
            alClic={(e) => {
              const barrio = (e.data as { barrio?: { id: number } } | undefined)?.barrio
              if (barrio) irABarrio(barrio.id)
            }}
            filas={mapa.datos.barrios}
            clave={(b) => b.id}
            columnas={[
              { titulo: 'Barrio', celda: (b) => <button type="button" className="text-left font-semibold text-marino hover:underline" onClick={() => irABarrio(b.id)}>{b.nombre_barrio}</button> },
              { titulo: 'Cuadrante', celda: (b) => <Punto color={CUADRANTES[b.cuadrante_matriz_2x2].color}>{CUADRANTES[b.cuadrante_matriz_2x2].nombre}</Punto> },
              { titulo: 'Oport.', numerica: true, celda: (b) => decimal(b.score_oportunidad) },
              { titulo: 'Posic.', numerica: true, celda: (b) => decimal(b.score_posicionamiento) },
            ]}
          />
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <TarjetaGrafica
            className="xl:col-span-7"
            titulo="Comparativa por agencia"
            subtitulo="Barrios de la muestra. Las metas mensuales son datos de demostración."
            opcion={comparativa}
            alto={400}
            filas={agencias}
            clave={(a) => a.agencia_id}
            columnas={[
              { titulo: 'Agencia', celda: (a) => a.agencia },
              { titulo: 'Cartera', numerica: true, celda: (a) => dinero(a.cartera_total) },
              { titulo: 'Meta mensual', numerica: true, celda: (a) => dinero(a.meta_cartera_mensual) },
              { titulo: 'Morosidad', numerica: true, celda: (a) => porcentaje(a.indice_morosidad) },
            ]}
          />
          <TarjetaGrafica
            className="xl:col-span-5"
            titulo="Evolución histórica"
            subtitulo="Últimos 6 cortes mensuales de los barrios filtrados."
            opcion={evolucion}
            alto={400}
            filas={kpis.serie_temporal}
            clave={(s) => s.periodo}
            columnas={[
              { titulo: 'Corte', celda: (s) => mes(s.periodo) },
              { titulo: 'Cartera', numerica: true, celda: (s) => dinero(s.cartera_colocada) },
              { titulo: 'Créditos', numerica: true, celda: (s) => entero(s.creditos_activos) },
              { titulo: 'Morosidad', numerica: true, celda: (s) => porcentaje(s.indice_morosidad) },
            ]}
          />
          <TarjetaGrafica
            className="xl:col-span-7"
            titulo="Distribución por actividad económica y cuadrante"
            subtitulo="Clic en un segmento para filtrar todo el tablero; otro clic lo libera."
            opcion={distribucion}
            alto={220}
            alClic={(e) => {
              const filtro = (e.data as { filtro?: Partial<Filtros> } | undefined)?.filtro
              if (!filtro) return
              const [clave, valor] = Object.entries(filtro)[0] as [keyof Filtros, string]
              cambiar({ [clave]: filtros[clave] === valor ? null : valor })
            }}
            filas={[
              ...ORDEN_ACTIVIDADES.map((a) => ({ grupo: 'Prospectos por actividad', nombre: ACTIVIDADES[a].nombre, color: ACTIVIDADES[a].color, total: porActividad[a] })),
              ...kpis.matriz_2x2.map((m) => ({ grupo: 'Barrios por cuadrante', nombre: CUADRANTES[m.cuadrante].nombre, color: CUADRANTES[m.cuadrante].color, total: m.total_barrios })),
            ]}
            clave={(f) => f.nombre}
            columnas={[
              { titulo: 'Distribución', celda: (f) => f.grupo },
              { titulo: 'Segmento', celda: (f) => <Punto color={f.color}>{f.nombre}</Punto> },
              { titulo: 'Total', numerica: true, celda: (f) => entero(f.total) },
            ]}
          >
            <div className="mt-3 grid grid-cols-2 gap-x-6 text-xs text-slate-700">
              <ul className="space-y-1">
                {ORDEN_ACTIVIDADES.map((a) => <li key={a} className="flex justify-between gap-2"><Punto color={ACTIVIDADES[a].color}>{ACTIVIDADES[a].nombre}</Punto><b>{porActividad[a]}</b></li>)}
              </ul>
              <ul className="space-y-1">
                {ORDEN_CUADRANTES.map((c) => <li key={c} className="flex justify-between gap-2"><Punto color={CUADRANTES[c].color}>{CUADRANTES[c].nombre}</Punto><b>{conteo[c] ?? 0}</b></li>)}
              </ul>
            </div>
          </TarjetaGrafica>
          <Tarjeta className="xl:col-span-5" titulo="Cifras oficiales por agencia" subtitulo="Documento de Visión, anexo 3.A. No provienen de la muestra del mapa.">
            <Tabla
              maxAlto="300px"
              filas={agencias.filter((a) => a.referencia)}
              clave={(a) => a.agencia_id}
              columnas={[
                { titulo: 'Agencia', celda: (a) => a.agencia },
                { titulo: 'Barrios', numerica: true, celda: (a) => entero(a.referencia!.barrios) },
                { titulo: 'Créditos', numerica: true, celda: (a) => entero(a.referencia!.creditos) },
                { titulo: 'Cartera', numerica: true, celda: (a) => dineroCorto(a.referencia!.cartera) },
              ]}
            />
          </Tarjeta>
        </div>
      </div>
    </>
  )
}
