/** Isotipo propio de GeoHeat (no es el logotipo de la cooperativa). */
export function Isotipo({ className = 'size-9' }: { className?: string }) {
  return <img src="/favicon.svg" alt="" className={`${className} shrink-0 rounded-lg`} />
}
