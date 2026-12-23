import { BatteryFull, BatteryLow, BatteryMedium, MapPinned, Navigation, Route, Store, User, WifiOff } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { MapaRutas } from '../componentes/mapa/MapaRutas'
import { Boton, Cargando, MensajeError, Vacio } from '../componentes/ui'
import { useSesion } from '../contexto/Sesion'
import { useConsulta } from '../hooks/useConsulta'
import { useEnVivo } from '../hooks/useEnVivo'
import { EMBEBIDA } from '../lib/entorno'
import { CUADRANTES, ORDEN_CUADRANTES, ROLES } from '../lib/dominio'
import type { Agencia, BarrioMapa, OficialVivo, Parametro, Perfil, Prospecto, RespuestaMapa } from '../types'
import { Acceso } from './Acceso'
import { BarraRural } from './BarraRural'
import { type Cola, useCola } from './cola'
import { MiRuta } from './MiRuta'
import { PerfilMovil } from './PerfilMovil'
import { type Borrador, Prospectar, SIN_BORRADOR } from './Prospectar'

/** Datos que comparten las cuatro pestañas. */
export interface Campo {
  oficial: OficialVivo
  oficiales: OficialVivo[]
  agencia: Agencia | undefined
  barrios: BarrioMapa[]
  prospectos: Prospecto[]
  factorCapacidad: number
  cola: Cola
  rural: boolean
  recargar: () => void
  reemplazar: (oficial: OficialVivo) => void
}

const PESTANAS = [
  { id: 'ruta', texto: 'Mi Ruta', icono: Route },
  { id: 'prospectar', texto: 'Prospectar', icono: Store },
  { id: 'mapa', texto: 'Mapa Campo', icono: MapPinned },
  { id: 'perfil', texto: 'Perfil', icono: User },
] as const
export type PestanaMovil = (typeof PESTANAS)[number]['id']

