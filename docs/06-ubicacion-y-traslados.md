# 06 · Ubicación y traslados

## Resumen para el dueño del producto

AORA sabe que no puedes estar en la escuela a la 1 y en el gimnasio a la 1:05. Guardas tus lugares (casa, escuela, gimnasio, trabajo, la panadería) y la app calcula cuánto tardas entre ellos en cada medio de transporte. Al acomodar tu día deja el tiempo de traslado, usa el mejor medio que tengas disponible (si el coche está en el taller, usa transporte público) y te avisa "sal ahora". Si activas la ubicación, al llegar a un lugar te pregunta si ya hiciste lo que tenías que hacer ahí (o lo marca sola, si así lo eliges) y te recuerda cosas al pasar cerca de un lugar. En la web esto solo funciona con la app abierta; la app para teléfono (que se prepara para después) lo hará en segundo plano. **Nunca se guarda tu recorrido**: solo tus lugares.

---

## 1. Lugares

| Campo | Regla |
|---|---|
| `name` | Corto y único por persona ("Casa", "FES Acatlán", "Smart Fit Satélite"). |
| `kind` | `casa`, `escuela`, `trabajo`, `gimnasio`, `tienda`, `otro`. Ayuda a preguntar y a elegir radio. |
| `lat`, `lng`, `address` | Del autocompletado (`places`), de "usar mi ubicación actual" o escritos a mano (sin coordenadas). |
| `radius_m` | Por defecto: casa 100, tienda 75, gimnasio 120, trabajo 150, escuela 250 (campus), otro 150. Rango 50–1000. Editable con un control en el mapa. |
| `google_place_id` | Para actualizar datos sin volver a buscar. |

Una tarea tiene `place_id` (opcional). El intérprete lo asigna si la frase menciona un lugar guardado ("en el gimnasio", "en la escuela", "en casa") por nombre o tipo; la IA puede devolver un código de lugar o un nombre nuevo, que se propone crear en la vista previa. Las categorías sugieren lugar por defecto (escuela → lugar `escuela`, deporte → `gimnasio`) solo si la persona lo confirma una vez ("¿Tus tareas de escuela suelen ser en FES Acatlán?").

## 1b. Lugares que se relacionan solos y traslados que se calculan una vez (1 dic 2026)

**Apodos.** Un lugar puede tener otros nombres (`aliases`, hasta 12), como "la facu", "CU" o "Facultad de Ingeniería".

- **Al dictar:**
  - El intérprete reconoce el nombre o cualquier apodo, empezando por el más largo.
  - Si dices un lugar por su tipo con un nombre propio ("a la Facultad de Ingeniería" teniendo tu Escuela), lo liga a tu lugar de ese tipo y guarda ese nombre como apodo al confirmar la tarea. Lo mismo con "al gimnasio Smart Fit".
- **Haiku:**
  - Ve los apodos en LUGARES (`e=Escuela[la facu|CU]`) y usa el código.
  - Si escribe otro nombre de una escuela, trabajo o gimnasio y solo hay uno de ese tipo, la app lo liga a ese lugar en vez de crear uno repetido.
- **En Ajustes → Lugares** se ven y se editan.

**En qué vas.** Un lugar guarda su medio (`mode`) y lo que tardas desde casa con ese medio (`travelMin`).

1. **Se pregunta una vez.** La primera vez que una tarea, una meta o unas sesiones van a un lugar sin medio, Aura pregunta "¿En qué vas a ir a la escuela?". Hay voz grabada por tipo (`viaje-escuela`, `viaje-trabajo`, `viaje-gimnasio`, `viaje-otro`). Se contesta tocando o hablando, y "camión", "metro" o "Uber" también cuentan.
2. **Se calcula una vez.** Con la respuesta, `estimateTrip` hace una sola consulta a Maps (función `travel`, un par y un medio) de casa a ese lugar. Sin coordenadas o sin mapa, usa las reglas.
3. **Se guarda como tuyo.** La hoja muestra los minutos para ajustarlos ±5 y se guardan en el lugar. Lo de Google solo se guarda 24 h en `travel_times`; el tiempo del lugar es el que tú confirmaste.
4. **Se usa en todo:**
   - `travelBetween` usa el medio del lugar (si ese día lo tienes) y tus minutos entre casa y ese lugar.
   - El motor aparta el viaje desde casa antes de lo primero del día fuera de casa (`leavesHomeInTime`).
   - "Sal a las X" y los avisos `sal_ahora` y `sal_pronto` salen con ese tiempo.

