import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { type RefObject, useEffect, useState } from 'react'
import { ACTIVIDADES } from '../../lib/dominio'
import { dinero, escapar, iniciales } from '../../lib/formato'
import type { Agencia, OficialVivo, Prospecto } from '../../types'

const CENTRO: L.LatLngTuple = [-4.0, -79.4]

/** Crea el mapa sobre OpenStreetMap y lo ajusta cuando su contenedor cambia de tamaño. */
export function useMapa(contenedor: RefObject<HTMLDivElement | null>) {
  const [mapa, setMapa] = useState<L.Map | null>(null)

  useEffect(() => {
    const elemento = contenedor.current!
    const nuevo = L.map(elemento, { center: CENTRO, zoom: 9, minZoom: 6 })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(nuevo)
    nuevo.createPane('calor').style.cssText = 'z-index:350;pointer-events:none'
    nuevo.on('zoomstart', () => elemento.classList.add('en-zoom'))
    nuevo.on('zoomend', () => requestAnimationFrame(() => elemento.classList.remove('en-zoom')))
    const lejania = () => elemento.classList.toggle('lejos', nuevo.getZoom() < 11)
    nuevo.on('zoomend', lejania)
    lejania()
    const observador = new ResizeObserver(() => nuevo.invalidateSize())
    observador.observe(elemento)
    setMapa(nuevo)
    return () => {
      observador.disconnect()
      nuevo.remove()
      setMapa(null)
    }
  }, [contenedor])

  return mapa
}

const SVG_AGENCIA =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2l8 5H4z"/></svg>'

const icono = (html: string, tamano: number, ancla: L.PointTuple = [tamano / 2, tamano / 2], className = '') =>
  L.divIcon({ html, className, iconSize: [tamano, tamano], iconAnchor: ancla, tooltipAnchor: [tamano / 2, 0] })

export const marcadorAgencia = (a: Agencia) =>
  L.marker([a.latitud, a.longitud], {
    icon: icono(`<div class="marca marca-agencia" style="width:28px;height:28px">${SVG_AGENCIA}</div>`, 28),
    title: a.nombre_agencia,
    alt: `Agencia ${a.nombre_agencia}`,
    zIndexOffset: 500,
  }).bindTooltip(`<b>${escapar(a.nombre_agencia)}</b><br>${escapar(a.canton)}, ${escapar(a.provincia)}`)

const pin = (tamano: number, clase = '') =>
  icono(`<div class="marca marca-prospecto ${clase}" style="width:${tamano}px;height:${tamano}px"></div>`, tamano, [tamano / 2, tamano * 1.1])
export const iconoProspecto = pin(18)
export const iconoProspectoNuevo = pin(28, 'nuevo')
export const iconoArrastrable = pin(34, 'arrastrable')

export const tooltipProspecto = (p: Prospecto) =>
  `<b>${escapar(p.nombre_negocio || p.nombre_completo)}</b><br>${ACTIVIDADES[p.actividad_economica].nombre}<br>Capacidad de pago: ${dinero(p.capacidad_pago_mensual)}/mes`

export const iconoParada = (orden: number, color: string) =>
  icono(`<div class="marca marca-parada" style="width:26px;height:26px;background:${color}">${orden}</div>`, 26)

export const iconoOficial = (o: OficialVivo, elegido: boolean) =>
  icono(
    `<div class="marca marca-oficial ${o.hoja_ruta ? 'activo' : ''} ${elegido ? 'elegido' : ''}">${escapar(iniciales(o.oficial_nombre))}</div>`,
    36, [18, 18], 'capa-oficial',
  )

export const tooltipOficial = (o: OficialVivo) =>
  `<b>${escapar(o.oficial_nombre)}</b><br>${escapar(o.agencia)} · ${escapar(o.barrio_actual || 'En tránsito')}<br>Batería ${o.bateria_porcentaje} %`

export const puntosTraza = (o: OficialVivo): L.LatLngTuple[] => o.historial.map((p) => [p.latitud, p.longitud])

/**
 * Mantiene un marcador por oficial entre sondeos: se mueve en vez de recrearse, así se ve avanzar.
 */
export class CapaOficiales {
  private readonly capa = L.layerGroup()
  private readonly marcadores = new Map<number, { marcador: L.Marker; traza: L.Polyline; firma: string }>()

  constructor(mapa: L.Map) {
    this.capa.addTo(mapa)
  }

  actualizar(oficiales: OficialVivo[], elegido: number | null, alElegir?: (id: number) => void) {
    const vigentes = new Set(oficiales.map((o) => o.id))
    for (const [id, { marcador, traza }] of this.marcadores) {
      if (vigentes.has(id)) continue
      this.capa.removeLayer(marcador).removeLayer(traza)
      this.marcadores.delete(id)
    }
    for (const o of oficiales) {
      const firma = `${o.id === elegido}|${o.hoja_ruta !== null}`
      let previo = this.marcadores.get(o.id)
      if (!previo) {
        previo = {
          traza: L.polyline([], { color: '#047857', weight: 5, opacity: 0.9, interactive: false }).addTo(this.capa),
          marcador: L.marker([o.latitud, o.longitud], { zIndexOffset: 1000, alt: `Oficial ${o.oficial_nombre}` })
            .bindTooltip('')
            .on('click', () => alElegir?.(o.id))
            .addTo(this.capa),
          firma: '',
        }
        this.marcadores.set(o.id, previo)
      }
      if (previo.firma !== firma) {
        previo.marcador.setIcon(iconoOficial(o, o.id === elegido))
        previo.firma = firma
      }
      previo.marcador.setLatLng([o.latitud, o.longitud]).setTooltipContent(tooltipOficial(o))
      previo.traza.setLatLngs(puntosTraza(o))
    }
  }

  quitar() {
    this.capa.remove()
  }
}
