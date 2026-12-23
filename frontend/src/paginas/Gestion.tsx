import { Building2, Lock, LockOpen, MapPinned, Pencil, Plus, Scale, Search, Settings2, Trash2, UserCheck, UserCog, UsersRound, UserX } from 'lucide-react'
import { useMemo, useState } from 'react'
import { type CampoDef, Formulario } from '../componentes/Formulario'
import { Boton, BotonIcono, Cargando, type Columna, Confirmar, Dato, Insignia, MensajeError, Modal, Pestanas, Tabla, Tarjeta } from '../componentes/ui'
import { useAviso } from '../contexto/Avisos'
import { useFiltros } from '../contexto/Filtros'
import { useSesion } from '../contexto/Sesion'
import { useConsulta } from '../hooks/useConsulta'
import { ACTIVIDADES, ESTADOS_PROSPECTO, ORDEN_ACTIVIDADES, ROLES } from '../lib/dominio'
import { dinero, entero, fechaHora, hora, normalizar, porcentaje } from '../lib/formato'
import { api, textoError } from '../services/api'
import type { Agencia, Barrio, EstadoProspecto, Parametro, Prospecto, Rol, Usuario } from '../types'

type Pestana = 'prospectos' | 'barrios' | 'agencias' | 'parametros' | 'usuarios'
type Registro = { id: number }

/** Límites que exige el API: territorio ecuatoriano. */
const COORDENADAS: CampoDef[] = [
  { id: 'latitud', etiqueta: 'Latitud', tipo: 'numero', requerido: true, min: -5, max: 1.5, ayuda: 'Entre −5.0 y 1.5' },
  { id: 'longitud', etiqueta: 'Longitud', tipo: 'numero', requerido: true, min: -92, max: -75, ayuda: 'Entre −92.0 y −75.0' },
]

interface Definicion<T extends Registro> {
  ruta: string
  singular: string
  nombre: (fila: T) => string
  buscar: (fila: T) => string
  columnas: Columna<T>[]
  campos: (editando: T | null) => CampoDef[]
  nuevo: Record<string, unknown>
  puedeCrear: boolean
  puedeEditar: (fila: T) => boolean
  puedeEliminar: (fila: T) => boolean
  extra?: (fila: T) => React.ReactNode
  vistaPrevia?: (valores: Record<string, string>) => React.ReactNode
  nota?: string
}