## 2. Onboarding de lugares

```mermaid
flowchart TD
  S["Fin de configurar horario"] --> Q1{"¿Dónde vives?"}
  Q1 -- "buscar / mi ubicación" --> P1["Guardar Casa"]
  Q1 -- "después" --> Q2
  P1 --> Q2{"¿Dónde estudias o trabajas?<br/>(según categorías usadas)"}
  Q2 --> P2["Guardar Escuela / Trabajo"]
  Q2 -- "después" --> Q3
  P2 --> Q3{"¿Vas a algún gimnasio?<br/>(si hay tareas de deporte)"}
  Q3 --> P3["Guardar Gimnasio"]
  Q3 -- "no" --> Q4
  P3 --> Q4{"¿Cómo te mueves?<br/>coche · moto · transporte · bici · a pie"}
  Q4 --> T["transport_modes (enabled)"]
  T --> M["travel: matriz de todos los pares × modos"]
  M --> R["Resumen: 'De casa al gimnasio: 18 min en coche, 35 en transporte'"]
  R --> E["Listo · se pueden editar en Perfil → Lugares"]
```

- Se pregunta en tarjetas, una a la vez, con "Después" siempre visible. Por voz: "vivo en Satélite", "entreno en el Smart Fit de Coyoacán" → reglas `lugar_casa` / `lugar_gimnasio` ([04](04-ia.md) §2.2) → buscador (sin IA).
- Preguntas posteriores, cuando aparecen tareas nuevas: "¿Dónde es 'Natación'?" (una vez por título frecuente), con opción "No me preguntes".
- Modo local: se guardan nombre y dirección como texto; "usar mi ubicación" sí guarda coordenadas (Geolocation es local).

## 3. Matriz de traslados

- **Cuándo se calcula:** al terminar el onboarding, al agregar o mover un lugar (solo pares nuevos), al habilitar un medio, y cuando una fila vence (`expires_at`: 30 días si es regla; para Google, el vencimiento corto que permita su política, ver [05](05-integraciones.md) §8.2).
- **Cuota:** Gratis 10 traslados con Google al mes; Pro 150 ([07](07-modelo-de-negocio.md)). Sin cuota, regla de §4. **Pendiente de decidir:** la matriz del onboarding (5 lugares × 4 destinos × 3 medios = 60 elementos) ya rebasa 10. Propuesta: contar como "traslado" un **par de lugares** (ida y vuelta, todos los medios) y que la matriz inicial del onboarding no cuente; si no, en Gratis se calcula con Google solo el medio principal y el resto por regla.
- **Qué se pide:** para N lugares y M medios habilitados, N × (N − 1) × M elementos (ej.: 5 lugares × 4 × 3 medios = 60 elementos). `travel` agrupa por modo (una llamada a `computeRouteMatrix` por modo, respetando 625 / 100 elementos por llamada) y descuenta de la cuota `travel` del usuario.
- **Direcciones:** A→B y B→A se piden y guardan por separado.
- **Sin llave de Maps o sin coordenadas:** reglas (§4). `source = 'regla'`.
- **Corrección manual:** la persona puede escribir "de casa a la escuela hago 40 minutos en transporte" → regla determinista → `source = 'manual'`, no vence.

## 4. Reglas de traslado (sin Google Maps)

`src/lib/travel/rules.ts`:

| Caso | Duración |
|---|---|
| Mismo lugar, o alguna de las dos actividades sin lugar | 0 (se aplica la holgura normal `gap_min`, 10 min) |
| Lugares distintos **sin** coordenadas | `preferences.default_travel_min` (15 por defecto; la UI sugiere 15–20, permite 5–60) |
| Lugares distintos **con** coordenadas | `ceil5( distancia_km × 1.35 / velocidad × 60 + extra )`, acotado a [5, 120] |

| Medio | Velocidad urbana (km/h) | Extra (min) | Máximo razonable |
|---|---|---|---|
| Coche | 24 | 5 (estacionar) | — |
| Moto | 28 | 3 | — |
| Transporte público | 16 | 8 (espera y caminar) | — |
| Bici | 14 | 2 | 10 km |
| A pie | 4.8 | 0 | 2.5 km |

