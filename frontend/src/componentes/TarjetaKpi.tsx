import type { LucideIcon } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'

const DURACION_MS = 700

/** Cuenta desde el valor anterior hasta el nuevo. */
function useContador(objetivo: number) {
  const [valor, setValor] = useState(0)
  const actual = useRef(0)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      actual.current = objetivo
      setValor(objetivo)
      return
    }
    const desde = actual.current
    const inicio = performance.now()
    let cuadro = requestAnimationFrame(function avanzar(ahora) {
      const t = Math.min(1, Math.max(0, (ahora - inicio) / DURACION_MS))
      actual.current = desde + (objetivo - desde) * (1 - (1 - t) ** 3)
      setValor(actual.current)
      if (t < 1) cuadro = requestAnimationFrame(avanzar)
    })
    return () => cancelAnimationFrame(cuadro)
  }, [objetivo])
  return valor
}

export function TarjetaKpi({ icono: Icono, etiqueta, valor, formato, detalle, color }: {
  icono: LucideIcon
  etiqueta: string
  valor: number
  formato: (v: number) => string
  detalle: ReactNode
  color: string
}) {
  const animado = useContador(valor)
  return (
    <article className="flex min-w-0 items-start gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-tarjeta">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: `${color}18`, color }}>
        <Icono className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-500">{etiqueta}</p>
        <p className="font-titulo text-2xl font-extrabold text-noche" aria-label={formato(valor)}>{formato(animado)}</p>
        <p className="mt-0.5 text-xs text-slate-500">{detalle}</p>
      </div>
    </article>
  )
}
