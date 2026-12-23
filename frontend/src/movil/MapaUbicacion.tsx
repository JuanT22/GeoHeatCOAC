import * as L from 'leaflet'
import { useEffect, useRef } from 'react'
import { iconoArrastrable, useMapa } from '../componentes/mapa/base'

export interface Posicion { latitud: number; longitud: number }

/** Mini-mapa para fijar el punto: se toca o se arrastra el pin cuando el GPS falla (CU-002, flujo 4a). */
export function MapaUbicacion({ posicion, centro, alMover }: { posicion: Posicion | null; centro: Posicion; alMover: (p: Posicion) => void }) {
  const contenedor = useRef<HTMLDivElement>(null)
  const mapa = useMapa(contenedor)
  const marcador = useRef<L.Marker | null>(null)
  const mover = useRef(alMover)
  mover.current = alMover

  useEffect(() => {
    if (!mapa) return
    const fijar = ({ lat, lng }: L.LatLng) => mover.current({ latitud: Number(lat.toFixed(6)), longitud: Number(lng.toFixed(6)) })
    mapa.setView([centro.latitud, centro.longitud], 15)
    mapa.on('click', (e) => fijar(e.latlng))
    const pin = L.marker([centro.latitud, centro.longitud], { icon: iconoArrastrable, draggable: true, alt: 'Ubicación del prospecto' })
    pin.on('dragend', () => fijar(pin.getLatLng()))
    marcador.current = pin
    return () => void pin.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `centro` es solo el encuadre inicial
  }, [mapa])

  useEffect(() => {
    if (!mapa || !marcador.current || !posicion) return
    const punto: L.LatLngTuple = [posicion.latitud, posicion.longitud]
    marcador.current.setLatLng(punto).addTo(mapa)
    if (!mapa.getBounds().pad(-0.15).contains(punto)) mapa.setView(punto, Math.max(mapa.getZoom(), 15))
  }, [mapa, posicion])

  return <div ref={contenedor} role="application" aria-label="Mapa para ubicar al prospecto" className="size-full" />
}