- `distancia_km` = haversine; 1.35 = factor de desvío urbano.
- **Hora pico** (coche y moto, sin datos de tráfico): ×1.4 entre 07:00–10:00 y 18:00–21:00 de lunes a viernes. Configurable en `preferences` (`peak_multiplier`, confirmar tras implementación).
- **Colchón de llegada:** `preferences.arrival_buffer_min` (5 min) se suma siempre que hay traslado.
- Todos los valores son configurables por la persona (Perfil → Traslados).

## 5. Cambios al motor de agendado

### 5.1 Medio de transporte disponible

```ts
// src/lib/travel/modes.ts
function availableModes(modes: TransportMode[], at: Date): TransportMode[] {
  return modes.filter((m) => m.enabled &&
    (m.available || (m.unavailable_until !== null && new Date(m.unavailable_until) < at)))
}
// Mejor medio = el de menor duración entre los disponibles para ese par y esa fecha;
// empate → menor `rank`. Bici y a pie solo si la distancia está dentro de su máximo.
// Sin medios disponibles → conflicto "No tienes cómo llegar a <lugar>".
```

`maintenance` (diario) pone `available = true` y `unavailable_until = null` cuando la fecha pasó, para que la UI muestre el coche de vuelta; el motor no depende de eso (usa la fecha directamente).

### 5.2 Traslados al colocar una tarea

Se extiende `scheduleTasks` sin cambiar su firma (nuevo parámetro opcional `options: ScheduleOptions`). Para cada hueco candidato del día y cada inicio `s` (en pasos de 15 min):

```text
acts   = actividades ancladas del día con lugar, ordenadas:
         bloques fijos con place_id, tareas agendadas, eventos (lugar null), micro-bloques de
         presencia de tareas desatendidas (en el lugar del recurso), inicio del día en Casa
         (hora de despertar) y regreso a Casa antes de dormir (si home_place_id existe)
prev   = última actividad que termina ≤ s
next   = primera actividad que empieza ≥ s + dur
antes  = traslado(prev.lugar → P, fecha, s)       0 si mismo lugar o alguno es null
despues= traslado(P → next.lugar, fecha, s + dur)
válido si:
   prev.fin + max(gap, antes + colchón)  ≤ s
   s + dur + max(gap, despues + colchón) ≤ next.inicio
   y el regreso a Casa (si es la última del día) llega antes del inicio del sueño
```

- `traslado()` usa `travel_times` (caché local + tabla) o las reglas; nunca llama a la red dentro del ciclo: el cliente precarga la matriz al abrir la app y cuando cambia un lugar.
- La salida agrega `travelBlocks: { fromPlaceId, toPlaceId, mode, startISO, durationMin }[]` derivados (no se guardan) y la explicación: "Colocada el martes a las 18:00 porque es el primer hueco de 1 h 30 con 18 min de traslado desde la escuela en transporte".
- Conflicto nuevo: `"No cabe el traslado de 25 min entre Escuela y Gimnasio"`.
- `capacity.ts` suma los minutos de traslado al ocupado del día.
- **Mover a mano** (arrastre): `findTimeClash` revisa también traslados y devuelve "Ojo: no te da tiempo de llegar desde Escuela (25 min en transporte)".

### 5.3 Tareas desatendidas y recursos

Definiciones: `duration_min` = tiempo de máquina; recurso ocupado en `[t, t + setup + dur + teardown]`; persona ocupada en `[t, t + setup]` y `[t + setup + dur, t + setup + dur + teardown]`, **en el lugar del recurso**.

```text
para cada tarea desatendida U (ordenadas por fecha límite):
  para cada inicio t (pasos de 15 min, desde ahora hasta la fecha límite):
    rango_recurso = [t, t + setup + dur + teardown]
    rechazar si el recurso tiene otro trabajo que se encime (concurrency = 1)
    rechazar si está fuera de resource.available_windows
    rechazar si !runs_overnight y rango_recurso toca la ventana de sueño de la persona
    rechazar si el fin pasa la fecha límite (la entrega presente va después: after_index)
    micro1 = [t, t + setup] en resource.place; micro2 = [fin − teardown, fin] en resource.place
    aceptar si micro1 y micro2 caben en la agenda de la persona con sus traslados (§5.2)
  elegir el primer t válido
```

