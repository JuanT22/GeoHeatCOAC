import {
  ChevronsLeft, ChevronsRight, ClipboardCheck, FilterX, LayoutDashboard, LogOut, type LucideIcon, Menu, MonitorSmartphone, Route, SlidersHorizontal,
  Smartphone, UploadCloud, Users, X,
} from 'lucide-react'
import { Suspense, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useFiltros } from '../contexto/Filtros'
import { useSesion } from '../contexto/Sesion'
import { ROLES } from '../lib/dominio'
import { iniciales } from '../lib/formato'
import type { Permiso } from '../types'
import { Isotipo } from './Marca'
import { Boton, BotonIcono, Cargando } from './ui'

interface Modulo {
  ruta: string
  texto: string
  titulo: string
  icono: LucideIcon
  /** Basta uno de estos permisos; sin lista, cualquier sesión. */
  permisos?: Permiso[]
  /** El módulo responde a los filtros globales de zona y agencia. */
  filtros?: ('zona' | 'agencia')[]
}

export const MODULOS: Modulo[] = [
  { ruta: '/', texto: 'Tablero ejecutivo', titulo: 'Tablero Ejecutivo y Mapa de Calor', icono: LayoutDashboard },
  { ruta: '/rutas-vivo', texto: 'Rutas y GPS en vivo', titulo: 'Seguimiento GPS en Vivo y Hojas de Ruta', icono: Route, filtros: ['zona', 'agencia'] },
  { ruta: '/simulador', texto: 'Simulador What-If', titulo: 'Simulador What-If y Brigadas Comerciales', icono: SlidersHorizontal, filtros: ['zona', 'agencia'] },
  { ruta: '/gestion', texto: 'Gestión territorial', titulo: 'Gestión Territorial y Potenciales Socios', icono: Users, filtros: ['zona', 'agencia'] },
  { ruta: '/ingesta', texto: 'Ingesta masiva', titulo: 'Ingesta Masiva CSV / Excel', icono: UploadCloud, permisos: ['ingesta:procesar'] },
  { ruta: '/supervision', texto: 'Supervisión y auditoría', titulo: 'Supervisión Metodológica y Auditoría', icono: ClipboardCheck, permisos: ['supervision:ver', 'bitacora:ver'], filtros: ['agencia'] },
]

