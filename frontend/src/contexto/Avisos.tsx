import { CircleCheck, CircleX, X } from 'lucide-react'
import { ES_MOVIL } from '../lib/entorno'
import { createContext, type ReactNode, useCallback, useContext, useState } from 'react'

type Tipo = 'exito' | 'error'
interface Aviso { id: number; tipo: Tipo; texto: string }

const Contexto = createContext<(tipo: Tipo, texto: string) => void>(() => {})
export const useAviso = () => useContext(Contexto)
let siguienteId = 1

export function ProveedorAvisos({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([])
  const cerrar = useCallback((id: number) => setAvisos((a) => a.filter((x) => x.id !== id)), [])
  const avisar = useCallback(
    (tipo: Tipo, texto: string) => {
      const id = siguienteId++
      setAvisos((a) => [...a.slice(-2), { id, tipo, texto }])
      setTimeout(() => cerrar(id), tipo === 'error' ? 7000 : 4000)
    },
    [cerrar],
  )

  return (
    <Contexto value={avisar}>
      {children}
      <div aria-live="polite" className={`fixed right-4 z-[2000] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 ${ES_MOVIL ? 'bottom-20' : 'bottom-4'}`}>
        {avisos.map((a) => (
          <div key={a.id} className="flex animate-aparecer items-start gap-3 rounded-xl bg-noche p-3 text-sm text-white shadow-xl">
            {a.tipo === 'exito' ? <CircleCheck className="size-5 shrink-0 text-emerald-400" /> : <CircleX className="size-5 shrink-0 text-red-400" />}
            <p className="min-w-0 flex-1 break-words">{a.texto}</p>
            <button type="button" aria-label="Cerrar aviso" onClick={() => cerrar(a.id)} className="text-slate-400 hover:text-white">
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </Contexto>
  )
}
