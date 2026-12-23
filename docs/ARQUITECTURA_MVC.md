# Arquitectura del backend: «modelo gordo, controlador delgado»

GeoHeat COAC 2.0 aplica el patrón MVC (en la variante MTV de Django) sobre **FastAPI**, sin migrar de framework.
La regla es simple: **cada regla de negocio vive en un solo lugar**, y ese lugar es la entidad a la que pertenece.

## 1. Correspondencia de capas

| Capa del patrón | Django (MTV) | GeoHeat (FastAPI) | Responsabilidad |
|---|---|---|---|
| **Rutas** | `urls.py` | Decoradores `@router.get/post/put/delete` en `app/routers/*.py`, montados en `app/main.py` | Asociar URL y verbo HTTP con un controlador |
| **Controlador** | `views.py` | Funciones de `app/routers/` | Recibir parámetros, verificar permisos RBAC (`requiere`, `exigir_agencia`), delegar, auditar, `commit` y traducir `ReglaDeNegocio` a 409/422 |
| **Modelo «gordo»** | `models.py` | `app/models.py` | Columnas **y** reglas de una sola entidad: métodos y `@property`. No consulta la base ni hace `commit` |
| **Servicios de dominio** | *managers* / `services.py` | `app/services/` | Orquestación que **cruza varias entidades**: Matriz 2x2 masiva, What-If, vecino más cercano, ETL CSV/XLSX, reporte de supervisión |
| **Vista (JSON)** | *templates* / *serializers* | `app/schemas.py` (Pydantic v2) | Estructura, tipos y serialización hacia React (`/`), `/movil` y `/demo-dual` |

La plantilla HTML de Django la reemplaza el frontend React: el backend solo entrega JSON.

```mermaid
flowchart LR
    A["React Web (/)<br/>App de Campo (/movil)<br/>Vista Dual (/demo-dual)"] -->|"HTTP + Bearer JWT"| B["FastAPI Router<br/>app/routers/"]
    B -->|"1 valida entrada"| S1["Schema de entrada<br/>schemas.py"]
    B -->|"2 RBAC"| R["seguridad.requiere()<br/>exigir_agencia()"]
    B -->|"3a regla de una entidad"| M["Modelo «gordo»<br/>models.py"]
    B -->|"3b regla entre entidades"| SV["Servicio<br/>services/"]
    SV --> M
    M -->|"ReglaDeNegocio"| B
    B -->|"4 auditar + commit"| DB[("SQLite<br/>geoheat.db")]
    B -->|"5 serializa"| S2["Schema de salida<br/>schemas.py"]
    S2 -->|"JSON"| A
```

## 2. Qué regla vive en cada entidad (`app/models.py`)

| Entidad | Reglas de dominio |
|---|---|
| `Barrio` | `coordenadas_en_ecuador`, `validar_coordenadas` (lat −5,0 a 1,5; lng −92,0 a −75,0), `distancia_metros`, `contiene` (geocerca) |
| `IndicadorBarrio` | `validar_cartera` (vencida ≤ colocada), `calcular_morosidad`, `registrar_cartera`, `clasificar` / `aplicar_clasificacion` (Matriz 2x2 con los umbrales de `ParametroAnalitico`), `tipo_gestion_sugerida`, `cartera_esperada`, `ajustar_potenciales`, `periodo_por_defecto` |
| `PotencialSocio` | `flujo_neto_mensual`, `patrimonio_neto`, `calcular_capacidad_pago`, `cuota_referencia`, `viabilidad_crediticia` (mismos umbrales que `viabilidad.ts`), `es_reenvio_de` (Modo Rural) |
| `HojaRutaSemanal` | `porcentaje_cumplimiento`, `paradas_visitadas` / `paradas_pendientes`, `siguiente_parada`, `es_editable`, `esta_cerrada`, `completar_si_corresponde` |
| `DetalleVisitaRuta` | `TRANSICIONES` de estado, `transicionar`, `marcar_proximidad`, `registrar_checkin`, `es_reenvio`, `fuera_de_geocerca` |
| `ArchivoCargaCSV` | `validar_conteos` (válidas + con error ≤ total), `calcular_estado`, `registrar_resultado`, `rechazar` |
| `Usuario` | `establecer_clave` / `verificar_clave` (bcrypt), `bloqueo_activo`, `registrar_intento_fallido` (3 fallos ⇒ 15 min), `reiniciar_intentos`, `validar_rol_agencia` |
| `ParametroAnalitico` | `validar_valor`, `es_del_motor`; `Parametros.desde()` arma los umbrales que reciben los métodos de la matriz |