/** Barra de estado del teléfono dibujado en escritorio; un celular real ya tiene la suya. */
function BarraEstado({ oficial, sinConexion }: { oficial?: OficialVivo; sinConexion?: boolean }) {
  const [ahora, setAhora] = useState(() => new Date())
  useEffect(() => {
    const reloj = setInterval(() => setAhora(new Date()), 10_000)
    return () => clearInterval(reloj)
  }, [])
  if (!EMBEBIDA) return <div className="bg-noche pt-[env(safe-area-inset-top)]" />
  const bateria = oficial?.bateria_porcentaje
  const Bateria = bateria === undefined || bateria > 70 ? BatteryFull : bateria > 25 ? BatteryMedium : BatteryLow
  return (
    <div className="flex h-10 shrink-0 items-center justify-between bg-noche px-7 text-xs font-semibold text-white">
      <span>{ahora.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
      <span className="flex items-center gap-1.5">
        {sinConexion ? <WifiOff aria-label="Sin conexión" className="size-3.5 text-red-400" /> : oficial && <Navigation aria-label="GPS activo" className="size-3.5 fill-emerald-400 text-emerald-400" />}
        {bateria !== undefined && `${bateria} %`}
        <Bateria aria-label="Batería" className="size-4" />
      </span>
    </div>
  )
}

function Sesion({ usuario }: { usuario: Perfil }) {
  const { puede, salir } = useSesion()
  const opera = puede('campo:operar')
  // Modo Rural: la app deja de hablar con el servidor y trabaja con lo último que leyó.
  const [rural, setRural] = useState(false)
  const cola = useCola(usuario.id, rural)
  const { oficiales, error: errorRed, actualizado, reemplazar, recargar: releerRecorrido } = useEnVivo(opera && !rural)
  const error = rural ? null : errorRed
  const [eleccion, setEleccion] = useState<number | null>(null)
  const [pestana, setPestana] = useState<PestanaMovil>('ruta')
  // El borrador vive aquí: cambiar de pestaña no debe perder lo digitado.
  const [borrador, setBorrador] = useState<Borrador>(SIN_BORRADOR)

  // Un oficial solo opera su recorrido; el Administrador BI puede elegir cualquiera.
  const oficial = usuario.oficial_id ? oficiales.find((o) => o.id === usuario.oficial_id) : (oficiales.find((o) => o.id === eleccion) ?? oficiales[0])
  const territorio = useConsulta<RespuestaMapa>(oficial && !rural ? '/mapa/calor' : null, { agencia_id: oficial?.agencia_id }, 15_000)
  const { datos: parametros } = useConsulta<Parametro[]>('/parametros')
  const elegir = useCallback((id: number) => {
    setEleccion(id)
    setBorrador(SIN_BORRADOR)
  }, [])

  const datos = territorio.datos
  // Estable entre renders: MapaRutas redibuja los barrios cuando cambia el arreglo.
  const barrios = useMemo(() => datos?.barrios.filter((b) => b.agencia_id === oficial?.agencia_id) ?? [], [datos, oficial?.agencia_id])
  const campo: Campo | null = oficial
    ? {
        oficial,
        oficiales,
        agencia: datos?.agencias.find((a) => a.id === oficial.agencia_id),
        barrios,
        prospectos: datos?.potenciales_socios ?? [],
        factorCapacidad: parametros?.find((p) => p.clave_parametro === 'factor_capacidad_pago')?.valor_numerico ?? 0.7,
        cola,
        rural,
        recargar: territorio.recargar,
        reemplazar,
      }
    : null

  if (!opera) {
    return (
      <>
        <BarraEstado />
        <div className="m-auto p-6 text-center">
          <Vacio texto={`La app de campo es para oficiales de crédito. Su rol es ${ROLES[usuario.rol]}.`} />
          <Boton variante="primario" className="h-12 w-full" onClick={salir}>Ingresar con otra cuenta</Boton>
        </div>
      </>
    )
  }
  if (!campo) {
    return (
      <>
        <BarraEstado sinConexion={error !== null} />
        <div className="m-auto p-6">
          {error ? <MensajeError texto={`${error}. Se reintenta cada 3 segundos.`} /> : !actualizado ? <Cargando texto="Sincronizando con la agencia…" /> : (
            <><Vacio texto="Su usuario no tiene un recorrido GPS asignado. Solicítelo al Administrador BI." /><Boton className="h-12 w-full" onClick={salir}>Cerrar sesión</Boton></>
          )}
        </div>
      </>
    )
  }

  const ruta = campo.oficial.hoja_ruta
  return (
    <>
      <BarraEstado oficial={campo.oficial} sinConexion={rural || error !== null} />
      <BarraRural rural={rural} cambiar={setRural} cola={cola} alSincronizar={() => { releerRecorrido(); territorio.recargar() }} />
      {error && <p role="status" className="bg-red-700 px-4 py-1.5 text-center text-xs font-semibold text-white">Sin conexión: lo que registre se guardará en el teléfono</p>}
      <main key={pestana} className={`min-h-0 flex-1 ${pestana === 'mapa' ? 'relative' : 'overflow-y-auto overscroll-contain'}`}>
        {pestana === 'ruta' && <MiRuta campo={campo} />}
        {pestana === 'prospectar' && <Prospectar campo={campo} borrador={borrador} setBorrador={setBorrador} verMapa={() => setPestana('mapa')} />}
        {pestana === 'mapa' && (
          <>
            <MapaRutas
              centrarEnOficial
              oficiales={[campo.oficial]}
              elegido={campo.oficial.id}
              alElegir={() => {}}
              ruta={ruta}
              planificado={campo.oficial.trazado_planificado}
              agencia={campo.agencia}
              barrios={campo.barrios}
              prospectos={datos ? campo.prospectos : null}
            />
            <div className="absolute top-3 right-3 left-14 z-[800] rounded-xl bg-white/95 px-3 py-2 text-xs shadow-md">
              <p className="font-bold text-noche">{campo.prospectos.length} prospectos en {campo.oficial.agencia}</p>
              <p className="mt-1 grid grid-cols-2 gap-x-2 gap-y-0.5 text-slate-600">
                {ORDEN_CUADRANTES.map((c) => (
                  <span key={c} className="flex items-center gap-1 whitespace-nowrap"><span className="size-2 rounded-full" style={{ background: CUADRANTES[c].color }} />{CUADRANTES[c].nombre}</span>
                ))}
              </p>
            </div>
          </>
        )}
        {pestana === 'perfil' && <PerfilMovil campo={campo} error={error} actualizado={actualizado} elegir={elegir} />}
      </main>
      <nav aria-label="Secciones" className="grid shrink-0 grid-cols-4 border-t border-slate-200 bg-white pb-[max(0.35rem,env(safe-area-inset-bottom))]">
        {PESTANAS.map(({ id, texto, icono: Icono }) => (
          <button
            key={id}
            type="button"
            aria-current={id === pestana ? 'page' : undefined}
            onClick={() => setPestana(id)}
            className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-semibold ${id === pestana ? 'text-emerald-800' : 'text-slate-500'}`}
          >
            <span className={`rounded-full px-4 py-0.5 transition-colors ${id === pestana ? 'bg-emerald-100' : ''}`}><Icono className="size-5" /></span>
            {texto}
          </button>
        ))}
      </nav>
    </>
  )
}

export function AppMovil() {
  const { usuario, cargando } = useSesion()
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-fondo">
      {cargando ? <Cargando texto="Recuperando la sesión…" /> : usuario ? <Sesion key={usuario.id} usuario={usuario} /> : <><BarraEstado /><Acceso /></>}
    </div>
  )
}
