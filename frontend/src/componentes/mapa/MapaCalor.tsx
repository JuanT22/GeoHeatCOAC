import * as L from 'leaflet'
import { HeatLayer } from 'leaflet.heat'
import { Maximize } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { CAPAS, CUADRANTES } from '../../lib/dominio'
import { decimal, dinero, entero, escapar, porcentaje } from '../../lib/formato'
import type { Capa, OficialVivo, RespuestaMapa } from '../../types'
import { CapaOficiales, iconoProspecto, marcadorAgencia, tooltipProspecto, useMapa } from './base'

export interface CapasVisibles {
  calor: boolean
  barrios: boolean
  agencias: boolean
  prospectos: boolean
  oficiales: boolean
}

export const valorDeCapa = (capa: Capa, valor: number) =>
  capa === 'CARTERA' ? dinero(valor)
    : capa === 'MOROSIDAD' ? porcentaje(valor)
    : capa === 'DENSIDAD_INEC' ? `${decimal(valor)} hab/km²`
    : entero(valor)

// Un solo tono, de claro a oscuro: la intensidad se lee como magnitud.
const ESCALA: [number, string][] = [[0.15, '#FDE68A'], [0.4, '#F59E0B'], [0.65, '#EA580C'], [1, '#7F1D1D']]
export const DEGRADADO_CSS = `linear-gradient(90deg, ${ESCALA.map(([p, c]) => `${c} ${p * 100}%`).join(', ')})`

const ANCHO_FICHA = 352

/** Radio térmico de unos 700 m reales, acotado para que se vea a cualquier escala. */
function radioEnPixeles(mapa: L.Map): number {
  const metrosPorPixel = (40_075_016 * Math.cos((4 * Math.PI) / 180)) / (256 * 2 ** mapa.getZoom())
  return Math.round(Math.min(90, Math.max(22, 700 / metrosPorPixel)))
}

