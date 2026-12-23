/**
 * Semáforo orientativo de viabilidad. Los umbrales son una propuesta del equipo, por validar con la cooperativa:
 * no sustituye la evaluación de crédito ni incluye intereses.
 */
import type { Tono } from './dominio'

export const PLAZO_REFERENCIA = 24
/** Margen sobre la cuota de capital para absorber intereses e imprevistos. */
const COBERTURA_HOLGADA = 1.3

export interface Microbalance {
  ingresos: number
  gastos: number
  activos: number
  pasivos: number
  monto: number
}

export function evaluar(m: Microbalance, factor: number) {
  const flujo = m.ingresos - m.gastos
  const patrimonio = m.activos - m.pasivos
  const capacidad = Math.max(0, flujo) * factor
  const cuota = m.monto / PLAZO_REFERENCIA
  let dictamen: { nombre: string; tono: Tono; detalle: string } | null = null
  if (m.ingresos > 0 && m.monto > 0) {
    if (capacidad < cuota * COBERTURA_HOLGADA) {
      dictamen = {
        nombre: 'Capacidad Ajustada', tono: 'rojo',
        detalle: capacidad < cuota ? 'La capacidad de pago no cubre la cuota de referencia.' : 'La cuota de referencia deja poco margen para intereses e imprevistos.',
      }
    } else if (patrimonio < m.monto) {
      dictamen = { nombre: 'Requiere Garantía', tono: 'ambar', detalle: 'El flujo alcanza, pero el patrimonio no respalda el monto solicitado.' }
    } else {
      dictamen = { nombre: 'Viable', tono: 'verde', detalle: 'El flujo cubre la cuota con holgura y el patrimonio respalda el monto.' }
    }
  }
  return { flujo, patrimonio, capacidad, cuota, dictamen }
}
