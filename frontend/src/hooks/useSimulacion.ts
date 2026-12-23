import { useState } from 'react'
import { useAviso } from '../contexto/Avisos'
import { api, textoError } from '../services/api'
import type { OficialVivo, PasoSimulado } from '../types'

const MENSAJE: Record<PasoSimulado['evento'], (p: PasoSimulado) => string> = {
  EN_TRANSITO: (p) => `En camino a ${p.barrio}`,
  CHECKIN: (p) => `Check-in registrado en ${p.barrio}`,
  RUTA_COMPLETADA: (p) => `Último check-in en ${p.barrio}: ruta completada`,
  SIN_PARADAS_PENDIENTES: () => 'No quedan paradas. Reinicie el recorrido para repetirlo',
  REINICIADO: (p) => `Recorrido reiniciado desde ${p.oficial.agencia}`,
}

/** Recorrido de demostración. `alCambiarRuta` se llama cuando cambian las paradas, no en cada tramo. */
export function useSimulacion(reemplazar: (oficial: OficialVivo) => void, alCambiarRuta?: () => void) {
  const avisar = useAviso()
  const [simulando, setSimulando] = useState<'paso' | 'reinicio' | null>(null)

  const simular = async (oficialId: number, reiniciar = false) => {
    setSimulando(reiniciar ? 'reinicio' : 'paso')
    try {
      const paso = await api.post<PasoSimulado>(`/movil/simular-paso/${oficialId}`, undefined, { parametros: { reiniciar } })
      reemplazar(paso.oficial)
      if (paso.evento !== 'EN_TRANSITO') {
        avisar('exito', MENSAJE[paso.evento](paso))
        alCambiarRuta?.()
      }
    } catch (e) {
      avisar('error', textoError(e))
    } finally {
      setSimulando(null)
    }
  }
  return { simulando, simular }
}
