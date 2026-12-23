import { ArrowLeft, BatteryMedium, Gauge, Lock, LogOut, MapPin, MonitorSmartphone, Radio, Route, Target, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Isotipo } from '../componentes/Marca'
import { MapaRutas } from '../componentes/mapa/MapaRutas'
import { MarcoTelefono } from '../componentes/MarcoTelefono'
import { Boton, BotonIcono, Cargando, Insignia, MensajeError, Progreso, Vacio } from '../componentes/ui'
import { useSesion } from '../contexto/Sesion'
import { useAcceso } from '../hooks/useAcceso'
import { useConsulta } from '../hooks/useConsulta'
import { useEnVivo } from '../hooks/useEnVivo'
import { nombreEvento, ROLES } from '../lib/dominio'
import { decimal, dinero, hora } from '../lib/formato'
import type { Agencia, EventoBitacora, OficialVivo, Prospecto } from '../types'

const CADA_MS = 2000

function AccesoSupervisor() {
  const { mensaje } = useSesion()
  const { perfiles, errorPerfiles, reintentar, entrando, fallo, acceder } = useAcceso()
  const visores = perfiles?.filter((p) => p.rol === 'ADMIN_BI' || p.rol === 'SUPERVISOR_METODOLOGICO') ?? []
  return (
    <div className="m-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-tarjeta">
      <h2 className="text-lg font-extrabold text-noche">Inicie el visor del supervisor</h2>
      <p className="mt-1 text-sm text-slate-600">El teléfono de la derecha tiene su propia sesión: ingrese en él como oficial.</p>
      <div className="mt-4 space-y-2">
        {fallo ? <MensajeError texto={fallo.texto} /> : mensaje && <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{mensaje}</p>}
        {errorPerfiles && <MensajeError texto={errorPerfiles} reintentar={reintentar} />}
        {visores.map((p) => (
          <Boton key={p.username} variante={p.rol === 'ADMIN_BI' ? 'primario' : 'secundario'} className="h-12 w-full" cargando={entrando === p.username} disabled={entrando !== null} onClick={() => acceder(p.username, p.password)}>
            Entrar como {ROLES[p.rol]}{p.rol === 'ADMIN_BI' && ' (incluye bitácora)'}
          </Boton>
        ))}
        <Link to="/login" state={{ desde: '/demo-dual' }} className="block pt-2 text-center text-sm font-semibold text-marino hover:underline">Ingresar con usuario y contraseña</Link>
      </div>
    </div>
  )
}

/** Se monta por agencia: al cambiar de oficial, los prospectos de la otra agencia no cuentan como nuevos. */
function MapaEnVivo({ oficial, oficiales, alElegir }: { oficial: OficialVivo; oficiales: OficialVivo[]; alElegir: (id: number) => void }) {
  const { datos: agencias } = useConsulta<Agencia[]>('/agencias')
  const { datos: prospectos } = useConsulta<Prospecto[]>('/potenciales-socios', { agencia_id: oficial.agencia_id }, CADA_MS)
  return (
    <div className="relative min-h-72 flex-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-tarjeta">
      <div className="absolute inset-0">
        <MapaRutas
          oficiales={oficiales}
          elegido={oficial.id}
          alElegir={alElegir}
          ruta={oficial.hoja_ruta}
          planificado={oficial.trazado_planificado}
          agencia={agencias?.find((a) => a.id === oficial.agencia_id)}
          prospectos={agencias && prospectos}
        />
      </div>
      <p className="absolute bottom-2 left-2 z-[800] flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-white/95 px-3 py-1.5 text-xs text-slate-700 shadow">
        <span className="inline-flex items-center gap-1.5"><span className="h-1 w-5 rounded bg-emerald-700" /> Recorrido GPS</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-5 border-t-4 border-dotted border-marino/70" /> Planificado</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-noche" /> Prospectos ({prospectos?.length ?? '…'})</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-carmesi" /> Recién registrados</span>
      </p>
    </div>
  )
}

