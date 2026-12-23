import { useState } from 'react'
import { useAviso } from '../contexto/Avisos'
import { unicos, useFiltros } from '../contexto/Filtros'
import { GESTIONES } from '../lib/dominio'
import { fecha } from '../lib/formato'
import { api, textoError } from '../services/api'
import type { BarrioMapa, Ruta, TipoGestion } from '../types'
import { Boton, Campo, MensajeError, Modal } from './ui'

/** Suma un barrio a una hoja de ruta planificada de su agencia o crea una nueva. */
export function AgregarARuta({ barrio, alCerrar }: { barrio: BarrioMapa; alCerrar: () => void }) {
  const avisar = useAviso()
  const { rutas, recargarCatalogos } = useFiltros()
  const deAgencia = rutas.filter((r) => r.agencia_id === barrio.agencia_id)
  const disponibles = deAgencia.filter((r) => r.estado === 'PLANIFICADA' && !r.paradas.some((p) => p.barrio_id === barrio.id))
  const oficiales = unicos(deAgencia.map((r) => r.oficial_credito))
  const [rutaId, setRutaId] = useState(disponibles[0]?.id ?? 0)
  const [oficial, setOficial] = useState(oficiales[0] ?? '')
  const [inicio, setInicio] = useState('')
  const [gestion, setGestion] = useState<TipoGestion | ''>('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const guardar = async () => {
    setGuardando(true)
    const nueva = { barrio_id: barrio.id, ...(gestion && { tipo_gestion: gestion }) }
    try {
      const destino = disponibles.find((r) => r.id === rutaId)
      const ruta = destino
        ? await api.put<Ruta>(`/rutas/${destino.id}`, {
            paradas: [...destino.paradas.map(({ barrio_id, tipo_gestion }) => ({ barrio_id, tipo_gestion })), nueva],
          })
        : await api.post<Ruta>('/rutas', {
            agencia_id: barrio.agencia_id, oficial_credito: oficial, paradas: [nueva], ...(inicio && { fecha_inicio: inicio }),
          })
      avisar('exito', `${barrio.nombre_barrio} se agregó a ${ruta.codigo_ruta} (${ruta.oficial_credito})`)
      recargarCatalogos()
      alCerrar()
    } catch (e) {
      setError(textoError(e))
      setGuardando(false)
    }
  }

  return (
    <Modal
      titulo={`Agregar ${barrio.nombre_barrio} a una hoja de ruta`}
      alCerrar={alCerrar}
      pie={
        <>
          <Boton onClick={alCerrar}>Cancelar</Boton>
          <Boton variante="exito" cargando={guardando} disabled={!rutaId && oficial.trim().length < 2} onClick={guardar}>
            {rutaId ? 'Agregar a la ruta' : 'Crear hoja de ruta'}
          </Boton>
        </>
      }
    >
      <div className="grid gap-4">
        {error && <MensajeError texto={error} />}
        <Campo etiqueta="Hoja de ruta" ayuda={disponibles.length ? undefined : `${barrio.agencia} no tiene rutas planificadas sin este barrio: se creará una nueva.`}>
          <select className="control" value={rutaId} onChange={(e) => setRutaId(Number(e.target.value))}>
            {disponibles.map((r) => (
              <option key={r.id} value={r.id}>{r.codigo_ruta} · {r.oficial_credito} · {r.total_paradas} paradas</option>
            ))}
            <option value={0}>Crear una hoja de ruta nueva</option>
          </select>
        </Campo>
        {!rutaId && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo etiqueta="Oficial de crédito">
              <input className="control" list="oficiales-ruta" value={oficial} maxLength={80} onChange={(e) => setOficial(e.target.value)} />
              <datalist id="oficiales-ruta">{oficiales.map((o) => <option key={o} value={o} />)}</datalist>
            </Campo>
            <Campo etiqueta="Semana del" ayuda={inicio ? `Cualquier día de la semana: ${fecha(inicio)}` : 'Vacío: semana actual'}>
              <input className="control" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
            </Campo>
          </div>
        )}
        <Campo etiqueta="Tipo de gestión">
          <select className="control" value={gestion} onChange={(e) => setGestion(e.target.value as TipoGestion | '')}>
            <option value="">Sugerido por la Matriz 2x2</option>
            {Object.entries(GESTIONES).map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
          </select>
        </Campo>
      </div>
    </Modal>
  )
}
