import { CircleAlert, CircleCheck, CircleX, Download, FileSpreadsheet, UploadCloud } from 'lucide-react'
import { type DragEvent, useRef, useState } from 'react'
import { Boton, BotonIcono, Cargando, Insignia, MensajeError, Tabla, Tarjeta } from '../componentes/ui'
import { useAviso } from '../contexto/Avisos'
import { useFiltros } from '../contexto/Filtros'
import { useConsulta } from '../hooks/useConsulta'
import { DATASETS } from '../lib/dominio'
import { entero, fechaHora, porcentaje } from '../lib/formato'
import { api, guardarArchivo, textoError } from '../services/api'
import type { Carga, RespuestaMapa, TipoDataset } from '../types'

const MAX_MB = 25
const TIPOS = Object.keys(DATASETS) as TipoDataset[]

function EstadoCarga({ estado }: { estado: string }) {
  if (estado === 'COMPLETADO') return <Insignia tono="verde" icono={CircleCheck}>Completado</Insignia>
  if (estado === 'COMPLETADO_CON_ERRORES') return <Insignia tono="ambar" icono={CircleAlert}>Con errores aislados</Insignia>
  if (estado === 'RECHAZADO') return <Insignia tono="rojo" icono={CircleX}>Rechazado</Insignia>
  return <Insignia>{estado}</Insignia>
}

function Resultado({ carga, descargarErrores }: { carga: Carga; descargarErrores: (c: Carga) => void }) {
  const pctValidas = carga.total_filas ? (100 * carga.filas_validas) / carga.total_filas : 0
  const deCoordenadas = carga.errores.filter((e) => /coordenada|latitud|longitud/i.test(e.motivo)).length
  return (
    <Tarjeta
      titulo={`Resultado de ${carga.nombre_archivo}`}
      subtitulo={DATASETS[carga.tipo_dataset].nombre}
      acciones={<EstadoCarga estado={carga.estado_procesamiento} />}
      className="animate-aparecer"
    >
      <div className="flex h-4 gap-0.5 overflow-hidden rounded-md">
        {carga.filas_validas > 0 && <div className="bg-esmeralda" style={{ width: `${pctValidas}%` }} />}
        {carga.filas_con_error > 0 && <div className="flex-1 bg-carmesi" />}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <p><span className="block text-xs text-slate-500">Filas leídas</span><b className="text-xl">{entero(carga.total_filas)}</b></p>
        <p><span className="flex items-center gap-1 text-xs text-slate-500"><CircleCheck className="size-3.5 text-esmeralda" /> Válidas</span><b className="text-xl">{entero(carga.filas_validas)}</b> <span className="text-slate-500">{porcentaje(pctValidas, 1)}</span></p>
        <p><span className="flex items-center gap-1 text-xs text-slate-500"><CircleX className="size-3.5 text-carmesi" /> Aisladas con error</span><b className="text-xl">{entero(carga.filas_con_error)}</b></p>
        <p><span className="block text-xs text-slate-500">Por coordenadas{carga.filas_con_error > carga.errores.length && ` (primeras ${carga.errores.length})`}</span><b className="text-xl">{entero(deCoordenadas)}</b></p>
      </div>
      {carga.errores.length > 0 && (
        <div className="mt-4">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-noche">Filas aisladas</h3>
            <Boton icono={Download} onClick={() => descargarErrores(carga)}>Descargar filas con error</Boton>
          </div>
          <Tabla
            maxAlto="18rem"
            filas={carga.errores}
            clave={(_, i) => i}
            columnas={[{ titulo: 'Fila', numerica: true, celda: (e) => e.fila }, { titulo: 'Motivo', celda: (e) => e.motivo }]}
          />
        </div>
      )}
    </Tarjeta>
  )
}