function Crud<T extends Registro>({ definicion: d, filas, error, recargar }: { definicion: Definicion<T>; filas: T[] | null; error: string | null; recargar: () => void }) {
  const avisar = useAviso()
  const [texto, setTexto] = useState('')
  const [formulario, setFormulario] = useState<{ fila: T | null } | null>(null)
  const [porEliminar, setPorEliminar] = useState<T | null>(null)
  const [eliminando, setEliminando] = useState(false)

  const buscado = normalizar(texto.trim())
  const visibles = (filas ?? []).filter((f) => normalizar(d.buscar(f)).includes(buscado))

  const eliminar = async (fila: T) => {
    setEliminando(true)
    try {
      await api.eliminar(`${d.ruta}/${fila.id}`)
      avisar('exito', `${d.nombre(fila)} se eliminó`)
      recargar()
    } catch (e) {
      avisar('error', textoError(e))
    } finally {
      setEliminando(false)
      setPorEliminar(null)
    }
  }

  const acciones: Columna<T> = {
    titulo: 'Acciones',
    celda: (f) => (
      <span className="flex gap-0.5">
        {d.extra?.(f)}
        {d.puedeEditar(f) && <BotonIcono icono={Pencil} etiqueta={`Editar ${d.nombre(f)}`} onClick={() => setFormulario({ fila: f })} />}
        {d.puedeEliminar(f) && <BotonIcono icono={Trash2} etiqueta={`Eliminar ${d.nombre(f)}`} onClick={() => setPorEliminar(f)} />}
      </span>
    ),
  }
  const conAcciones = d.extra !== undefined || visibles.some((f) => d.puedeEditar(f) || d.puedeEliminar(f))

  return (
    <Tarjeta>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
          <input type="search" aria-label={`Buscar ${d.singular}`} placeholder="Buscar…" className="control pl-9" value={texto} onChange={(e) => setTexto(e.target.value)} />
        </label>
        <span aria-live="polite" className="text-sm text-slate-500">{visibles.length} {visibles.length === 1 ? 'registro' : 'registros'}</span>
        {d.puedeCrear && <Boton variante="exito" icono={Plus} onClick={() => setFormulario({ fila: null })}>Agregar {d.singular}</Boton>}
      </div>
      {d.nota && <p className="mb-3 text-xs text-slate-500">{d.nota}</p>}
      {error && <MensajeError texto={error} reintentar={recargar} />}
      {!filas ? (!error && <Cargando />) : (
        <Tabla maxAlto="calc(100dvh - 19rem)" filas={visibles} clave={(f) => f.id} vacio="Ningún registro coincide" columnas={conAcciones ? [...d.columnas, acciones] : d.columnas} />
      )}

      {formulario && (
        <Formulario
          titulo={formulario.fila ? `Editar ${d.nombre(formulario.fila)}` : `Agregar ${d.singular}`}
          campos={d.campos(formulario.fila)}
          inicial={(formulario.fila as Record<string, unknown> | null) ?? d.nuevo}
          editando={formulario.fila !== null}
          alCerrar={() => setFormulario(null)}
          guardar={async (cuerpo) => {
            const guardado = formulario.fila ? await api.put<T>(`${d.ruta}/${formulario.fila.id}`, cuerpo) : await api.post<T>(d.ruta, cuerpo)
            recargar()
            return `${d.nombre(guardado)} se guardó`
          }}
        >
          {d.vistaPrevia}
        </Formulario>
      )}
      {porEliminar && (
        <Confirmar
          titulo={`Eliminar ${d.singular}`}
          texto={`Se eliminará ${d.nombre(porEliminar)}. Esta acción no se puede deshacer y queda registrada en la bitácora.`}
          accion="Eliminar"
          cargando={eliminando}
          alConfirmar={() => eliminar(porEliminar)}
          alCerrar={() => setPorEliminar(null)}
        />
      )}
    </Tarjeta>
  )
}

function Barra({ texto, valor, maximo, color }: { texto: string; valor: number; maximo: number; color: string }) {
  return (
    <div className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 text-sm">
      <span className="text-slate-600">{texto}</span>
      <span className="h-3 rounded-r bg-slate-100"><span className="block h-full rounded-r" style={{ width: `${maximo ? (100 * valor) / maximo : 0}%`, background: color }} /></span>
      <b className="text-right tabular-nums">{dinero(valor)}</b>
    </div>
  )
}

