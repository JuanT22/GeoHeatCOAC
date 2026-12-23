import { CircleAlert, Inbox, LoaderCircle, type LucideIcon, X } from 'lucide-react'
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef } from 'react'
import type { Tono } from '../lib/dominio'

const unir = (...clases: (string | false | undefined)[]) => clases.filter(Boolean).join(' ')

export function Tarjeta({ titulo, subtitulo, acciones, className, children }: {
  titulo?: string
  subtitulo?: ReactNode
  acciones?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={unir('flex min-w-0 flex-col rounded-2xl border border-slate-200/80 bg-white p-4 shadow-tarjeta', className)}>
      {titulo && (
        <header className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1 basis-48">
            <h2 className="text-[0.95rem] font-bold text-noche">{titulo}</h2>
            {subtitulo && <p className="mt-0.5 text-xs text-slate-500">{subtitulo}</p>}
          </div>
          {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

const VARIANTES = {
  primario: 'bg-marino text-white shadow-sm hover:bg-marino-claro',
  exito: 'bg-emerald-700 text-white shadow-sm hover:bg-emerald-800',
  secundario: 'border border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50',
  peligro: 'bg-carmesi text-white shadow-sm hover:bg-red-700',
  texto: 'text-marino hover:bg-slate-100',
}

export function Boton({ variante = 'secundario', icono: Icono, cargando, className, children, disabled, ...resto }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variante?: keyof typeof VARIANTES; icono?: LucideIcon; cargando?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled || cargando}
      className={unir(
        'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTES[variante],
        className,
      )}
      {...resto}
    >
      {cargando ? <LoaderCircle className="size-4 shrink-0 animate-spin" /> : Icono && <Icono className="size-4 shrink-0" />}
      {children}
    </button>
  )
}

export function BotonIcono({ icono: Icono, etiqueta, className, ...resto }:
  ButtonHTMLAttributes<HTMLButtonElement> & { icono: LucideIcon; etiqueta: string }) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      title={etiqueta}
      className={unir(
        'grid size-8 shrink-0 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-noche disabled:cursor-not-allowed disabled:opacity-35',
        className,
      )}
      {...resto}
    >
      <Icono className="size-4" />
    </button>
  )
}

const TONOS: Record<Tono, string> = {
  gris: 'bg-slate-100 text-slate-700',
  verde: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  ambar: 'bg-amber-50 text-amber-800 ring-amber-200',
  rojo: 'bg-red-50 text-red-800 ring-red-200',
  azul: 'bg-blue-50 text-blue-800 ring-blue-200',
}

export function Insignia({ tono = 'gris', icono: Icono, children }: { tono?: Tono; icono?: LucideIcon; children: ReactNode }) {
  return (
    <span className={unir('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 ring-slate-200 ring-inset', TONOS[tono])}>
      {Icono && <Icono className="size-3.5" />}
      {children}
    </span>
  )
}

/** Muestra de color con su nombre: la identidad nunca depende solo del color. */
export function Punto({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />
      {children}
    </span>
  )
}

export function Campo({ etiqueta, ayuda, className, children }: { etiqueta: string; ayuda?: string; className?: string; children: ReactNode }) {
  return (
    <label className={unir('flex min-w-0 flex-col gap-1', className)}>
      <span className="text-xs font-semibold text-slate-600">{etiqueta}</span>
      {children}
      {ayuda && <span className="text-xs text-slate-500">{ayuda}</span>}
    </label>
  )
}

/** Selector que trabaja con valores tipados; la opción vacía equivale a null. */
export function Selector<T extends string | number>({ etiqueta, valor, opciones, alCambiar, vacio = 'Todos', disabled }: {
  etiqueta: string
  valor: T | null
  opciones: { valor: T; texto: string }[]
  alCambiar: (valor: T | null) => void
  vacio?: string
  disabled?: boolean
}) {
  return (
    <Campo etiqueta={etiqueta}>
      <select
        className={unir('control', valor !== null && 'border-marino bg-blue-50/60 font-semibold')}
        value={valor ?? ''}
        disabled={disabled}
        onChange={(e) => alCambiar(opciones.find((o) => String(o.valor) === e.target.value)?.valor ?? null)}
      >
        <option value="">{vacio}</option>
        {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
      </select>
    </Campo>
  )
}

export function Modal({ titulo, ancho = 'max-w-lg', alCerrar, pie, children }: {
  titulo: string
  ancho?: string
  alCerrar: () => void
  pie?: ReactNode
  children: ReactNode
}) {
  const dialogo = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialogo.current?.showModal()
  }, [])

  return (
    <dialog
      ref={dialogo}
      aria-label={titulo}
      onCancel={(e) => {
        e.preventDefault()
        alCerrar()
      }}
      className={unir('m-auto max-h-[90dvh] w-[calc(100vw-2rem)] animate-aparecer flex-col overflow-hidden rounded-2xl bg-white p-0 text-slate-800 shadow-2xl backdrop:bg-noche/50 open:flex', ancho)}
    >
      <header className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5">
        <h2 className="text-base font-bold text-noche">{titulo}</h2>
        <BotonIcono icono={X} etiqueta="Cerrar" onClick={alCerrar} />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      {pie && <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">{pie}</footer>}
    </dialog>
  )
}

export function Confirmar({ titulo, texto, accion, cargando, alConfirmar, alCerrar }: {
  titulo: string
  texto: string
  accion: string
  cargando: boolean
  alConfirmar: () => void
  alCerrar: () => void
}) {
  return (
    <Modal
      titulo={titulo}
      ancho="max-w-md"
      alCerrar={alCerrar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton variante="peligro" cargando={cargando} onClick={alConfirmar}>{accion}</Boton>
        </>
      }
    >
      <p className="text-sm text-slate-600">{texto}</p>
    </Modal>
  )
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 p-8 text-sm text-slate-500">
      <LoaderCircle className="size-5 animate-spin text-marino" /> {texto}
    </div>
  )
}