- **Encadenado:** el siguiente trabajo del mismo recurso puede empezar justo al terminar el anterior; si ambos micro-bloques son seguidos y en el mismo lugar, la persona tiene un solo bloque continuo ("17:00–17:30 en Casa: retirar la de Juan y lanzar la de Ana").
- **Presencia intermedia** (cambiar filamento cada 4 h): no se modela en esta versión; la IA pregunta o pide escalamiento ([04](04-ia.md) §10.2 frase 5). Mejora futura: `checkpoints_min`.
- La vista previa y la semana muestran un carril por recurso.

### 5.4 Sueño y restricciones

- La ventana de sueño de cada noche (`sleep_start_min` → `wake_min`, o `sleep_overrides` del día) se resta como bloque fijo `dormir`.
- `constraints` vigentes en la fecha: `no_antes_de` resta `[inicio del día, start)`, `no_despues_de` resta `[start, fin del día)`, `bloqueo` resta su rango, `recurso_ventana` limita las tareas con ese `resource_id` (o con la etiqueta del recurso) a la ventana, `ventana_categoria` reordena huecos: primero los que caen en la ventana preferida.
- Preferencias: bloques de concentración (una tarea larga se parte en bloques de `focus_block_min` si la persona lo activó), descansos (`break_min` libre después de `break_every_min` de trabajo continuo).

## 6. "Sal ahora"

```text
salida = inicio_tarea − traslado(prev.lugar o lugar actual → lugar_tarea, mejor medio) − colchón (5 min)
avisos: sal_pronto = salida − 5 min; sal_ahora = salida
```

- Se calculan en el cliente al guardar/mover (`src/lib/notifications/schedule.ts`) y se guardan en `notifications` con `dedupe_key = '<task_id>:sal_ahora'`.
- **Tráfico** (coche/moto con llave de Maps): `notify`, 45 min antes de `sal_ahora`, pide una ruta `TRAFFIC_AWARE` con `departureTime`; si la duración cambió más de 5 min, ajusta `send_at` y el texto. Una llamada por aviso (cuota `travel`).
- **Cancelación:** si la tarea se completa, se mueve o se borra; si la detección de llegada confirma que ya estás en el lugar.
- **Texto:** "Sal ahora para llegar al Gimnasio a las 18:00 · 18 min en coche". Acciones: "Abrir en Maps" (`https://www.google.com/maps/dir/?api=1&destination=lat,lng&travelmode=…`), "+15 min".
- Recordatorios `en_ruta` del destino se agregan al cuerpo: "Recuerda: la toalla".

## 7. Detección de llegada

`src/lib/location/arrival.ts` es una función pura (probada con secuencias de posiciones simuladas). `watcher.ts` la alimenta.

### 7.1 Cuándo escucha la ubicación (web)

- Solo si `profiles.location_enabled = true` (opt-in explícito con pantalla que explica para qué) y el permiso del navegador está concedido.
- Solo con la página **visible** (`document.visibilityState === 'visible'`).
- Solo si hay **candidatos**: tareas con lugar cuyo inicio está entre −60 y +120 min, o recordatorios por lugar activos.
- `navigator.geolocation.watchPosition(cb, err, { enableHighAccuracy: false, maximumAge: 60_000, timeout: 30_000 })`. Si un candidato está a < 1 km, se pasa a `enableHighAccuracy: true` por máximo 10 min.
- Se procesa como máximo una posición cada 30 s.

### 7.2 Algoritmo

```text
por cada posición {lat, lng, accuracy, timestamp, speed?}:
  descartar si accuracy > 200 m o si timestamp tiene más de 2 min
  para cada lugar candidato P:
    d = haversine(posición, P)
    dentro = d ≤ P.radius_m  y  accuracy ≤ max(P.radius_m, 100)
    fuera  = d > P.radius_m + 75                         (histéresis)
    estado[P]:
      fuera    → dentro: estado = posible, desde = timestamp
      posible  → dentro y (timestamp − desde) ≥ permanencia(P) y muestras_dentro ≥ 2
                 y (speed es null o speed ≤ 3 m/s): estado = adentro → EVENTO llegada(P)
      posible  → fuera: estado = fuera
      adentro  → fuera dos veces seguidas con ≥ 1 min entre ellas: estado = fuera → EVENTO salida(P)
permanencia(P) = 3 min (5 min si radius_m ≥ 250)
```

