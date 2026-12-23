/** Teléfono con la app de campo real dentro. El iframe le da su propio viewport y su propia sesión. */
export function MarcoTelefono() {
  return (
    <div className="relative flex h-full max-h-[54rem] w-full max-w-[25.5rem] rounded-[3.2rem] bg-linear-to-b from-slate-700 to-slate-900 p-[0.6rem] shadow-[0_30px_60px_-20px_rgb(15_23_42/0.6)] ring-1 ring-slate-500/60">
      <span aria-hidden className="absolute top-32 -left-[3px] h-14 w-[3px] rounded-l bg-slate-600" />
      <span aria-hidden className="absolute top-40 -right-[3px] h-20 w-[3px] rounded-r bg-slate-600" />
      <iframe src="/movil" title="App Móvil de Campo" allow="geolocation" className="size-full rounded-[2.6rem] bg-noche" />
      <span aria-hidden className="absolute top-[1.1rem] left-1/2 h-6 w-24 -translate-x-1/2 rounded-full bg-black" />
    </div>
  )
}