function Microbalance({ prospecto: p, barrio, factor, alCerrar }: { prospecto: Prospecto; barrio: string; factor: number; alCerrar: () => void }) {
  const flujo = Math.max(p.ingresos_mensuales, p.gastos_mensuales)
  const balance = Math.max(p.activos_totales, p.pasivos_totales)
  const meses = p.capacidad_pago_mensual > 0 ? Math.ceil(p.monto_credito_solicitado / p.capacidad_pago_mensual) : null
  return (
    <Modal titulo={`Microbalance · ${p.nombre_negocio || p.nombre_completo}`} ancho="max-w-xl" alCerrar={alCerrar}>
      <div className="space-y-5">
        <p className="text-sm text-slate-600">{p.nombre_completo} · {p.identificacion} · {ACTIVIDADES[p.actividad_economica].nombre} · {barrio}</p>
        <section className="space-y-1.5">
          <h3 className="text-sm font-bold text-noche">Flujo mensual</h3>
          <Barra texto="Ingresos" valor={p.ingresos_mensuales} maximo={flujo} color="#047857" />
          <Barra texto="Gastos" valor={p.gastos_mensuales} maximo={flujo} color="#94A3B8" />
        </section>
        <section className="space-y-1.5">
          <h3 className="text-sm font-bold text-noche">Balance</h3>
          <Barra texto="Activos" valor={p.activos_totales} maximo={balance} color="#1B365D" />
          <Barra texto="Pasivos" valor={p.pasivos_totales} maximo={balance} color="#94A3B8" />
        </section>
        <div className="grid grid-cols-2 gap-2">
          <Dato etiqueta="Capacidad de pago mensual">{dinero(p.capacidad_pago_mensual)}</Dato>
          <Dato etiqueta="Patrimonio">{dinero(p.activos_totales - p.pasivos_totales)}</Dato>
          <Dato etiqueta="Crédito solicitado">{dinero(p.monto_credito_solicitado)}</Dato>
          <Dato etiqueta="Meses para cubrirlo, sin intereses">{meses === null ? 'Sin capacidad de pago' : entero(meses)}</Dato>
          <Dato etiqueta="Teléfono">{p.telefono || '—'}</Dato>
          <Dato etiqueta="Referencia">{p.direccion_referencia || '—'}</Dato>
        </div>
        <p className="text-xs text-slate-500">
          Capacidad de pago = {porcentaje(factor * 100, 1)} del excedente (ingresos menos gastos). Registrado por {p.registrado_por} el {fechaHora(p.fecha_registro)}.
        </p>
      </div>
    </Modal>
  )
}