export function MapaCalor({ datos, visibles, oficiales, seleccionado, alElegir }: {
  datos: RespuestaMapa | null
  visibles: CapasVisibles
  oficiales: OficialVivo[]
  seleccionado: number | null
  alElegir: (barrioId: number) => void
}) {
  const contenedor = useRef<HTMLDivElement>(null)
  const mapa = useMapa(contenedor)
  const capaOficiales = useRef<CapaOficiales | null>(null)
  const elegir = useRef(alElegir)
  elegir.current = alElegir

  // Encuadre: solo cuando cambia el conjunto de barrios, no al cambiar de capa térmica.
  const barrios = datos?.barrios
  const conjunto = barrios?.map((b) => b.id).join() ?? ''
  const encuadrar = () => {
    if (mapa && barrios?.length) mapa.fitBounds(L.latLngBounds(barrios.map((b) => [b.latitud, b.longitud])), { padding: [30, 30], maxZoom: 14 })
  }
  useEffect(() => {
    encuadrar()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `conjunto` resume a `barrios`
  }, [mapa, conjunto])

  useEffect(() => {
    const barrio = barrios?.find((b) => b.id === seleccionado)
    if (!mapa || !barrio) return
    const zoom = Math.max(mapa.getZoom(), 15)
    // La ficha cubre la derecha del mapa: el barrio se centra en la parte que queda visible.
    const tapado = mapa.getSize().x > 600 ? ANCHO_FICHA / 2 : 0
    mapa.flyTo(mapa.unproject(mapa.project([barrio.latitud, barrio.longitud], zoom).add([tapado, 0]), zoom), zoom, { duration: 0.9 })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- vuela al elegir, no en cada recarga de datos
  }, [mapa, seleccionado])

  useEffect(() => {
    if (!mapa || !barrios || !visibles.calor) return
    const radio = radioEnPixeles(mapa)
    const capa = new HeatLayer(
      barrios.map((b) => [b.latitud, b.longitud, b.peso]),
      // maxZoom 0: la intensidad de un barrio no depende del nivel de zoom.
      { radius: radio, blur: radio * 0.7, max: 1, maxZoom: 0, minOpacity: 0.12, gradient: Object.fromEntries(ESCALA), pane: 'calor' },
    )
    const ajustar = () => {
      const nuevo = radioEnPixeles(mapa)
      capa.setOptions({ radius: nuevo, blur: nuevo * 0.7 })
    }
    // Los tipos de leaflet.heat son de Leaflet 2; en ejecución también extiende L.Layer de la 1.9.
    const comoCapa = capa as unknown as L.Layer
    mapa.addLayer(comoCapa)
    mapa.on('zoomend', ajustar)
    return () => {
      mapa.off('zoomend', ajustar)
      mapa.removeLayer(comoCapa)
    }
  }, [mapa, barrios, visibles.calor])

  useEffect(() => {
    if (!mapa || !datos || !visibles.barrios) return
    const capa = L.layerGroup().addTo(mapa)
    for (const b of datos.barrios) {
      const { nombre, color } = CUADRANTES[b.cuadrante_matriz_2x2]
      const elegido = b.id === seleccionado
      if (elegido) L.circle([b.latitud, b.longitud], { radius: b.radio_metros, color, weight: 2, fillOpacity: 0.08, interactive: false }).addTo(capa)
      L.circleMarker([b.latitud, b.longitud], {
        radius: 6 + 8 * Math.sqrt(b.peso),
        color: elegido ? '#0F172A' : '#FFFFFF',
        weight: elegido ? 3 : 2,
        fillColor: color,
        fillOpacity: 0.88,
      })
        .bindTooltip(
          `<b>${escapar(b.nombre_barrio)}</b> · ${escapar(b.agencia)}<br>${nombre}<br>${CAPAS[datos.capa]}: <b>${valorDeCapa(datos.capa, b.valor_capa)}</b>`,
        )
        .on('click', () => elegir.current(b.id))
        .addTo(capa)
    }
    return () => void capa.remove()
  }, [mapa, datos, visibles.barrios, seleccionado])

  useEffect(() => {
    if (!mapa || !datos || !visibles.agencias) return
    const capa = L.layerGroup(
      datos.agencias.map((a) => marcadorAgencia(a).on('click', () => mapa.flyTo([a.latitud, a.longitud], 14, { duration: 0.9 }))),
    ).addTo(mapa)
    return () => void capa.remove()
  }, [mapa, datos, visibles.agencias])

  useEffect(() => {
    if (!mapa || !datos || !visibles.prospectos) return
    const capa = L.layerGroup(
      datos.potenciales_socios.map((p) =>
        L.marker([p.latitud, p.longitud], { icon: iconoProspecto, alt: `Potencial socio: ${p.nombre_negocio || p.nombre_completo}` })
          .bindTooltip(tooltipProspecto(p))
          .on('click', () => elegir.current(p.barrio_id)),
      ),
    ).addTo(mapa)
    return () => void capa.remove()
  }, [mapa, datos, visibles.prospectos])

  useEffect(() => {
    if (!mapa || !visibles.oficiales) return
    const capa = new CapaOficiales(mapa)
    capaOficiales.current = capa
    return () => {
      capa.quitar()
      capaOficiales.current = null
    }
  }, [mapa, visibles.oficiales])

  useEffect(() => {
    capaOficiales.current?.actualizar(oficiales, null)
  }, [mapa, oficiales, visibles.oficiales])

  return (
    <>
      <div ref={contenedor} role="application" aria-label="Mapa de calor de barrios" className="size-full" />
      <button
        type="button"
        onClick={encuadrar}
        className="absolute top-2.5 left-14 z-[800] inline-flex h-8 items-center gap-1.5 rounded-md bg-white px-2.5 text-xs font-semibold text-noche shadow-md hover:bg-slate-100"
      >
        <Maximize className="size-3.5" /> Vista general
      </button>
    </>
  )
}
