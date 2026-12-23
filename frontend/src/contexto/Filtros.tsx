import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react'
import { useConsulta } from '../hooks/useConsulta'
import type { Actividad, Agencia, Barrio, Cuadrante, Ruta, Zona } from '../types'

export interface Filtros {
  zona_id: number | null
  agencia_id: number | null
  canton: string | null
  parroquia: string | null
  barrio_id: number | null
  cuadrante: Cuadrante | null
  actividad_economica: Actividad | null
  oficial_credito: string | null
}

const VACIO: Filtros = {
  zona_id: null, agencia_id: null, canton: null, parroquia: null, barrio_id: null,
  cuadrante: null, actividad_economica: null, oficial_credito: null,
}
const NIVELES = ['zona_id', 'agencia_id', 'canton', 'parroquia', 'barrio_id'] as const

interface Valor {
  filtros: Filtros
  activos: number
  cambiar: (parcial: Partial<Filtros>) => void
  limpiar: () => void
  zonas: Zona[]
  agencias: Agencia[]
  barrios: Barrio[]
  rutas: Ruta[]
  /** Opciones coherentes con los niveles territoriales superiores ya elegidos. */
  opciones: { agencias: Agencia[]; cantones: string[]; parroquias: string[]; barrios: Barrio[]; oficiales: string[] }
  recargarCatalogos: () => void
}

const Contexto = createContext<Valor | null>(null)

export function useFiltros(): Valor {
  const valor = useContext(Contexto)
  if (!valor) throw new Error('useFiltros requiere ProveedorFiltros')
  return valor
}

export const unicos = (valores: string[]) => [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))

const SIN_DATOS: never[] = []

export function ProveedorFiltros({ children }: { children: ReactNode }) {
  const [filtros, setFiltros] = useState<Filtros>(VACIO)
  const consultaZonas = useConsulta<Zona[]>('/zonas')
  const consultaAgencias = useConsulta<Agencia[]>('/agencias')
  const consultaBarrios = useConsulta<Barrio[]>('/barrios')
  const consultaRutas = useConsulta<Ruta[]>('/rutas')
  const zonas = consultaZonas.datos ?? SIN_DATOS
  const agencias = consultaAgencias.datos ?? SIN_DATOS
  const barrios = consultaBarrios.datos ?? SIN_DATOS
  const rutas = consultaRutas.datos ?? SIN_DATOS

  const opciones = useMemo(() => {
    const enZona = agencias.filter((a) => filtros.zona_id === null || a.zona_id === filtros.zona_id)
    const ids = new Set(enZona.filter((a) => filtros.agencia_id === null || a.id === filtros.agencia_id).map((a) => a.id))
    const enAgencia = barrios.filter((b) => ids.has(b.agencia_id))
    const enCanton = enAgencia.filter((b) => filtros.canton === null || b.canton === filtros.canton)
    const enParroquia = enCanton.filter((b) => filtros.parroquia === null || b.parroquia === filtros.parroquia)
    return {
      agencias: enZona,
      cantones: unicos(enAgencia.map((b) => b.canton)),
      parroquias: unicos(enCanton.map((b) => b.parroquia)),
      barrios: [...enParroquia].sort((a, b) => a.nombre_barrio.localeCompare(b.nombre_barrio, 'es')),
      oficiales: unicos(rutas.map((r) => r.oficial_credito)),
    }
  }, [agencias, barrios, rutas, filtros])

  const cambiar = useCallback((parcial: Partial<Filtros>) => {
    setFiltros((previo) => {
      const nuevo = { ...previo, ...parcial }
      // Al cambiar un nivel territorial se sueltan los inferiores: evita combinaciones imposibles.
      const primero = NIVELES.findIndex((n) => n in parcial && parcial[n] !== previo[n])
      if (primero >= 0) for (const nivel of NIVELES.slice(primero + 1)) if (!(nivel in parcial)) nuevo[nivel] = null
      return nuevo
    })
  }, [])

  const recargas = [consultaAgencias.recargar, consultaBarrios.recargar, consultaRutas.recargar]
  // eslint-disable-next-line react-hooks/exhaustive-deps -- las tres funciones son estables
  const recargarCatalogos = useCallback(() => recargas.forEach((recargar) => recargar()), recargas)

  const valor = {
    filtros, cambiar, zonas, agencias, barrios, rutas, opciones, recargarCatalogos,
    activos: Object.values(filtros).filter((v) => v !== null).length,
    limpiar: () => setFiltros(VACIO),
  }
  return <Contexto value={valor}>{children}</Contexto>
}
