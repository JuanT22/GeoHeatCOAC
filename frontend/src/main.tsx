import '@fontsource-variable/inter'
import '@fontsource-variable/plus-jakarta-sans'
import './index.css'
import { type ComponentType, lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Marco, MODULOS } from './componentes/Marco'
import { Cargando, MensajeError } from './componentes/ui'
import { ProveedorAvisos } from './contexto/Avisos'
import { ProveedorFiltros } from './contexto/Filtros'
import { ProveedorSesion, useSesion } from './contexto/Sesion'
import { Login } from './paginas/Login'

const Movil = lazy(() => import('./paginas/Movil'))
const DemoDual = lazy(() => import('./paginas/DemoDual'))

const PAGINAS: Record<string, ComponentType> = {
  '/': lazy(() => import('./paginas/Tablero')),
  '/rutas-vivo': lazy(() => import('./paginas/RutasVivo')),
  '/simulador': lazy(() => import('./paginas/Simulador')),
  '/gestion': lazy(() => import('./paginas/Gestion')),
  '/ingesta': lazy(() => import('./paginas/Ingesta')),
  '/supervision': lazy(() => import('./paginas/Supervision')),
}

function Privado() {
  const { usuario, cargando } = useSesion()
  const ubicacion = useLocation()
  if (cargando) return <Cargando texto="Recuperando la sesión…" />
  if (!usuario) return <Navigate to="/login" replace state={{ desde: ubicacion.pathname }} />
  // `key`: al cambiar de usuario los filtros y datos del anterior no sobreviven.
  return (
    <ProveedorFiltros key={usuario.id}>
      <Marco />
    </ProveedorFiltros>
  )
}

function Pagina({ ruta }: { ruta: string }) {
  const { puede } = useSesion()
  const permisos = MODULOS.find((m) => m.ruta === ruta)?.permisos
  const Contenido = PAGINAS[ruta]
  return !permisos || permisos.some(puede) ? <Contenido /> : <MensajeError texto="Su rol no tiene acceso a este módulo." />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ProveedorAvisos>
      <ProveedorSesion>
        <BrowserRouter>
          <Suspense fallback={<Cargando />}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/movil" element={<Movil />} />
              <Route path="/demo-dual" element={<DemoDual />} />
              <Route element={<Privado />}>
                {MODULOS.map(({ ruta }) => <Route key={ruta} path={ruta} element={<Pagina ruta={ruta} />} />)}
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </ProveedorSesion>
    </ProveedorAvisos>
  </StrictMode>,
)
