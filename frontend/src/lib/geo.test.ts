import { afterEach, describe, expect, it, vi } from 'vitest'
import { distanciaMetros, leerGps, textoDistancia } from './geo'

const LOJA = { latitud: -3.99313, longitud: -79.20422 }
const CATAMAYO = { latitud: -3.98662, longitud: -79.35765 }
const RESPALDO = { latitud: -3.99, longitud: -79.2 }

describe('distanciaMetros', () => {
  // Referencias calculadas con backend/app/geodesia.haversine_km. El backend usa un radio de 6.371,0088 km y el
  // frontend 6.371.000 m: la diferencia relativa es ~1,4e-6 (0,02 m en 17 km), por eso la tolerancia de 1e-5.
  const cercano = (calculado: number, referencia: number) => Math.abs(calculado - referencia) / referencia
  it('coincide con el backend entre Loja y Catamayo', () => {
    expect(cercano(distanciaMetros(LOJA, CATAMAYO), 17_034.6996396654)).toBeLessThan(1e-5)
  })

  it('un grado de latitud mide unos 111,2 km', () => {
    const d = distanciaMetros({ latitud: 0, longitud: -79 }, { latitud: 1, longitud: -79 })
    expect(cercano(d, 111_195.0802335329)).toBeLessThan(1e-5)
  })

  it('es cero en el mismo punto y simétrica', () => {
    expect(distanciaMetros(LOJA, LOJA)).toBe(0)
    expect(distanciaMetros(LOJA, CATAMAYO)).toBeCloseTo(distanciaMetros(CATAMAYO, LOJA), 9)
  })
})

describe('textoDistancia', () => {
  it.each([
    [0, '0 m'],
    [42.4, '42 m'],
    [999.4, '999 m'],
    [1_000, '1 km'],
    [12_345, '12,3 km'],
    [17_034.7, '17 km'],
  ])('%d m → %s', (metros, texto) => {
    expect(textoDistancia(metros)).toBe(texto)
  })
})

// Sin jsdom: navigator.geolocation y window se simulan con stubGlobal.
type Exito = (posicion: { coords: Partial<GeolocationCoordinates> }) => void
type Fallo = (error: { code: number; PERMISSION_DENIED: number }) => void

function simularGps(responder: (exito: Exito, fallo: Fallo) => void, seguro = true) {
  vi.stubGlobal('window', { isSecureContext: seguro })
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: responder } })
}
const posicion = (latitude: number, longitude: number, speed: number | null = null) =>
  (exito: Exito) => exito({ coords: { latitude, longitude, speed, accuracy: 12 } })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('leerGps', () => {
  it('devuelve la lectura real dentro de Ecuador', async () => {
    simularGps(posicion(LOJA.latitud, LOJA.longitud, 5))
    expect(await leerGps(RESPALDO)).toEqual({ ...LOJA, velocidad_kmh: 18, precision: 12, respaldo: null })
  })

  it.each([
    ['Lima (Perú)', -12.0464, -77.0428],
    ['Bogotá (Colombia)', 4.711, -74.0721],
    ['Madrid', 40.4168, -3.7038],
    ['0, 0 (lectura vacía)', 0, 0],
  ])('usa el respaldo si el GPS ubica el equipo en %s', async (_lugar, lat, lng) => {
    simularGps(posicion(lat, lng))
    expect(await leerGps(RESPALDO)).toEqual({
      ...RESPALDO, velocidad_kmh: 0, precision: null, respaldo: 'el GPS ubica el equipo fuera de Ecuador',
    })
  })

  it('acepta los bordes del rango que valida el API (latitud −5 a 1,5; longitud −92 a −75)', async () => {
    for (const [lat, lng] of [[-5, -92], [1.5, -75]]) {
      simularGps(posicion(lat, lng))
      expect((await leerGps(RESPALDO)).respaldo).toBeNull()
    }
    simularGps(posicion(-5.0001, -79))
    expect((await leerGps(RESPALDO)).respaldo).not.toBeNull()
  })

  it('limita la velocidad a 0–250 km/h', async () => {
    simularGps(posicion(LOJA.latitud, LOJA.longitud, 100))
    expect((await leerGps(RESPALDO)).velocidad_kmh).toBe(250)
    simularGps(posicion(LOJA.latitud, LOJA.longitud, -3))
    expect((await leerGps(RESPALDO)).velocidad_kmh).toBe(0)
  })

  it('explica el permiso denegado y la falta de señal', async () => {
    simularGps((_exito, fallo) => fallo({ code: 1, PERMISSION_DENIED: 1 }))
    expect((await leerGps(RESPALDO)).respaldo).toBe('el permiso de ubicación está denegado')
    simularGps((_exito, fallo) => fallo({ code: 2, PERMISSION_DENIED: 1 }))
    expect((await leerGps(RESPALDO)).respaldo).toBe('el equipo no tiene señal GPS')
  })

  it('sin HTTPS no consulta el GPS', async () => {
    const consulta = vi.fn()
    simularGps(consulta, false)
    expect((await leerGps(RESPALDO)).respaldo).toBe('el navegador no da acceso al GPS sin HTTPS')
    expect(consulta).not.toHaveBeenCalled()
  })

  it('si el GPS no responde, usa el respaldo a los 10 s', async () => {
    vi.useFakeTimers()
    simularGps(() => {})
    const lectura = leerGps(RESPALDO)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await lectura).toEqual({ ...RESPALDO, velocidad_kmh: 0, precision: null, respaldo: 'el GPS no respondió' })
  })
})
