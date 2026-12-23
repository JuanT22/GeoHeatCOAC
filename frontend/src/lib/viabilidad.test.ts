import { describe, expect, it } from 'vitest'
import { evaluar, type Microbalance, PLAZO_REFERENCIA } from './viabilidad'

// Paridad con backend/tests/test_modelos.py (test_prospecto_semaforo_de_viabilidad): mismo prospecto base,
// mismo factor por defecto (Parametros().factor_capacidad_pago) y los mismos casos, con los códigos del backend.
const FACTOR_POR_DEFECTO = 0.7
const BASE: Microbalance = { ingresos: 1_500, gastos: 900, activos: 20_000, pasivos: 5_000, monto: 5_000 }
const CODIGO_BACKEND: Record<string, string> = {
  Viable: 'VIABLE',
  'Requiere Garantía': 'REQUIERE_GARANTIA',
  'Capacidad Ajustada': 'CAPACIDAD_AJUSTADA',
}
const codigo = (m: Partial<Microbalance>) => {
  const { dictamen } = evaluar({ ...BASE, ...m }, FACTOR_POR_DEFECTO)
  return dictamen ? CODIGO_BACKEND[dictamen.nombre] : null
}

describe('evaluar: paridad con PotencialSocio.viabilidad_crediticia', () => {
  it.each<[string, Partial<Microbalance>, string | null]>([
    ['capacidad 420 >= 1,3 × 208,33', {}, 'VIABLE'],
    ['420 < 1,3 × 333,33', { monto: 8_000 }, 'CAPACIDAD_AJUSTADA'],
    ['patrimonio 1.000 < 5.000', { activos: 6_000 }, 'REQUIERE_GARANTIA'],
    ['sin monto no se evalúa', { monto: 0 }, null],
    ['sin ingresos no se evalúa', { ingresos: 0 }, null],
  ])('%s', (_caso, cambio, esperado) => {
    expect(codigo(cambio)).toBe(esperado)
  })
})

describe('evaluar: microbalance (test_prospecto_microbalance)', () => {
  it('calcula flujo, patrimonio, capacidad y cuota de referencia', () => {
    const r = evaluar(BASE, FACTOR_POR_DEFECTO)
    expect([r.flujo, r.patrimonio]).toEqual([600, 15_000])
    expect(r.capacidad).toBeCloseTo(420, 10)
    expect(r.cuota).toBeCloseTo(5_000 / PLAZO_REFERENCIA, 10)
    expect(evaluar(BASE, 0.5).capacidad).toBe(300)
  })

  it('un flujo negativo no da capacidad y deja la cuota sin cubrir', () => {
    const r = evaluar({ ...BASE, gastos: 2_000 }, FACTOR_POR_DEFECTO)
    expect(r.flujo).toBe(-500)
    expect(r.capacidad).toBe(0)
    expect(r.dictamen?.nombre).toBe('Capacidad Ajustada')
    expect(r.dictamen?.detalle).toMatch(/no cubre/)
  })
})

describe('evaluar: límites del semáforo', () => {
  // Cuota 5.000 / 24 = 208,33; con 1,3 de cobertura hacen falta 270,83 de capacidad.
  it('capacidad igual a 1,3 cuotas ya es suficiente (la comparación es estricta)', () => {
    // Monto 2.400: cuota exacta de 100, así que hacen falta exactamente 130 de capacidad.
    const justo = { ...BASE, monto: 2_400, gastos: 1_370 }
    expect(evaluar(justo, 1).dictamen?.nombre).toBe('Viable')
    expect(evaluar({ ...justo, gastos: 1_371 }, 1).dictamen?.nombre).toBe('Capacidad Ajustada')
  })

  it('distingue la cuota no cubierta de la cuota con poco margen', () => {
    // capacidad 250: cubre 208,33 pero no 270,83.
    const r = evaluar({ ...BASE, gastos: 1_250 }, 1)
    expect(r.dictamen?.nombre).toBe('Capacidad Ajustada')
    expect(r.dictamen?.detalle).toMatch(/poco margen/)
  })

  it('patrimonio igual al monto respalda el crédito', () => {
    expect(codigo({ activos: 10_000, pasivos: 5_000 })).toBe('VIABLE')
    expect(codigo({ activos: 9_999, pasivos: 5_000 })).toBe('REQUIERE_GARANTIA')
  })

  it('asigna el tono del semáforo a cada dictamen', () => {
    const tono = (m: Partial<Microbalance>) => evaluar({ ...BASE, ...m }, FACTOR_POR_DEFECTO).dictamen?.tono
    expect([tono({}), tono({ activos: 6_000 }), tono({ monto: 8_000 })]).toEqual(['verde', 'ambar', 'rojo'])
  })
})