Los métodos señalan una regla incumplida con `ReglaDeNegocio` (subclase de `ValueError`). El modelo no conoce HTTP:
el controlador decide si eso es un 409 o un 422, y el ETL lo convierte en una fila rechazada.

### Ejemplo 1: check-in en campo (`DetalleVisitaRuta`)

La transición de estado y la protección contra duplicados del Modo Rural son del modelo:

```python
# app/models.py
TRANSICIONES = {
    PENDIENTE: {EN_SITIO, VISITADO, REPROGRAMADO},
    EN_SITIO: {PENDIENTE, VISITADO, REPROGRAMADO},
    REPROGRAMADO: {PENDIENTE},
    VISITADO: set(),
}

def es_reenvio(self, capturado_en, punto) -> bool:
    """El mismo check-in reenviado desde la cola del Modo Rural tras perder la respuesta."""
    return (
        self.visitada
        and capturado_en is not None
        and (self.hora_checkin, self.lat_checkin, self.lng_checkin) == (capturado_en, *punto)
    )

def registrar_checkin(self, momento, punto, prospectos, observaciones) -> None:
    if self.visitada:
        raise ReglaDeNegocio("La parada ya tiene check-in registrado")
    self.transicionar(self.VISITADO)
    self.hora_checkin = momento          # hora real de captura, no la de llegada al servidor
    ...
```

El servicio `seguimiento.registrar_checkin` solo orquesta lo que cruza entidades (ruta, oficial en vivo, bitácora):

```python
# app/services/seguimiento.py
if visita.es_reenvio(capturado_en, punto):
    return resultado
try:
    visita.registrar_checkin(momento, punto, prospectos, observaciones)
except ReglaDeNegocio as error:
    raise HTTPException(409, str(error)) from None
...
if ruta.completar_si_corresponde():
    oficial.estado_actividad = "DISPONIBLE"
```

### Ejemplo 2: bloqueo de cuenta (`Usuario`)

```python
# app/models.py
def registrar_intento_fallido(self, max_intentos=MAX_INTENTOS, minutos=MINUTOS_BLOQUEO) -> int:
    intento = (self.intentos_fallidos or 0) + 1
    self.intentos_fallidos = intento
    if intento >= max_intentos:
        self.intentos_fallidos = 0
        self.bloqueado_hasta = ahora() + timedelta(minutes=minutos)
    return intento
```

```python
# app/services/seguridad.py (autenticar)
if not usuario.credenciales_validas(clave, modo_demo=MODO_DEMO, clave_demo=CLAVE_DEMO):
    intento = usuario.registrar_intento_fallido()
    auditar(db, actor, "LOGIN_FALLIDO", "Usuario", f"{username}: intento {intento}")
    if usuario.bloqueo_activo():
        auditar(db, actor, "CUENTA_BLOQUEADA", "Usuario", f"{username}: {MINUTOS_BLOQUEO} minutos")
```

El modo demo es configuración del despliegue: el servicio lo inyecta y el modelo no lee variables de entorno.

### Ejemplo 3: controlador delgado (`POST /api/potenciales-socios`)