export function MensajeError({ texto, reintentar }: { texto: string; reintentar?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
      <CircleAlert className="size-5 shrink-0 text-carmesi" />
      <span className="min-w-0 flex-1">{texto}</span>
      {reintentar && <Boton onClick={reintentar}>Reintentar</Boton>}
    </div>
  )
}

export function Vacio({ texto }: { texto: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 p-8 text-center text-sm text-slate-500">
      <Inbox className="size-7 text-slate-400" /> {texto}
    </div>
  )
}

export function Pestanas<T extends string>({ opciones, activa, alCambiar }: {
  opciones: { id: T; texto: string; icono?: LucideIcon }[]
  activa: T
  alCambiar: (id: T) => void
}) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
      {opciones.map(({ id, texto, icono: Icono }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={id === activa}
          onClick={() => alCambiar(id)}
          className={unir(
            'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors',
            id === activa ? 'bg-marino text-white' : 'text-slate-600 hover:bg-slate-100',
          )}
        >
          {Icono && <Icono className="size-4" />} {texto}
        </button>
      ))}
    </div>
  )
}

export interface Columna<T> {
  titulo: string
  celda: (fila: T) => ReactNode
  numerica?: boolean
}

export function Tabla<T>({ columnas, filas, clave, vacio = 'Sin registros', maxAlto }: {
  columnas: Columna<T>[]
  filas: T[]
  clave: (fila: T, indice: number) => string | number
  vacio?: string
  maxAlto?: string
}) {
  if (!filas.length) return <Vacio texto={vacio} />
  return (
    <div className="overflow-auto" style={{ maxHeight: maxAlto }}>
      <table className="w-full text-sm">
        <thead className="sticky top-0 z-10 bg-white">
          <tr>
            {columnas.map((c, i) => (
              <th key={i} scope="col" className={unir('border-b border-slate-200 px-2.5 py-2 text-xs font-semibold whitespace-nowrap text-slate-500', c.numerica ? 'text-right' : 'text-left')}>
                {c.titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((fila, i) => (
            <tr key={clave(fila, i)} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
              {columnas.map((c, j) => (
                <td key={j} className={unir('px-2.5 py-2 align-middle', c.numerica && 'text-right whitespace-nowrap tabular-nums')}>{c.celda(fila)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Progreso({ valor, etiqueta }: { valor: number; etiqueta: string }) {
  const limitado = Math.min(100, Math.max(0, valor))
  return (
    <div role="progressbar" aria-label={etiqueta} aria-valuenow={limitado} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-slate-200">
      <div className="h-full rounded-full bg-esmeralda transition-[width] duration-700" style={{ width: `${limitado}%` }} />
    </div>
  )
}

export function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl bg-slate-50 px-3 py-2">
      <p className="text-xs text-slate-500">{etiqueta}</p>
      <p className="mt-0.5 text-sm font-semibold break-words text-noche">{children}</p>
    </div>
  )
}