function Bitacora() {
  const { puede } = useSesion()
  const permitida = puede('bitacora:ver')
  const { datos, error } = useConsulta<EventoBitacora[]>(permitida ? '/bitacora' : null, { limite: 12 }, CADA_MS)
  return (
    <section className="flex h-44 shrink-0 flex-col rounded-2xl border border-slate-200 bg-white p-3 shadow-tarjeta">
      <h2 className="mb-1 flex items-center gap-2 text-sm font-bold text-noche"><Lock className="size-4" /> Bitácora de auditoría en vivo</h2>
      {!permitida ? <Vacio texto="Su rol no consulta la bitácora. Entre como Administrador BI para mostrarla." /> : error ? <MensajeError texto={error} /> : !datos ? <Cargando /> : (
        <ol className="min-h-0 flex-1 overflow-y-auto text-xs">
          {datos.map((e) => (
            <li key={e.id} className="grid animate-aparecer grid-cols-[4.2rem_8.5rem_1fr] gap-2 border-t border-slate-100 py-1.5">
              <span className="text-slate-500 tabular-nums">{hora(e.fecha_hora)}</span>
              <b className="text-noche">{nombreEvento(e.tipo_evento)}</b>
              <span className="min-w-0 break-words text-slate-600">{e.usuario_responsable} · {e.entidad_afectada === 'PotencialSocio' && 'Prospecto '}{e.detalle_cambio}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function Visor() {
  const { oficiales, error, actualizado } = useEnVivo(true, CADA_MS)
  const [eleccion, setEleccion] = useState<number | null>(null)
  const oficial = oficiales.find((o) => o.id === eleccion) ?? oficiales[0]
  if (!oficial) {
    return error ? <MensajeError texto={`${error}. Se reintenta cada 2 segundos.`} /> : actualizado ? <Vacio texto="No hay oficiales con GPS activo" /> : <Cargando texto="Conectando con los oficiales…" />
  }
  const ruta = oficial.hoja_ruta
  const metricas = [
    { icono: Target, texto: 'Cartera objetivo', valor: ruta ? dinero(ruta.cartera_objetivo) : '—' },
    { icono: Route, texto: 'Ruta, línea recta', valor: ruta ? `${decimal(ruta.distancia_total_km)} km` : '—' },
    { icono: UserPlus, texto: 'Captados', valor: ruta?.prospectos_captados ?? '—' },
    { icono: MapPin, texto: 'Ubicación', valor: oficial.barrio_actual || 'En tránsito' },
    { icono: Gauge, texto: 'Velocidad', valor: `${Math.round(oficial.velocidad_kmh)} km/h` },
    { icono: BatteryMedium, texto: 'Batería', valor: `${oficial.bateria_porcentaje} %` },
  ]
  return (
    <>
      <section className="shrink-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-tarjeta">
        <div className="flex flex-wrap items-center gap-3">
          <select aria-label="Oficial" className="control w-auto font-semibold" value={oficial.id} onChange={(e) => setEleccion(Number(e.target.value))}>
            {oficiales.map((o) => <option key={o.id} value={o.id}>{o.oficial_nombre} · {o.agencia}</option>)}
          </select>
          {ruta && (
            <div className="min-w-40 flex-1">
              <p className="mb-1 flex justify-between text-xs text-slate-600"><span>{ruta.codigo_ruta}</span><b>{ruta.paradas_visitadas} de {ruta.total_paradas} paradas</b></p>
              <Progreso valor={ruta.avance_pct} etiqueta="Avance de la ruta" />
            </div>
          )}
          {error ? <Insignia tono="rojo" icono={Radio}>Sin señal</Insignia> : <Insignia tono="verde" icono={Radio}>En vivo · cada 2 s</Insignia>}
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-2 xl:grid-cols-6">
          {metricas.map(({ icono: Icono, texto, valor }) => (
            <div key={texto} className="min-w-0 rounded-xl bg-slate-50 px-2.5 py-1.5">
              <dt className="flex items-center gap-1 text-[0.7rem] text-slate-500"><Icono className="size-3.5 shrink-0" /> {texto}</dt>
              <dd className="truncate text-sm font-bold text-noche">{valor}</dd>
            </div>
          ))}
        </dl>
      </section>
      <MapaEnVivo key={oficial.agencia_id} oficial={oficial} oficiales={oficiales} alElegir={setEleccion} />
      <Bitacora />
    </>
  )
}

export default function DemoDual() {
  const { usuario, cargando, salir } = useSesion()
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <header className="flex shrink-0 flex-wrap items-center gap-3 bg-noche px-4 py-2.5 text-white">
        <Isotipo className="size-8" />
        <h1 className="flex flex-1 items-center gap-2 text-base font-extrabold"><MonitorSmartphone className="size-5 shrink-0 text-emerald-400 max-sm:hidden" /> Modo Demo en Vivo (Supervisor + Móvil)</h1>
        {usuario && <span className="text-sm text-slate-300">{usuario.nombre_completo} · {ROLES[usuario.rol]}</span>}
        {usuario && <BotonIcono icono={LogOut} etiqueta="Cerrar la sesión del visor" className="text-slate-300 hover:bg-white/10 hover:text-white" onClick={salir} />}
        <Link to={usuario ? '/' : '/login'} className="inline-flex h-9 items-center gap-2 rounded-lg bg-white/10 px-3 text-sm font-semibold hover:bg-white/20">
          <ArrowLeft className="size-4" /> {usuario ? 'Dashboard Web' : 'Inicio de sesión'}
        </Link>
      </header>
      <div className="grid min-h-0 flex-1 gap-4 p-4 lg:grid-cols-[62fr_38fr]">
        <section aria-label="Visor del supervisor" className="flex min-h-0 min-w-0 flex-col gap-3 max-lg:min-h-[40rem]">
          {cargando ? <Cargando texto="Recuperando la sesión…" /> : usuario ? <Visor key={usuario.id} /> : <AccesoSupervisor />}
        </section>
        <section aria-label="App móvil del oficial" className="flex min-h-0 items-center justify-center max-lg:h-[46rem]"><MarcoTelefono /></section>
      </div>
    </div>
  )
}