```python
# app/routers/entidades.py
def crear_prospecto(datos: PotencialSocioCaptura, db=Depends(get_db), actor=Depends(requiere("prospectos:registrar"))):
    existente = ...
    if existente:
        if existente.es_reenvio_de(datos.capturado_en, actor.perfil.nombre_completo):   # regla del modelo
            return existente
        raise HTTPException(409, ...)
    barrio = ... barrio_mas_cercano(db, datos.latitud, datos.longitud)                  # servicio: cruza barrios
    exigir_agencia(actor, barrio.agencia_id)                                            # RBAC
    prospecto = PotencialSocio(**datos.model_dump(...), barrio_id=barrio.id)
    prospecto.actualizar_capacidad_pago(leer_parametros(db).factor_capacidad_pago)      # regla del modelo
    ...
    auditar(db, actor, "CREACION", "PotencialSocio", ...)
    db.commit()
    return prospecto                                                                    # PotencialSocioSalida
```

El controlador no calcula nada: recibe, autoriza, delega, audita y responde.

### Ejemplo 4: estado de una carga (`ArchivoCargaCSV`)

```python
def calcular_estado(self) -> str:
    if not self.filas_con_error:
        return self.PROCESADO
    return self.CON_OBSERVACIONES if self.filas_validas else self.FALLIDO
```

`PROCESADO`, `CON_OBSERVACIONES` y `FALLIDO` son los nombres de dominio; sus valores siguen siendo `COMPLETADO`,
`COMPLETADO_CON_ERRORES` y `RECHAZADO`, que son los que ya consume `Ingesta.tsx`. Así el contrato JSON no cambia.

## 3. Qué queda en `services/`

Solo lo que necesita **varias entidades o la base**:

- `motor_geoespacial.py`: `recalcular_matriz` (todos los barrios), `indicadores_actuales`, `seleccionar_prioritarios`,
  `ordenar_vecino_mas_cercano`, `cartera_objetivo` (suma `cartera_esperada` de cada barrio) y el Simulador What-If (`simular`).
  Reexporta `Parametros`, `clasificar`, `ESTRATEGIAS`, etc. desde `models.py` para no romper imports.
- `ingesta.py`: ETL masivo CSV/XLSX; cada fila usa `Barrio.validar_coordenadas`, `IndicadorBarrio.registrar_cartera` y
  `ArchivoCargaCSV.registrar_resultado`.
- `seguimiento.py`, `rutas.py`, `supervision.py`, `seguridad.py`, `territorio.py`: orquestación entre ruta, oficial en vivo,
  bitácora y JWT.

`app/geodesia.py` contiene `haversine_km`, que es geometría pura. Así `models.py` no depende de `services/` y no hay
importaciones circulares.

## 4. Qué queda en `schemas.py`

Solo estructura, tipos y límites de formato (longitudes, patrones, `ge`/`le`). Los límites de Ecuador se toman de
`Barrio.LAT_MIN…LNG_MAX`, y el bloqueo vigente que se muestra al administrador sale de `Usuario.bloqueo_vigente`
(`validation_alias`), con el mismo nombre de campo en el JSON (`bloqueado_hasta`).

## 5. Garantías de la refactorización

- **Sin cambios de esquema:** el DDL generado es idéntico al anterior (13 tablas), y `geoheat.db` no se tocó.
- **Sin cambios de contrato:** las respuestas de 17 escenarios (login, KPIs, mapa, rutas, en vivo, What-If, pasos GPS con
  check-in, ingesta con errores, bloqueo) son idénticas byte a byte antes y después, salvo las marcas de tiempo.
- **Pruebas:** la suite tiene 141 pruebas en verde: las 44 de `tests/test_modelos.py` prueban cada método de dominio sin
  base ni HTTP, y las 97 de API que ya existían antes de la refactorización siguen pasando sin cambios.

## 6. Convención para cambios futuros

1. ¿La regla depende solo de los datos de una entidad (o de su agregado inmediato)? Va en `models.py`, con su prueba en `tests/test_modelos.py`.
2. ¿Necesita consultar la base o varias entidades? Va en `services/`, y usa los métodos del modelo.
3. El router solo recibe, autoriza (`requiere`, `exigir_agencia`), delega, audita, hace `commit` y traduce `ReglaDeNegocio` a HTTP.
4. `schemas.py` no decide reglas: si un límite es de negocio, se lee del modelo.