```mermaid
stateDiagram-v2
  [*] --> fuera
  fuera --> posible: muestra dentro del radio con buena precisión
  posible --> fuera: muestra fuera (radio + 75 m)
  posible --> adentro: ≥ 3 min y ≥ 2 muestras dentro, velocidad ≤ 3 m/s
  adentro --> fuera: 2 muestras fuera separadas ≥ 1 min
  note right of adentro: al entrar → evento llegada
  note right of fuera: al salir de adentro → evento salida
```

### 7.3 Qué hace la llegada

- Tareas del lugar con inicio en `[inicio − 45 min, fin + 30 min]`, no completadas.
- `autoCompleteOnArrival = 'preguntar'` (por defecto): aviso en pantalla (y notificación local si está en segundo plano en nativo) "Llegaste a Escuela. ¿Ya hiciste 'Ir a la escuela'?" [Sí] [Todavía no]. "Todavía no" silencia esa tarea en esa visita.
- `'automatico'`: completa sola **solo** las tareas con `completion_rule = 'al_llegar'` (se asigna sola a títulos que empiezan con "ir a", "llegar a", "pasar a", "recoger en"); las demás se preguntan. Muestra "Deshacer" 10 s.
- Cancela el `sal_ahora` pendiente de esas tareas.
- La posición se descarta; se guarda solo `completed_at`.

## 8. Recordatorios por lugar

| `trigger` | Se dispara cuando | Permanencia | Enfriamiento |
|---|---|---|---|
| `cerca` | La posición entra a `radius_m` del recordatorio (300 m por defecto), sin importar velocidad. | Ninguna (1 muestra con precisión ≤ 150 m) | 240 min |
| `al_llegar` | Evento llegada al lugar (§7.2). | 3–5 min | Una vez por visita |
| `al_salir` | Evento salida del lugar. | — | Una vez por visita |
| `en_ruta` | (a) Se dispara el `sal_ahora` de una tarea cuyo destino es ese lugar (funciona también con la app cerrada, va en el push); o (b) con la app abierta, la distancia al lugar baja ≥ 300 m en ≥ 3 muestras durante ≥ 2 min con velocidad > 1 m/s. | — | 240 min |

- Se crean por regla ("recuérdame X cuando pase por / llegue a / salga de / vaya para <lugar>") o desde el detalle de una tarea.
- Lugar no guardado ("la panadería"): búsqueda con `places` alrededor de casa o de la posición actual; la persona elige.
- Un recordatorio ligado a una tarea se desactiva cuando la tarea se completa.

## 7b. Visitas que no estaban planeadas

`src/lib/location/visits.ts` y `src/store/useVisitStore.ts`. Se enciende aparte, en Ajustes → Ubicación, y viene apagado.

- **Qué cuenta:** 10 minutos o más en el mismo punto (150 m), sin tarea ni bloque fijo que lo explique 45 minutos antes o después. Tu casa y los lugares silenciados no cuentan.
- **App cerrada:** la web no escucha la ubicación. Si la abres en un lugar y la vuelves a abrir ahí antes de 2 horas, se asume que seguías. Para notarlo todo con el teléfono guardado hace falta la app nativa.
- **Cómo se ve:** bloque gris punteado en el calendario, una lista «¿Registro estas visitas?» y un mensaje en el chat. Un toque la confirma como tarea hecha; si el lugar no tiene nombre, lo pide y puede guardarlo.
- **Lugares desconocidos:** solo si tu casa tiene dirección; si no, estar en casa parecería una visita.
- **Privacidad:** en el dispositivo se guardan la estancia actual y las visitas sin confirmar (un punto y dos horas cada una, no el recorrido). Se borran a los 3 días, al apagar la opción y al cerrar sesión. A la cuenta va solo lo confirmado.

## 9. Batería y privacidad

- **Nada de recorrido:** las posiciones viven en memoria (últimas 5 para `en_ruta`) y nunca se envían al servidor. La única excepción en localStorage son las visitas de §7b, si las encendiste. Se guardan solo eventos (`completed_at`, `location_reminders.last_fired_at`).
- **El servidor no recibe coordenadas** salvo al guardar un lugar a propósito.
- **Batería:** sin candidatos no hay `watchPosition`; precisión baja por defecto; alta solo cerca y por 10 min; procesar cada 30 s; en nativo, geocercas del sistema (no GPS continuo).
- **Transparencia:** Perfil → Privacidad muestra "Ubicación: activa solo con la app abierta / en segundo plano", qué lugares hay y un botón para apagarla.
- **Menores:** para cuentas con edad < 18, la ubicación queda apagada por defecto y la pantalla de activación lo indica ([08](08-seguridad-y-privacidad.md)).

