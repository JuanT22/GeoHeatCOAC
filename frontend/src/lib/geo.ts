/** Distancia en metros sobre la esfera (igual que el backend). */
export function distanciaMetros(a: { latitud: number; longitud: number }, b: { latitud: number; longitud: number }): number {
  const rad = Math.PI / 180
  const h =
    Math.sin(((b.latitud - a.latitud) * rad) / 2) ** 2 +
    Math.cos(a.latitud * rad) * Math.cos(b.latitud * rad) * Math.sin(((b.longitud - a.longitud) * rad) / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h))
}

export const textoDistancia = (metros: number) =>
  metros < 1000 ? `${Math.round(metros)} m` : `${(metros / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} km`

export interface Lectura {
  latitud: number
  longitud: number
  velocidad_kmh: number
  /** Metros de precisión; null si la posición no viene del GPS. */
  precision: number | null
  /** Por qué se usó la posición de respaldo; null si la lectura es real. */
  respaldo: string | null
}

const ESPERA_MS = 8000

/** Lee el GPS del equipo; si falla o cae fuera de Ecuador (el API lo rechazaría) devuelve el respaldo, siempre identificado como tal. */
export function leerGps(respaldo: { latitud: number; longitud: number }): Promise<Lectura> {
  const usarRespaldo = (motivo: string): Lectura => ({
    latitud: respaldo.latitud, longitud: respaldo.longitud, velocidad_kmh: 0, precision: null, respaldo: motivo,
  })
  return new Promise((resolver) => {
    if (!('geolocation' in navigator) || !window.isSecureContext) return resolver(usarRespaldo('el navegador no da acceso al GPS sin HTTPS'))
    // El límite de getCurrentPosition no cuenta el tiempo que el aviso de permiso queda sin responder.
    const limite = setTimeout(() => resolver(usarRespaldo('el GPS no respondió')), ESPERA_MS + 2000)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        clearTimeout(limite)
        const { latitude: latitud, longitude: longitud } = coords
        const enEcuador = latitud >= -5 && latitud <= 1.5 && longitud >= -92 && longitud <= -75
        resolver(
          enEcuador
            ? { latitud, longitud, velocidad_kmh: Math.min(250, Math.max(0, (coords.speed ?? 0) * 3.6)), precision: coords.accuracy, respaldo: null }
            : usarRespaldo('el GPS ubica el equipo fuera de Ecuador'),
        )
      },
      (e) => {
        clearTimeout(limite)
        resolver(usarRespaldo(e.code === e.PERMISSION_DENIED ? 'el permiso de ubicación está denegado' : 'el equipo no tiene señal GPS'))
      },
      { enableHighAccuracy: true, timeout: ESPERA_MS, maximumAge: 10_000 },
    )
  })
}
