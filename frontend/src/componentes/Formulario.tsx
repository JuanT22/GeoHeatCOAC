import { type FormEvent, type ReactNode, useId, useState } from 'react'
import { useAviso } from '../contexto/Avisos'
import { textoError } from '../services/api'
import { Boton, Campo, MensajeError, Modal } from './ui'

export interface CampoDef {
  id: string
  etiqueta: string
  tipo?: 'texto' | 'numero' | 'lista' | 'clave'
  opciones?: { valor: string | number; texto: string }[]
  /** Texto de la opción vacía de una lista; sin él, la lista es obligatoria. */
  vacio?: string
  requerido?: boolean
  min?: number
  max?: number
  paso?: number | 'any'
  patron?: string
  ayuda?: string
  ancho?: boolean
  seccion?: string
  bloqueado?: boolean
}

export type Valores = Record<string, string>
export type Cuerpo = Record<string, string | number>

const aCuerpo = (campos: CampoDef[], valores: Valores): Cuerpo =>
  Object.fromEntries(
    campos
      // Un número, una lista o una clave vacíos equivalen a omitir el campo.
      .filter((c) => !c.bloqueado && (valores[c.id] !== '' || (c.tipo ?? 'texto') === 'texto'))
      .map((c) => {
        const numerico = c.tipo === 'numero' || (c.tipo === 'lista' && typeof c.opciones?.[0]?.valor === 'number')
        return [c.id, numerico ? Number(valores[c.id]) : c.tipo === 'clave' ? valores[c.id] : valores[c.id].trim()]
      }),
  )

/** Alta y edición. Al editar envía solo lo que cambió, como espera el PUT parcial del API. */
export function Formulario({ titulo, campos, inicial, editando, guardar, alCerrar, children }: {
  titulo: string
  campos: CampoDef[]
  inicial: Record<string, unknown>
  editando: boolean
  guardar: (cuerpo: Cuerpo) => Promise<string>
  alCerrar: () => void
  children?: (valores: Valores) => ReactNode
}) {
  const avisar = useAviso()
  const id = useId()
  const [originales] = useState<Valores>(() => Object.fromEntries(campos.map((c) => [c.id, String(inicial[c.id] ?? '')])))
  const [valores, setValores] = useState(originales)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    const aEnviar = editando ? campos.filter((c) => valores[c.id] !== originales[c.id]) : campos
    const vaciado = aEnviar.find((c) => editando && c.tipo === 'numero' && valores[c.id] === '')
    if (vaciado) return setError(`${vaciado.etiqueta}: indique un valor`)
    if (editando && !aEnviar.length) return alCerrar()
    setGuardando(true)
    setError(null)
    try {
      avisar('exito', await guardar(aCuerpo(aEnviar, valores)))
      alCerrar()
    } catch (fallo) {
      setError(textoError(fallo))
      setGuardando(false)
    }
  }

  return (
    <Modal
      titulo={titulo}
      ancho="max-w-2xl"
      alCerrar={alCerrar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton type="submit" form={id} variante="exito" cargando={guardando}>Guardar</Boton>
        </>
      }
    >
      <form id={id} onSubmit={enviar} className="grid gap-4 sm:grid-cols-2">
        {error && <div className="sm:col-span-2"><MensajeError texto={error} /></div>}
        {campos.map((c) => {
          const comunes = {
            className: 'control', value: valores[c.id], required: c.requerido, disabled: c.bloqueado,
            onChange: (e: { target: { value: string } }) => setValores({ ...valores, [c.id]: e.target.value }),
          }
          return (
            <div key={c.id} className={`contents ${c.ancho ? '*:sm:col-span-2' : ''}`}>
              {c.seccion && <h3 className="mt-1 border-b border-slate-200 pb-1 text-sm font-bold text-noche sm:col-span-2">{c.seccion}</h3>}
              <Campo etiqueta={c.etiqueta + (c.requerido ? ' *' : '')} ayuda={c.ayuda}>
                {c.tipo === 'lista' ? (
                  <select {...comunes} required={c.vacio === undefined}>
                    <option value="" disabled={c.vacio === undefined || editando}>{c.vacio ?? 'Seleccione…'}</option>
                    {c.opciones?.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
                  </select>
                ) : c.tipo === 'numero' ? (
                  <input {...comunes} type="number" min={c.min} max={c.max} step={c.paso ?? 'any'} />
                ) : c.tipo === 'clave' ? (
                  <input {...comunes} type="password" autoComplete="new-password" minLength={c.min} maxLength={c.max} />
                ) : (
                  <input {...comunes} type="text" pattern={c.patron} minLength={c.min} maxLength={c.max} title={c.ayuda} />
                )}
              </Campo>
            </div>
          )
        })}
        {children && <div className="sm:col-span-2">{children(valores)}</div>}
      </form>
    </Modal>
  )
}