## 10. Web vs. nativo

| Capacidad | Web / PWA | Nativo (Capacitor, fase C) |
|---|---|---|
| Ubicación con la app abierta | Sí (Geolocation) | Sí (`@capacitor/geolocation`) |
| Ubicación en segundo plano | **No** | Sí, con permiso "Siempre" (iOS) / `ACCESS_BACKGROUND_LOCATION` (Android) |
| Geocercas del sistema | No | iOS: hasta 20 regiones por app; Android: hasta 100 geocercas por app |
| Completar al llegar con la app cerrada | No | Sí (geocerca → notificación local con acciones) |
| "Sal ahora" con la app cerrada | Sí (Web Push; iOS solo PWA instalada, 16.4+) | Sí (push nativo FCM/APNs o notificación local programada) |
| Recordatorio "cerca" con la app cerrada | No | Sí (geocerca) |
| Calendario del teléfono | No | EventKit (iOS) / CalendarContract (Android) |
| Voz | Web Speech API (Chrome, Safari) | Reconocimiento del sistema (plugin) |

## 11. Plan para la app nativa (Capacitor)

Se deja preparado; se construye en la fase C ([12](12-hoja-de-ruta.md)).

1. `npm i @capacitor/core @capacitor/cli && npx cap init AORA app.aoraa.task --web-dir dist` (id de app a confirmar con el dueño).
2. `npx cap add ios` y `npx cap add android`; `BASE_PATH=/` para el bundle nativo.
3. Plugins: `@capacitor/geolocation`, `@capacitor/local-notifications`, `@capacitor/push-notifications`, `@capacitor/app`, `@capacitor/preferences`; geocercas en segundo plano con un plugin de background geolocation (evaluar opciones de la comunidad y de pago; requisito: geocercas del sistema, no GPS continuo).
4. **Selección de geocercas:** el cliente registra como máximo 20 (límite de iOS): lugares con tareas en las próximas 24 h + recordatorios activos, ordenados por cercanía en el tiempo. Se recalculan al abrir la app y cuando llega un push silencioso de cambio de agenda.
5. **Permisos y textos:** `NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysAndWhenInUseUsageDescription` ("AORA usa tu ubicación para avisarte al llegar a tus lugares y recordarte cosas cerca de ellos. No guarda tu recorrido."); en Android, declaración de ubicación en segundo plano en Play Console con video.
6. **Push nativo:** `push_subscriptions` agrega `kind` (`webpush` | `fcm` | `apns`) y `notify` envía por el canal correspondiente; requiere proyecto de Firebase y llave APNs (secretos `FCM_SERVICE_ACCOUNT_JSON`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`; confirmar tras implementación).
7. **Auth:** deep link `app.aoraa.task://auth-callback` agregado a las URLs de redirección de Supabase; OAuth de integraciones abre el navegador del sistema y vuelve por deep link.
8. **Mismo código:** `src/lib/location/*` detecta `Capacitor.isNativePlatform()` y usa geocercas; la lógica de `arrival.ts` sigue igual para el primer plano.

## 1c. Elegir el lugar en un mapa (2 dic 2026)

Cuando le dices a Aura dónde queda un lugar ("mi escuela está en Ciudad Universitaria"), o tocas el ícono de mapa en Ajustes → Lugares, se abre **"¿Dónde queda…?"** (`src/components/places/PlacePickerSheet.tsx`):

- Arriba, el buscador (Google, función `places`) con lo que dijiste; debajo, hasta 5 lugares encontrados para elegir.
- Un mapa pequeño (`MapPicker.tsx`, Leaflet con mapas de OpenStreetMap) con el punto: se mueve tocando el mapa o arrastrándolo.
- **Guardar aquí** guarda la dirección y el punto; si ya sabe en qué vas, calcula una vez cuánto tardas. Se puede deshacer.

El mapa es de OpenStreetMap (gratis, con su atribución) porque mostrar Google Maps en el navegador pide otra llave aparte; la búsqueda y las direcciones siguen siendo de Google.

