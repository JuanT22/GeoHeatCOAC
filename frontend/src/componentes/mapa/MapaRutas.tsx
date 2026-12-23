import * as L from 'leaflet'
import { LocateFixed } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { CUADRANTES, ESTADOS_VISITA, GESTIONES } from '../../lib/dominio'
import { escapar } from '../../lib/formato'
import type { Agencia, BarrioMapa, OficialVivo, Prospecto, Ruta } from '../../types'
import { CapaOficiales, iconoParada, iconoProspecto, iconoProspectoNuevo, marcadorAgencia, tooltipProspecto, useMapa } from './base'

/** Oficiales en vivo y la hoja de ruta elegida. `planificado` es el trazado vial; sin él se unen las paradas en línea recta. */
export function MapaRutas({ oficiales, elegido, alElegir, ruta, planificado, agencia, barrios, prospectos, centrarEnOficial = false }: {
  oficiales: OficialVivo[]
  elegido: number | null
  alElegir: (id: number) => void
  ruta: Ruta | null
  planificado: [number, number][] | null
  agencia: Agencia | undefined
  /** Barrios coloreados por cuadrante, debajo de las paradas. */
  barrios?: BarrioMapa[]
  /** Los que aparecen después de la primera carga se resaltan. */
  prospectos?: Prospecto[] | null
  /** App de campo: el mapa sigue al oficial en vez de encuadrar la ruta. */
  centrarEnOficial?: boolean
}) {
  const contenedor = useRef<HTMLDivElement>(null)
  const mapa = useMapa(contenedor)
  const capaOficiales = useRef<CapaOficiales | null>(null)
  const alElegirRef = useRef(alElegir)
  alElegirRef.current = alElegir

  useEffect(() => {
    if (!mapa) return
    const capa = new CapaOficiales(mapa)
    capaOficiales.current = capa
    return () => capa.quitar()
  }, [mapa])

  useEffect(() => {
    capaOficiales.current?.actualizar(oficiales, elegido, (id) => alElegirRef.current(id))
  }, [mapa, oficiales, elegido])

  // El sondeo crea objetos nuevos cada 3 s: solo se redibuja si cambió el contenido.
  const firmaRuta = JSON.stringify([ruta?.paradas.map((p) => [p.id, p.estado_visita]), planificado, agencia?.id])
  useEffect(() => {
    if (!mapa || !ruta) return
    const capa = L.layerGroup().addTo(mapa)
    const paradas = ruta.paradas.map((p): L.LatLngTuple => [p.latitud, p.longitud])
    const inicio: L.LatLngTuple[] = agencia ? [[agencia.latitud, agencia.longitud]] : []
    const linea = planificado?.length ? planificado : [...inicio, ...paradas]
    L.polyline(linea, { color: '#1B365D', weight: 4, opacity: 0.6, dashArray: '2 9', interactive: false }).addTo(capa).bringToBack()
    if (agencia) marcadorAgencia(agencia).addTo(capa)
    for (const p of ruta.paradas) {
      const { nombre, color } = ESTADOS_VISITA[p.estado_visita]
      L.circle([p.latitud, p.longitud], { radius: p.radio_metros, color, weight: 1, fillOpacity: 0.07, interactive: false }).addTo(capa)
      L.marker([p.latitud, p.longitud], { icon: iconoParada(p.orden_secuencial, color), zIndexOffset: 400, alt: `Parada ${p.orden_secuencial}: ${p.nombre_barrio}` })
        .bindTooltip(`<b>${p.orden_secuencial}. ${escapar(p.nombre_barrio)}</b><br>${GESTIONES[p.tipo_gestion]} · ${nombre}`)
        .addTo(capa)
    }
    return () => void capa.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `firmaRuta` resume ruta, trazado y agencia
  }, [mapa, firmaRuta])

  const idRuta = ruta?.id
  useEffect(() => {
    if (!mapa || centrarEnOficial || !ruta?.paradas.length) return
    const puntos = ruta.paradas.map((p): L.LatLngTuple => [p.latitud, p.longitud])
    if (agencia) puntos.push([agencia.latitud, agencia.longitud])
    mapa.invalidateSize({ animate: false })
    // Sin animación: la agencia llega después que la ruta y un segundo encuadre se perdería a mitad del primero.
    mapa.options.zoomSnap = 0.5 // medio nivel: en pantallas bajas la ruta aprovecha mejor el alto
    mapa.fitBounds(L.latLngBounds(puntos), { padding: [28, 28], maxZoom: 15, animate: false })
    mapa.options.zoomSnap = 1
    // eslint-disable-next-line react-hooks/exhaustive-deps -- encuadra al cambiar de ruta, no en cada sondeo
  }, [mapa, idRuta, agencia?.id])

  const propio = oficiales.find((o) => o.id === elegido)
  const centrar = () => {
    if (mapa && propio) mapa.setView([propio.latitud, propio.longitud], Math.max(mapa.getZoom(), 14))
  }
  useEffect(() => {
    if (centrarEnOficial) centrar()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- al abrir y al cambiar de oficial
  }, [mapa, propio?.id])
  useEffect(() => {
    if (mapa && centrarEnOficial && propio) mapa.panInside([propio.latitud, propio.longitud], { padding: [70, 70] })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando el oficial se mueve
  }, [mapa, propio?.latitud, propio?.longitud])

  useEffect(() => {
    if (!mapa || !barrios) return
    const capa = L.layerGroup(
      barrios.map((b) =>
        L.circleMarker([b.latitud, b.longitud], { radius: 9, color: '#FFFFFF', weight: 2, fillColor: CUADRANTES[b.cuadrante_matriz_2x2].color, fillOpacity: 0.85 }).bindTooltip(
          `<b>${escapar(b.nombre_barrio)}</b><br>${CUADRANTES[b.cuadrante_matriz_2x2].nombre}<br>${b.total_potenciales_socios} potenciales socios`,
        ),
      ),
    ).addTo(mapa)
    return () => void capa.remove()
  }, [mapa, barrios])

  const conocidos = useRef<{ agencia?: number; ids: Set<number> } | null>(null)
  const firmaProspectos = prospectos?.map((p) => p.id).join() ?? null
  useEffect(() => {
    if (!mapa || !prospectos) return
    if (conocidos.current?.agencia !== agencia?.id) conocidos.current = null
    conocidos.current ??= { agencia: agencia?.id, ids: new Set(prospectos.map((p) => p.id)) }
    const { ids } = conocidos.current
    const capa = L.layerGroup().addTo(mapa)
    for (const p of prospectos) {
      const reciente = !ids.has(p.id)
      L.marker([p.latitud, p.longitud], { icon: reciente ? iconoProspectoNuevo : iconoProspecto, zIndexOffset: reciente ? 2000 : 0, alt: `Potencial socio: ${p.nombre_negocio || p.nombre_completo}` })
        .bindTooltip(tooltipProspecto(p))
        .addTo(capa)
    }
    const ultimo = prospectos.filter((p) => !ids.has(p.id)).sort((a, b) => b.id - a.id)[0]
    if (ultimo) mapa.panInside([ultimo.latitud, ultimo.longitud], { padding: [60, 60] })
    return () => void capa.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `firmaProspectos` resume a `prospectos`
  }, [mapa, firmaProspectos, agencia?.id])

  return (
    <>
      <div ref={contenedor} role="application" aria-label="Mapa de seguimiento GPS" className="size-full" />
      {centrarEnOficial && (
        <button type="button" aria-label="Centrar en mi ubicación" onClick={centrar} className="absolute right-3 bottom-8 z-[800] grid size-12 place-items-center rounded-full bg-white text-marino shadow-lg">
          <LocateFixed className="size-6" />
        </button>
      )}
    </>
  )
}
