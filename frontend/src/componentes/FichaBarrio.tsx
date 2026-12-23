import { CalendarPlus, TriangleAlert, X } from 'lucide-react'
import { useState } from 'react'
import { useSesion } from '../contexto/Sesion'
import { useConsulta } from '../hooks/useConsulta'
import { ACTIVIDADES, CUADRANTES, ESTADOS_PROSPECTO } from '../lib/dominio'
import { decimal, dinero, entero, fecha, porcentaje } from '../lib/formato'
import type { BarrioMapa, Prospecto } from '../types'
import { AgregarARuta } from './AgregarARuta'
import { Boton, BotonIcono, Cargando, Dato, Insignia, MensajeError, Punto, Vacio } from './ui'

export function FichaBarrio({ barrio: b, umbralMora, alCerrar }: { barrio: BarrioMapa; umbralMora: number; alCerrar: () => void }) {
  const { puede, operaAgencia } = useSesion()
  const { datos: prospectos, error, cargando } = useConsulta<Prospecto[]>('/potenciales-socios', { barrio_id: b.id })
  const [agregando, setAgregando] = useState(false)
  const cuadrante = CUADRANTES[b.cuadrante_matriz_2x2]
  const planifica = puede('rutas:planificar') && operaAgencia(b.agencia_id)

  return (
    <aside aria-label={`Ficha de ${b.nombre_barrio}`} className="absolute inset-y-0 right-0 z-[900] flex w-full max-w-88 animate-deslizar flex-col border-l border-slate-200 bg-white shadow-2xl">
      <header className="flex items-start gap-2 border-b border-slate-200 p-4">
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-extrabold text-noche">{b.nombre_barrio}</h3>
          <p className="text-xs text-slate-500">{[b.parroquia, b.canton, b.agencia].filter(Boolean).join(' · ')}</p>
        </div>
        <BotonIcono icono={X} etiqueta="Cerrar ficha" onClick={alCerrar} />
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <div className="rounded-xl border border-slate-200 p-3" style={{ background: `${cuadrante.color}12` }}>
          <p className="font-bold text-noche"><Punto color={cuadrante.color}>{cuadrante.nombre}</Punto></p>
          <p className="mt-0.5 text-xs text-slate-600">{cuadrante.criterio}</p>
          <p className="mt-2 text-xs text-slate-700"><b>Estrategia recomendada:</b> {b.estrategia_sugerida}</p>
        </div>
        {b.indice_morosidad_porcentaje > umbralMora && (
          <p className="flex items-center gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-900">
            <TriangleAlert className="size-4 shrink-0 text-carmesi" />
            Mora superior al umbral de {porcentaje(umbralMora, 1)}: se limita la colocación y se prioriza la cobranza.
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Dato etiqueta="Cartera colocada">{dinero(b.monto_cartera_colocada)}</Dato>
          <Dato etiqueta="Morosidad">{porcentaje(b.indice_morosidad_porcentaje)}</Dato>
          <Dato etiqueta="Créditos activos">{entero(b.numero_creditos_activos)}</Dato>
          <Dato etiqueta="Cartera vencida">{dinero(b.monto_cartera_vencida)}</Dato>
          <Dato etiqueta="Socios activos">{entero(b.total_socios_activos)}</Dato>
          <Dato etiqueta="Potenciales (estimado)">{entero(b.total_potenciales_socios)}</Dato>
          <Dato etiqueta="Densidad">{entero(b.densidad_poblacional_inec)} hab/km²</Dato>
          <Dato etiqueta="Familias">{entero(b.numero_familias)}</Dato>
          <Dato etiqueta="Score oportunidad">{decimal(b.score_oportunidad)} / 100</Dato>
          <Dato etiqueta="Score posicionamiento">{decimal(b.score_posicionamiento)} / 100</Dato>
        </div>
        <section>
          <h4 className="mb-2 text-sm font-bold text-noche">Prospectos registrados {prospectos && `(${prospectos.length})`}</h4>
          {error ? <MensajeError texto={error} /> : cargando ? <Cargando /> : !prospectos?.length ? <Vacio texto="Aún no hay prospectos en este barrio" /> : (
            <ul className="space-y-2">
              {prospectos.map((p) => (
                <li key={p.id} className="rounded-xl border border-slate-200 p-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-noche">{p.nombre_negocio || p.nombre_completo}</p>
                    <Insignia tono={ESTADOS_PROSPECTO[p.estado_prospecto].tono}>{ESTADOS_PROSPECTO[p.estado_prospecto].nombre}</Insignia>
                  </div>
                  <p className="mt-0.5 text-slate-500">{p.nombre_completo} · {ACTIVIDADES[p.actividad_economica].nombre}</p>
                  <p className="mt-1.5 flex justify-between gap-2"><span className="text-slate-500">Capacidad de pago</span><b>{dinero(p.capacidad_pago_mensual)}/mes</b></p>
                  <p className="flex justify-between gap-2"><span className="text-slate-500">Crédito solicitado</span><b>{dinero(p.monto_credito_solicitado)}</b></p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <p className="text-xs text-slate-500">Corte al {fecha(b.periodo_corte)}</p>
      </div>

      <footer className="border-t border-slate-200 p-3">
        <Boton variante="exito" icono={CalendarPlus} className="w-full" disabled={!planifica} onClick={() => setAgregando(true)}>Agregar a hoja de ruta</Boton>
        {!planifica && <p className="mt-1.5 text-center text-xs text-slate-500">Lo planifican el Administrador BI o el Jefe de la agencia {b.agencia}.</p>}
      </footer>
      {agregando && <AgregarARuta barrio={b} alCerrar={() => setAgregando(false)} />}
    </aside>
  )
}