export default function Ingesta() {
  const avisar = useAviso()
  const { recargarCatalogos } = useFiltros()
  const selector = useRef<HTMLInputElement>(null)
  const cargas = useConsulta<Carga[]>('/ingesta/cargas')
  const [tipo, setTipo] = useState<TipoDataset>('CARTERA_MOROSIDAD')
  const [encima, setEncima] = useState(false)
  const [procesando, setProcesando] = useState<string | null>(null)
  const [resultado, setResultado] = useState<Carga | null>(null)
  const [error, setError] = useState<string | null>(null)

  const procesar = async (archivo: File | undefined) => {
    if (!archivo || procesando) return
    setResultado(null)
    setError(null)
    if (!/\.(csv|xlsx)$/i.test(archivo.name)) return setError(`${archivo.name}: solo se admiten archivos .csv o .xlsx`)
    if (archivo.size > MAX_MB * 1024 * 1024) return setError(`${archivo.name} supera el máximo de ${MAX_MB} MB`)
    setProcesando(archivo.name)
    const formulario = new FormData()
    formulario.append('archivo', archivo)
    formulario.append('tipo_dataset', tipo)
    try {
      setResultado(await api.post<Carga>('/ingesta/procesar', formulario))
      recargarCatalogos()
    } catch (e) {
      setError(textoError(e))
    } finally {
      setProcesando(null)
      cargas.recargar()
    }
  }

  const soltar = (e: DragEvent) => {
    e.preventDefault()
    setEncima(false)
    procesar(e.dataTransfer.files[0])
  }

  /** Cabeceras del API más filas de ejemplo con los valores vigentes: cargarla tal cual no altera los indicadores. */
  const descargarPlantilla = async () => {
    try {
      const [cabecera, mapa] = await Promise.all([
        api.texto(`/ingesta/plantilla/${tipo}`),
        api.get<RespuestaMapa>('/mapa/calor', { capa: 'CARTERA' }),
      ])
      const columnas = cabecera.replace(/^﻿/, '').trim().split(',')
      const ejemplo = mapa.barrios.slice(0, 3).map((b, i) => ({
        ...b,
        identificacion: `010000000${i + 1}`, nombre_completo: `Persona de Ejemplo ${i + 1}`, nombre_negocio: `Negocio de Ejemplo ${i + 1}`,
        actividad_economica: ['COMERCIO', 'AGROPECUARIO', 'SERVICIOS'][i], telefono: '', direccion_referencia: 'Junto al parque',
        ingresos_mensuales: 1200, gastos_mensuales: 800, activos_totales: 9000, pasivos_totales: 1500, monto_credito_solicitado: 3000,
      }) as Record<string, unknown>)
      const celda = (v: unknown) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replaceAll('"', '""')}"` : String(v ?? ''))
      const filas = ejemplo.map((f) => columnas.map((c) => celda(f[c])).join(','))
      guardarArchivo(new Blob([`﻿${[columnas.join(','), ...filas].join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }), `plantilla_${tipo.toLowerCase()}.csv`)
    } catch (e) {
      avisar('error', textoError(e))
    }
  }

  const descargarErrores = async (c: Carga) => {
    try {
      await api.descargar(`/ingesta/cargas/${c.id}/errores`, `errores_carga_${c.id}.csv`)
    } catch (e) {
      avisar('error', textoError(e))
    }
  }

  return (
    <>
      <Tarjeta
        titulo="Cargar un archivo"
        subtitulo="Cada fila con error se aísla y las válidas se procesan igual."
        acciones={<Boton icono={Download} onClick={descargarPlantilla}>Descargar Plantilla CSV de Ejemplo</Boton>}
      >
        <div role="radiogroup" aria-label="Tipo de datos" className="grid gap-2 md:grid-cols-3">
          {TIPOS.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={t === tipo}
              onClick={() => setTipo(t)}
              className={`rounded-xl border p-3 text-left transition ${t === tipo ? 'border-marino bg-blue-50/60 ring-1 ring-marino' : 'border-slate-200 hover:border-slate-400'}`}
            >
              <span className="block text-sm font-bold text-noche">{DATASETS[t].nombre}</span>
              <span className="text-xs text-slate-500">{DATASETS[t].descripcion}</span>
            </button>
          ))}
        </div>
        <div
          onDragOver={(e) => { e.preventDefault(); setEncima(true) }}
          onDragLeave={() => setEncima(false)}
          onDrop={soltar}
          className={`mt-3 flex min-h-48 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition ${encima ? 'border-esmeralda bg-emerald-50' : 'border-slate-300 bg-slate-50'}`}
        >
          {procesando ? <Cargando texto={`Procesando ${procesando}…`} /> : (
            <>
              <UploadCloud className="size-10 text-marino" />
              <p className="font-semibold text-noche">Arrastre aquí su archivo .csv o .xlsx</p>
              <p className="text-xs text-slate-500">Hasta 50.000 filas y {MAX_MB} MB</p>
              <Boton variante="primario" icono={FileSpreadsheet} className="mt-2" onClick={() => selector.current?.click()}>Elegir archivo</Boton>
            </>
          )}
          <input
            ref={selector}
            type="file"
            accept=".csv,.xlsx"
            aria-label="Archivo a cargar"
            className="hidden"
            onChange={(e) => {
              procesar(e.target.files?.[0])
              e.target.value = '' // permite volver a elegir el mismo archivo ya corregido
            }}
          />
        </div>
        {error && <div className="mt-3"><MensajeError texto={error} /></div>}
      </Tarjeta>

      {resultado && <Resultado carga={resultado} descargarErrores={descargarErrores} />}

      <Tarjeta titulo="Historial de cargas">
        {cargas.error ? <MensajeError texto={cargas.error} reintentar={cargas.recargar} /> : !cargas.datos ? <Cargando /> : (
          <Tabla
            maxAlto="26rem"
            filas={cargas.datos}
            clave={(c) => c.id}
            vacio="Aún no se ha cargado ningún archivo"
            columnas={[
              { titulo: 'Archivo', celda: (c) => <b className="break-all text-noche">{c.nombre_archivo}</b> },
              { titulo: 'Datos', celda: (c) => DATASETS[c.tipo_dataset].nombre },
              { titulo: 'Válidas', numerica: true, celda: (c) => entero(c.filas_validas) },
              { titulo: 'Con error', numerica: true, celda: (c) => entero(c.filas_con_error) },
              { titulo: 'Estado', celda: (c) => <EstadoCarga estado={c.estado_procesamiento} /> },
              { titulo: 'Responsable', celda: (c) => <>{c.usuario_responsable}<span className="block text-xs text-slate-500">{fechaHora(c.fecha_carga)}</span></> },
              { titulo: 'Errores', celda: (c) => c.filas_con_error > 0 && <BotonIcono icono={Download} etiqueta={`Descargar errores de ${c.nombre_archivo}`} onClick={() => descargarErrores(c)} /> },
            ]}
          />
        )}
      </Tarjeta>
    </>
  )
}