export function Marco() {
  const { usuario, puede, salir } = useSesion()
  const { filtros, cambiar, limpiar, activos, zonas, agencias, opciones } = useFiltros()
  const { pathname } = useLocation()
  const [colapsado, setColapsado] = useState(() => localStorage.getItem('geoheat.menu') === 'colapsado')
  const [abierto, setAbierto] = useState(false)
  const modulo = MODULOS.find((m) => m.ruta === pathname)

  const alternar = () => {
    localStorage.setItem('geoheat.menu', colapsado ? 'abierto' : 'colapsado')
    setColapsado(!colapsado)
  }
  const soloIcono = colapsado ? 'lg:hidden' : ''
  const enlace = `flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${colapsado ? 'lg:justify-center lg:px-0' : ''}`

  return (
    <div className="flex min-h-dvh">
      {abierto && <div className="fixed inset-0 z-[1100] bg-noche/50 lg:hidden" onClick={() => setAbierto(false)} />}
      <aside
        className={`fixed inset-y-0 left-0 z-[1200] flex w-64 flex-col bg-noche text-slate-300 transition-[width,transform] duration-200 lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0 ${colapsado ? 'lg:w-17' : ''} ${abierto ? '' : '-translate-x-full max-lg:invisible'}`}
      >
        <div className={`flex h-16 items-center gap-3 border-b border-white/10 px-4 ${colapsado ? 'lg:justify-center lg:px-0' : ''}`}>
          <Isotipo />
          <div className={`min-w-0 flex-1 ${soloIcono}`}>
            <p className="font-titulo leading-tight font-extrabold text-white">GeoHeat COAC</p>
            <p className="truncate text-xs text-slate-400">Padre Julián Lorente</p>
          </div>
          <BotonIcono icono={X} etiqueta="Cerrar menú" className="hover:bg-white/10 hover:text-white lg:hidden" onClick={() => setAbierto(false)} />
        </div>

        <nav aria-label="Módulos" className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
          {MODULOS.filter((m) => !m.permisos || m.permisos.some(puede)).map(({ ruta, texto, icono: Icono }) => (
            <NavLink
              key={ruta}
              to={ruta}
              end
              title={colapsado ? texto : undefined}
              onClick={() => setAbierto(false)}
              className={({ isActive }) => `${enlace} ${isActive ? 'bg-marino text-white shadow-sm ring-1 ring-white/10' : 'hover:bg-white/5 hover:text-white'}`}
            >
              <Icono className="size-5 shrink-0" />
              <span className={soloIcono}>{texto}</span>
            </NavLink>
          ))}
          <Link to="/demo-dual" title={colapsado ? 'Modo Demo en Vivo (Supervisor + Móvil)' : undefined} className={`${enlace} mt-auto h-auto min-h-10 py-1.5 hover:bg-white/5 hover:text-white`}>
            <MonitorSmartphone className="size-5 shrink-0" />
            <span className={soloIcono}>Modo Demo en Vivo (Supervisor + Móvil)</span>
          </Link>
          <a href="/movil" target="_blank" rel="noopener" title={colapsado ? 'App móvil de campo' : undefined} className={`${enlace} hover:bg-white/5 hover:text-white`}>
            <Smartphone className="size-5 shrink-0" />
            <span className={soloIcono}>App móvil de campo</span>
          </a>
        </nav>

        <button type="button" onClick={alternar} aria-label={colapsado ? 'Expandir menú' : 'Colapsar menú'} className="hidden h-11 items-center justify-center gap-2 border-t border-white/10 text-sm text-slate-400 hover:text-white lg:flex">
          {colapsado ? <ChevronsRight className="size-5" /> : <><ChevronsLeft className="size-5" /> Colapsar</>}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-[1000] flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-white/95 px-4 py-2 backdrop-blur lg:px-6">
          <BotonIcono icono={Menu} etiqueta="Abrir menú" className="lg:hidden" onClick={() => setAbierto(true)} />
          <h1 className="min-w-0 flex-1 text-base font-extrabold text-noche lg:text-lg">{modulo?.titulo ?? 'GeoHeat COAC'}</h1>

          <div className="flex flex-wrap items-center gap-2 max-md:order-last max-md:w-full">
            {modulo?.filtros?.includes('zona') && (
              <select
                aria-label="Zona comercial"
                className="control w-auto max-w-44"
                value={filtros.zona_id ?? ''}
                onChange={(e) => cambiar({ zona_id: Number(e.target.value) || null })}
              >
                <option value="">Todas las zonas</option>
                {zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre_zona}</option>)}
              </select>
            )}
            {modulo?.filtros?.includes('agencia') && (
              <select
                aria-label="Agencia"
                className="control w-auto max-w-44"
                value={filtros.agencia_id ?? ''}
                onChange={(e) => cambiar({ agencia_id: Number(e.target.value) || null })}
              >
                <option value="">Todas las agencias</option>
                {(modulo.filtros.includes('zona') ? opciones.agencias : agencias).map((a) => <option key={a.id} value={a.id}>{a.nombre_agencia}</option>)}
              </select>
            )}
            {activos > 0 && (
              <Boton variante="texto" icono={FilterX} onClick={limpiar}>
                Limpiar {activos} {activos === 1 ? 'filtro' : 'filtros'}
              </Boton>
            )}
          </div>

          {usuario && (
            <div className="flex items-center gap-2.5 border-slate-200 md:border-l md:pl-4">
              <span className="grid size-9 place-items-center rounded-full bg-marino text-xs font-bold text-white">{iniciales(usuario.nombre_completo)}</span>
              <div className="hidden leading-tight sm:block">
                <p className="text-sm font-semibold text-noche">{usuario.nombre_completo}</p>
                <p className="text-xs text-slate-500">{ROLES[usuario.rol]}{usuario.agencia && ` · ${usuario.agencia}`}</p>
              </div>
              <BotonIcono icono={LogOut} etiqueta="Cerrar sesión" onClick={salir} />
            </div>
          )}
        </header>
        <main className="flex min-w-0 flex-1 flex-col gap-4 p-4 lg:p-6">
          <Suspense fallback={<Cargando />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