export default function Gestion() {
  const { usuario: yo, puede, operaAgencia } = useSesion()
  const avisar = useAviso()
  const { filtros, zonas, agencias, barrios, opciones, recargarCatalogos } = useFiltros()
  const [pestana, setPestana] = useState<Pestana>('prospectos')
  const [detalle, setDetalle] = useState<Prospecto | null>(null)
  const prospectos = useConsulta<Prospecto[]>('/potenciales-socios')
  const parametros = useConsulta<Parametro[]>('/parametros')
  // Con sondeo: un bloqueo por intentos fallidos aparece sin recargar.
  const usuarios = useConsulta<Usuario[]>(pestana === 'usuarios' ? '/usuarios' : null, undefined, 5000)
  const [cambiando, setCambiando] = useState<number | null>(null)

  const porBarrio = useMemo(() => new Map(barrios.map((b) => [b.id, b])), [barrios])
  const porAgencia = useMemo(() => new Map(agencias.map((a) => [a.id, a])), [agencias])
  const agenciasVisibles = opciones.agencias.filter((a) => filtros.agencia_id === null || a.id === filtros.agencia_id)
  const idsVisibles = new Set(agenciasVisibles.map((a) => a.id))
  const agenciaDe = (p: Prospecto) => porBarrio.get(p.barrio_id)?.agencia_id ?? 0
  const factor = parametros.datos?.find((p) => p.clave_parametro === 'factor_capacidad_pago')?.valor_numerico ?? 0.7
  const administra = puede('territorio:administrar')
  const barriosOperables = barrios.filter((b) => operaAgencia(b.agencia_id)).sort((a, b) => a.nombre_barrio.localeCompare(b.nombre_barrio, 'es'))
  const opcionesAgencia = agencias.map((a) => ({ valor: a.id, texto: a.nombre_agencia }))
  const recargarTodo = () => { recargarCatalogos(); prospectos.recargar() }

  const monto = (id: string, etiqueta: string, seccion?: string): CampoDef => ({ id, etiqueta, tipo: 'numero', min: 0, paso: 0.01, seccion })

  const defProspectos: Definicion<Prospecto> = {
    ruta: '/potenciales-socios',
    singular: 'potencial socio',
    nombre: (p) => p.nombre_completo,
    buscar: (p) => [p.nombre_completo, p.nombre_negocio, p.identificacion, porBarrio.get(p.barrio_id)?.nombre_barrio, ACTIVIDADES[p.actividad_economica].nombre].join(' '),
    nuevo: { estado_prospecto: 'NUEVO', ingresos_mensuales: 0, gastos_mensuales: 0, activos_totales: 0, pasivos_totales: 0, monto_credito_solicitado: 0 },
    puedeCrear: puede('prospectos:registrar'),
    puedeEditar: (p) => puede('prospectos:editar') && operaAgencia(agenciaDe(p)),
    puedeEliminar: () => puede('prospectos:eliminar'),
    extra: (p) => <BotonIcono icono={Scale} etiqueta={`Microbalance de ${p.nombre_completo}`} onClick={() => setDetalle(p)} />,
    columnas: [
      { titulo: 'Potencial socio', celda: (p) => <><b className="text-noche">{p.nombre_completo}</b><span className="block text-xs text-slate-500">{p.nombre_negocio || 'Sin negocio'} · {p.identificacion}</span></> },
      { titulo: 'Barrio', celda: (p) => <>{porBarrio.get(p.barrio_id)?.nombre_barrio ?? '—'}<span className="block text-xs text-slate-500">{porAgencia.get(agenciaDe(p))?.nombre_agencia}</span></> },
      { titulo: 'Actividad', celda: (p) => ACTIVIDADES[p.actividad_economica].nombre },
      { titulo: 'Capacidad/mes', numerica: true, celda: (p) => <b>{dinero(p.capacidad_pago_mensual)}</b> },
      { titulo: 'Solicita', numerica: true, celda: (p) => dinero(p.monto_credito_solicitado) },
      { titulo: 'Estado', celda: (p) => <Insignia tono={ESTADOS_PROSPECTO[p.estado_prospecto].tono}>{ESTADOS_PROSPECTO[p.estado_prospecto].nombre}</Insignia> },
    ],
    campos: () => [
      { id: 'identificacion', etiqueta: 'Cédula o RUC', requerido: true, patron: '([0-9]{10}|[0-9]{13})', ayuda: '10 o 13 dígitos' },
      { id: 'nombre_completo', etiqueta: 'Nombre completo', requerido: true, min: 3, max: 150 },
      { id: 'nombre_negocio', etiqueta: 'Nombre del negocio o finca', max: 150 },
      { id: 'telefono', etiqueta: 'Teléfono', max: 20 },
      { id: 'actividad_economica', etiqueta: 'Actividad económica', tipo: 'lista', opciones: ORDEN_ACTIVIDADES.map((a) => ({ valor: a, texto: ACTIVIDADES[a].nombre })) },
      { id: 'estado_prospecto', etiqueta: 'Estado', tipo: 'lista', opciones: (Object.keys(ESTADOS_PROSPECTO) as EstadoProspecto[]).map((e) => ({ valor: e, texto: ESTADOS_PROSPECTO[e].nombre })) },
      { id: 'barrio_id', etiqueta: 'Barrio', tipo: 'lista', vacio: 'El más cercano a las coordenadas', opciones: barriosOperables.map((b) => ({ valor: b.id, texto: `${b.nombre_barrio} (${b.canton})` })), seccion: 'Ubicación' },
      { id: 'direccion_referencia', etiqueta: 'Dirección o referencia', max: 250 },
      ...COORDENADAS,
      monto('ingresos_mensuales', 'Ingresos mensuales ($)', 'Microbalance'),
      monto('gastos_mensuales', 'Gastos mensuales ($)'),
      monto('activos_totales', 'Activos totales ($)'),
      monto('pasivos_totales', 'Pasivos totales ($)'),
      monto('monto_credito_solicitado', 'Crédito solicitado ($)'),
    ],
    vistaPrevia: (v) => (
      <Dato etiqueta={`Capacidad de pago calculada (${porcentaje(factor * 100, 1)} del excedente)`}>
        {dinero(Math.max(0, Number(v.ingresos_mensuales) - Number(v.gastos_mensuales)) * factor)} al mes
      </Dato>
    ),
  }

  const defBarrios: Definicion<Barrio> = {
    ruta: '/barrios',
    singular: 'barrio',
    nombre: (b) => b.nombre_barrio,
    buscar: (b) => [b.nombre_barrio, b.parroquia, b.canton, b.codigo_inec, porAgencia.get(b.agencia_id)?.nombre_agencia].join(' '),
    nuevo: { radio_metros: 400, densidad_poblacional_inec: 0, numero_familias: 0 },
    puedeCrear: administra,
    puedeEditar: () => administra,
    puedeEliminar: () => administra,
    columnas: [
      { titulo: 'Barrio', celda: (b) => <><b className="text-noche">{b.nombre_barrio}</b><span className="block text-xs text-slate-500">{b.codigo_inec}</span></> },
      { titulo: 'Parroquia y cantón', celda: (b) => [b.parroquia, b.canton].filter(Boolean).join(', ') },
      { titulo: 'Agencia', celda: (b) => porAgencia.get(b.agencia_id)?.nombre_agencia },
      { titulo: 'Densidad', numerica: true, celda: (b) => `${entero(b.densidad_poblacional_inec)} hab/km²` },
      { titulo: 'Familias', numerica: true, celda: (b) => entero(b.numero_familias) },
      { titulo: 'Geocerca', numerica: true, celda: (b) => `${entero(b.radio_metros)} m` },
    ],
    campos: () => [
      { id: 'nombre_barrio', etiqueta: 'Nombre', requerido: true, max: 120 },
      { id: 'codigo_inec', etiqueta: 'Código INEC', requerido: true, max: 20 },
      { id: 'agencia_id', etiqueta: 'Agencia', tipo: 'lista', opciones: opcionesAgencia },
      { id: 'parroquia', etiqueta: 'Parroquia', max: 80 },
      { id: 'canton', etiqueta: 'Cantón', requerido: true },
      { id: 'provincia', etiqueta: 'Provincia', requerido: true },
      ...COORDENADAS,
      { id: 'radio_metros', etiqueta: 'Radio de geocerca (m)', tipo: 'numero', requerido: true, min: 1, max: 20000 },
      { id: 'densidad_poblacional_inec', etiqueta: 'Densidad (hab/km²)', tipo: 'numero', min: 0 },
      { id: 'numero_familias', etiqueta: 'Familias', tipo: 'numero', min: 0, paso: 1 },
    ],
  }

  const defAgencias: Definicion<Agencia> = {
    ruta: '/agencias',
    singular: 'agencia',
    nombre: (a) => a.nombre_agencia,
    buscar: (a) => [a.nombre_agencia, a.canton, a.provincia, a.direccion].join(' '),
    nuevo: { meta_cartera_mensual: 0 },
    puedeCrear: administra,
    puedeEditar: () => administra,
    puedeEliminar: () => administra,
    columnas: [
      { titulo: 'Agencia', celda: (a) => <><b className="text-noche">{a.nombre_agencia}</b><span className="block text-xs text-slate-500">{a.direccion}</span></> },
      { titulo: 'Cantón y provincia', celda: (a) => `${a.canton}, ${a.provincia}` },
      { titulo: 'Zona', celda: (a) => zonas.find((z) => z.id === a.zona_id)?.nombre_zona },
      { titulo: 'Barrios', numerica: true, celda: (a) => barrios.filter((b) => b.agencia_id === a.id).length },
      { titulo: 'Meta mensual', numerica: true, celda: (a) => dinero(a.meta_cartera_mensual) },
    ],
    campos: () => [
      { id: 'nombre_agencia', etiqueta: 'Nombre', requerido: true },
      { id: 'zona_id', etiqueta: 'Zona comercial', tipo: 'lista', opciones: zonas.map((z) => ({ valor: z.id, texto: z.nombre_zona })) },
      { id: 'canton', etiqueta: 'Cantón', requerido: true },
      { id: 'provincia', etiqueta: 'Provincia', requerido: true },
      { id: 'direccion', etiqueta: 'Dirección', max: 200, ancho: true },
      ...COORDENADAS,
      monto('meta_cartera_mensual', 'Meta de cartera mensual ($)'),
    ],
  }

  const administraParametros = puede('parametros:administrar')
  const defParametros: Definicion<Parametro> = {
    ruta: '/parametros',
    singular: 'parámetro',
    nombre: (p) => p.clave_parametro,
    buscar: (p) => `${p.clave_parametro} ${p.descripcion}`,
    nuevo: {},
    puedeCrear: administraParametros,
    puedeEditar: () => administraParametros,
    puedeEliminar: () => administraParametros,
    nota: 'Al cambiar un parámetro del motor se reclasifican todos los barrios de la Matriz 2x2. Los parámetros del motor se editan, pero no se eliminan.',
    columnas: [
      { titulo: 'Parámetro', celda: (p) => <code className="font-semibold text-noche">{p.clave_parametro}</code> },
      { titulo: 'Descripción', celda: (p) => p.descripcion },
      { titulo: 'Valor', numerica: true, celda: (p) => <b>{p.valor_numerico.toLocaleString('de-DE')}</b> },
    ],
    campos: (editando) => [
      { id: 'clave_parametro', etiqueta: 'Clave', requerido: !editando, bloqueado: editando !== null, patron: '[a-z][a-z0-9_]{2,59}', ayuda: 'Minúsculas, números y guion bajo' },
      { id: 'valor_numerico', etiqueta: 'Valor', tipo: 'numero', requerido: true },
      { id: 'descripcion', etiqueta: 'Descripción', max: 300, ancho: true },
    ],
  }

  const cambiarActivo = async (u: Usuario, activo: boolean, logro: string) => {
    setCambiando(u.id)
    try {
      await api.put(`/usuarios/${u.id}`, { activo })
      avisar('exito', `${u.nombre_completo}: ${logro}`)
      usuarios.recargar()
    } catch (e) {
      avisar('error', textoError(e))
    } finally {
      setCambiando(null)
    }
  }
  const defUsuarios: Definicion<Usuario> = {
    ruta: '/usuarios',
    singular: 'usuario',
    nombre: (u) => u.nombre_completo,
    buscar: (u) => [u.username, u.nombre_completo, u.cargo, ROLES[u.rol], porAgencia.get(u.agencia_id ?? 0)?.nombre_agencia].join(' '),
    nuevo: {},
    puedeCrear: true,
    puedeEditar: () => true,
    puedeEliminar: () => false,
    nota: 'Tres intentos fallidos bloquean la cuenta 15 minutos. Las cuentas no se eliminan, se desactivan, para conservar la trazabilidad. Un cambio de rol rige de inmediato.',
    extra: (u) =>
      !u.activo ? (
        <Boton icono={UserCheck} cargando={cambiando === u.id} onClick={() => cambiarActivo(u, true, 'cuenta activada')}>Activar</Boton>
      ) : u.bloqueado_hasta ? (
        <Boton variante="exito" icono={LockOpen} cargando={cambiando === u.id} onClick={() => cambiarActivo(u, true, 'cuenta desbloqueada')}>Desbloquear</Boton>
      ) : (
        u.id !== yo?.id && <BotonIcono icono={UserX} etiqueta={`Desactivar a ${u.nombre_completo}`} disabled={cambiando === u.id} onClick={() => cambiarActivo(u, false, 'cuenta desactivada')} />
      ),
    columnas: [
      { titulo: 'Usuario', celda: (u) => <><b className="text-noche">{u.nombre_completo}</b><span className="block text-xs text-slate-500">{u.username}{u.cargo && ` · ${u.cargo}`}</span></> },
      { titulo: 'Rol', celda: (u) => ROLES[u.rol] },
      { titulo: 'Agencia', celda: (u) => (u.rol === 'JEFE_AGENCIA' || u.rol === 'OFICIAL_CREDITO' ? porAgencia.get(u.agencia_id ?? 0)?.nombre_agencia : 'Todas') },
      { titulo: 'Último acceso', celda: (u) => (u.ultimo_acceso ? fechaHora(u.ultimo_acceso) : 'Nunca') },
      {
        titulo: 'Estado',
        celda: (u) =>
          !u.activo ? <Insignia>Desactivada</Insignia>
          : u.bloqueado_hasta ? <Insignia tono="rojo" icono={Lock}>Bloqueada hasta {hora(u.bloqueado_hasta)}</Insignia>
          : <Insignia tono="verde">Activa</Insignia>,
      },
    ],
    campos: (editando) => [
      { id: 'username', etiqueta: 'Nombre de acceso', requerido: !editando, bloqueado: editando !== null, patron: '[a-zA-Z0-9._\\-]{3,50}', ayuda: 'De 3 a 50 letras, números, punto o guion' },
      { id: 'nombre_completo', etiqueta: 'Nombre completo', requerido: true, min: 3, max: 120 },
      { id: 'cargo', etiqueta: 'Cargo', max: 120 },
      { id: 'rol', etiqueta: 'Rol', tipo: 'lista', bloqueado: editando?.id === yo?.id, opciones: (Object.keys(ROLES) as Rol[]).map((r) => ({ valor: r, texto: ROLES[r] })) },
      { id: 'agencia_id', etiqueta: 'Agencia', tipo: 'lista', vacio: 'Sin agencia', opciones: opcionesAgencia, ayuda: 'Obligatoria para Jefe de Agencia y Oficial de Crédito' },
      { id: 'password', etiqueta: editando ? 'Contraseña nueva' : 'Contraseña', tipo: 'clave', requerido: !editando, min: 8, max: 72, ayuda: editando ? 'Vacía conserva la actual' : 'Mínimo 8 caracteres' },
    ],
  }

  return (
    <>
      <Pestanas
        activa={pestana}
        alCambiar={setPestana}
        opciones={[
          { id: 'prospectos', texto: 'Potenciales Socios', icono: UsersRound },
          { id: 'barrios', texto: 'Barrios', icono: MapPinned },
          { id: 'agencias', texto: 'Agencias', icono: Building2 },
          { id: 'parametros', texto: 'Parámetros Analíticos', icono: Settings2 },
          ...(puede('usuarios:administrar') ? [{ id: 'usuarios' as const, texto: 'Usuarios y Roles', icono: UserCog }] : []),
        ]}
      />
      {pestana === 'prospectos' && <Crud definicion={defProspectos} filas={prospectos.datos?.filter((p) => idsVisibles.has(agenciaDe(p))) ?? null} error={prospectos.error} recargar={recargarTodo} />}
      {pestana === 'barrios' && <Crud definicion={defBarrios} filas={barrios.filter((b) => idsVisibles.has(b.agencia_id))} error={null} recargar={recargarTodo} />}
      {pestana === 'agencias' && <Crud definicion={defAgencias} filas={agenciasVisibles} error={null} recargar={recargarTodo} />}
      {pestana === 'parametros' && <Crud definicion={defParametros} filas={parametros.datos} error={parametros.error} recargar={parametros.recargar} />}
      {pestana === 'usuarios' && <Crud definicion={defUsuarios} filas={usuarios.datos} error={usuarios.error} recargar={() => { usuarios.recargar(); recargarCatalogos() }} />}
      {detalle && <Microbalance prospecto={detalle} barrio={porBarrio.get(detalle.barrio_id)?.nombre_barrio ?? ''} factor={factor} alCerrar={() => setDetalle(null)} />}
    </>
  )
}
