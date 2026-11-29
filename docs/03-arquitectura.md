# 03 · Arquitectura

## Resumen para el dueño del producto

AORAA tiene dos partes. **La app** (lo que ves en el navegador o en el teléfono) hace casi todo: entiende frases sencillas, acomoda el horario, calcula la carga y detecta cuando llegas a un lugar. **El servidor** es Supabase: guarda tus datos con seguridad (cada persona solo puede ver lo suyo), maneja las cuentas, guarda en secreto las llaves de la IA, de Google Maps y de los calendarios, y manda las notificaciones a la hora correcta. Si no hay servidor configurado, la app trabaja sola en **modo local**, como hoy. Este documento describe las piezas, cómo se conectan, todas las tablas de la base de datos y qué pasa paso a paso en los flujos más importantes.

---

## 1. Principios de arquitectura

1. **Cliente primero.** El motor de agendado, el intérprete, la carga, la recurrencia, el estado de las tareas y la detección de llegada corren en el dispositivo. El servidor guarda, protege, sincroniza, notifica y guarda los secretos.
2. **Funciona sin llaves.** Cada capacidad del servidor tiene un camino sin servidor (modo local) o un respaldo por reglas.
3. **Secretos solo en Edge Functions.** El navegador solo conoce `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` y `VITE_VAPID_PUBLIC_KEY`, que son públicos por diseño.
4. **Seguridad por filas (RLS) en todas las tablas.** Las tablas de servicio no tienen políticas para clientes.
5. **Un solo motor.** Toda decisión de "dónde va esta tarea" pasa por `src/lib/scheduler.ts` (deuda técnica de `00`).
6. **Estado derivado.** El estado de una tarea no se guarda: se calcula (§6).

## 2. Componentes

```mermaid
flowchart TB
  subgraph Cliente["Navegador / PWA / Capacitor"]
    UI["Pantallas React<br/>(src/screens, src/components)"]
    Store["Estado Zustand<br/>(useAppStore + outbox)"]
    subgraph Dominio["Dominio puro (src/lib)"]
      Parser["parser.ts<br/>+ confianza"]
      Rules["ai/profileRules.ts<br/>reglas de perfil y restricciones"]
      Sched["scheduler.ts<br/>traslados, recursos, sueño"]
      Cap["capacity.ts"]
      Rec["recurrence.ts"]
      Status["status.ts"]
      TravelR["travel/rules.ts"]
    end
    Router["ai/router.ts<br/>¿hace falta IA?"]
    Cloud["cloud/*<br/>supabase-js, repos, sync"]
    Loc["location/*<br/>watcher, llegada, cercanía"]
    SW["Service worker<br/>caché + push"]
  end

  subgraph Supabase["Supabase"]
    Auth["Auth<br/>Google · Apple · correo · anónima"]
    PG[("Postgres + RLS")]
    RT["Realtime"]
    subgraph Fn["Edge Functions (Deno)"]
      FAI["ai"]
      FTravel["travel"]
      FPlaces["places"]
      FOAuth["oauth-start / oauth-callback"]
      FSync["sync-google · sync-classroom · sync-microsoft<br/>sync-notion · sync-todoist · sync-apple"]
      FHooks["webhook-google · webhook-microsoft<br/>webhook-notion · webhook-todoist"]
      FICS["ics"]
      FNotify["notify"]
      FWeekly["weekly-review"]
      FAcc["account"]
      FMaint["maintenance"]
      FBill["billing-webhook"]
    end
    Cron["pg_cron + pg_net"]
    Vault["Vault<br/>(llave de servicio para cron)"]
  end

  subgraph Externos["Servicios externos"]
    Claude["Anthropic API<br/>Haiku 5.5 / Sonnet 5.5"]
    GMaps["Google Maps Platform<br/>Routes · Places · Geocoding"]
    GAPI["Google Calendar · Classroom · Tasks"]
    MSG["Microsoft Graph"]
    Notion["Notion API"]
    Todoist["Todoist API"]
    ICloud["iCloud CalDAV"]
    Push["Servicios Web Push<br/>(FCM, APNs web, Mozilla)"]
    Pay["Proveedor de pago<br/>(ver 07)"]
  end

  UI --> Store --> Dominio
  UI --> Router --> Parser & Rules
  Router -->|"solo si hace falta"| FAI
  Store --> Cloud --> PG & RT & Auth
  Loc --> Store
  Cloud --> FTravel & FPlaces & FOAuth & FAcc
  FAI --> Claude
  FTravel & FPlaces --> GMaps
  FOAuth & FSync --> GAPI & MSG & Notion & Todoist & ICloud
  GAPI & MSG & Notion & Todoist -->|"webhooks"| FHooks --> FSync
  Cron -->|"cada minuto"| FNotify --> Push --> SW
  Cron --> FSync & FWeekly & FMaint
  FWeekly -->|"Message Batches"| Claude
  Pay --> FBill --> PG
  Fn --> PG
```

### Responsabilidades

| Componente | Hace | No hace |
|---|---|---|
| Dominio (`src/lib`) | Interpretar, agendar, calcular carga, traslados por regla, recurrencia, estado, detección de llegada. Funciones puras y probadas. | Red, almacenamiento, secretos. |
| `ai/router.ts` | Decide sin IA / Haiku / Sonnet; arma la agenda compacta; aplica la respuesta con el motor. | Guardar cuotas (eso es del servidor). |
| `cloud/*` | Sesión, repositorios por tabla, cola sin conexión, Realtime, migración local → nube. | Lógica de negocio. |
| Edge `ai` | Auth, bloqueo, límite por minuto, cuota, caché, llamada a Claude, validación, `ai_usage`. | Agendar (devuelve datos; el cliente agenda). |
| Edge `travel` / `places` | Proxy de Google Maps con caché y la llave en secreto. | Guardar recorridos. |
| Edge `oauth-*`, `sync-*`, `webhook-*` | OAuth, tokens cifrados, sincronización incremental, conflictos. | Exponer tokens al cliente. |
| Edge `notify` | Enviar Web Push programados; recalcular "sal ahora" con tráfico. | Decidir horarios (los decide el cliente al guardar). |
| Edge `maintenance` | Diario: expandir recurrencias 21 días, vencer `unavailable_until`, renovar canales de webhooks, limpiar `ai_cache`, `oauth_states` y `travel_times` vencidos. | — |
| Edge `account` | Exportar, borrar, importar datos locales. | — |

## 3. Despliegue

```mermaid
flowchart LR
  Dev["Repositorio GitHub<br/>rama main"] -->|"push"| GHA["GitHub Actions<br/>ci.yml · deploy.yml"]
  GHA -->|"npm test + build<br/>con VITE_* desde secrets"| Pages["GitHub Pages<br/>tonyluno9.github.io/aoraapp"]
  GHA -.->|"opcional: supabase db push<br/>+ functions deploy"| SB
  subgraph SB["Proyecto Supabase (región us-east-1 sugerida)"]
    DB[("Postgres 15+<br/>pg_cron · pg_net · Vault")]
    Edge["Edge Runtime (Deno)<br/>funciones globales"]
    AuthS["Auth"]
    RTS["Realtime"]
  end
  User["Teléfono / navegador"] -->|"HTTPS estático"| Pages
  User -->|"supabase-js (anon key + JWT)"| SB
  Edge -->|"HTTPS con secretos"| Ext["Anthropic · Google · Microsoft<br/>Notion · Todoist · iCloud · Push"]
  Native["Capacitor iOS / Android<br/>(fase C)"] -->|"mismo bundle web"| SB
```

- **Frontend:** estático en GitHub Pages bajo `/aoraapp/` (`BASE_PATH`), con `404.html` para rutas de React Router (ya existe en `deploy.yml`).
- **Región de Supabase:** no hay región en México; se sugiere `us-east-1` (Virginia) o `us-west-1` por latencia desde México (~50–80 ms). Decide el dueño al crear el proyecto ([10](10-puesta-en-marcha.md)).
- **Edge Functions:** se despliegan con `supabase functions deploy`. Las que reciben llamadas de terceros (`oauth-callback`, `webhook-*`, `ics`, `billing-webhook`) se despliegan con `--no-verify-jwt` y validan su propia firma.
- **Despliegue automático de Supabase desde Actions:** opcional, fase A no lo exige (se despliega a mano desde la CLI).

## 4. Modos: local y nube

| | **Modo local** | **Modo nube** |
|---|---|---|
| Se activa | Sin `VITE_SUPABASE_URL` o sin `VITE_SUPABASE_ANON_KEY` | Con ambas variables |
| Datos | `localStorage` (`aoraa-task`, versión de store) | Postgres; copia local en el store + cola de salida |
| Cuenta | Acceso simulado (como hoy) | Supabase Auth (Google, Apple, correo, anónima) |
| Intérprete | Determinista | Determinista + enrutador de IA |
| IA | No | Sí, con cuotas |
| Traslados | Reglas (15 min por defecto, o por distancia si hay coordenadas escritas a mano) | Google Routes con caché; reglas si falta la llave |
| Conexiones | Simuladas (como hoy) | Reales |
| Notificaciones | Locales con la app abierta | Web Push |
| Ubicación | Sí (es del dispositivo) | Sí |

Detección (en `src/lib/cloud/mode.ts`, confirmar tras implementación):

```ts
export const CLOUD_ENABLED = Boolean(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY,
)
```

Supabase está migrando de "anon key" a "publishable key" (`sb_publishable_…`). Cualquiera de las dos funciona en `VITE_SUPABASE_ANON_KEY`; el nombre de la variable no cambia.

### 4.1 Sincronización en modo nube

- **Lectura inicial:** al iniciar sesión se cargan las tablas del usuario (tareas de −30 a +60 días, más pendientes sin fecha) y se suscribe a Realtime (`postgres_changes` filtrado por `user_id`).
- **Escritura optimista:** cada acción del store cambia el estado local y agrega una operación a la **outbox** (`localStorage` `aoraa-outbox`): `{op: 'upsert'|'delete', table, row, baseVersion}`.
- **Envío:** la outbox se vacía en orden cuando hay red. `update … where id = $1 and version = $2`; si afecta 0 filas, hay conflicto: se trae la fila del servidor y se combinan por campo (gana el `updated_at` más reciente por campo editable; `completed_at` gana si cualquiera lo tiene).
- **IDs:** UUID v4 generados en el cliente (`crypto.randomUUID()`), así las inserciones sin conexión no chocan.
- **Borrado:** lógico (`deleted_at`) para que los otros dispositivos y los sincronizadores se enteren; `maintenance` purga a los 30 días.

## 5. Modelo de datos

Todas las tablas están en el esquema `public`, con `user_id uuid not null references auth.users(id) on delete cascade` salvo donde se indica. Tiempos en `timestamptz` (UTC); minutos del día en `smallint` (0–1439) interpretados en la zona horaria del perfil. Las migraciones viven en `supabase/migrations/` (ver §9).

### 5.1 Diagrama entidad-relación

```mermaid
erDiagram
  plans ||--o{ plan_quotas : "define"
  plans ||--o{ profiles : "plan de"
  profiles ||--|| preferences : "tiene"
  profiles ||--|| availability : "tiene"
  profiles ||--o{ fixed_blocks : "tiene"
  profiles ||--o{ places : "guarda"
  profiles ||--o{ transport_modes : "usa"
  profiles ||--o{ resources : "posee"
  profiles ||--o{ constraints : "declara"
  profiles ||--o{ tasks : "planea"
  profiles ||--o{ sleep_logs : "registra"
  profiles ||--o{ integrations : "conecta"
  profiles ||--o{ push_subscriptions : "recibe en"
  profiles ||--o{ notifications : "programa"
  profiles ||--o{ location_reminders : "crea"
  profiles ||--o{ weekly_reviews : "recibe"
  profiles ||--o{ ai_usage : "consume"
  profiles ||--o| ai_blocks : "puede tener"
  profiles ||--o{ usage_counters : "cuenta"
  places ||--o{ travel_times : "origen"
  places ||--o{ travel_times : "destino"
  places ||--o{ tasks : "lugar de"
  places ||--o{ resources : "ubica"
  places ||--o{ location_reminders : "dispara"
  resources ||--o{ tasks : "ejecuta"
  resources ||--o{ constraints : "limita"
  tasks ||--o{ tasks : "subtarea / instancia"
  tasks ||--o{ task_shares : "se comparte"
  tasks ||--o{ external_links : "se vincula"
  tasks ||--o{ notifications : "avisa"
  integrations ||--|| integration_tokens : "secretos"
  integrations ||--o{ external_links : "vincula"
  weekly_reviews }o--o| ai_batches : "redactado en"

  plans {
    text id PK "anonimo | gratis | pro"
    text name
    numeric price_mxn_month "de 07"
    boolean active
  }
  plan_quotas {
    text plan_id PK,FK
    text action PK "bolsa: frase, replan, analyze_day, escalation, weekly_review, travel, travel_traffic, all"
    text period PK "minuto | dia | semana | mes"
    int limit_count
    numeric cost_cap_usd "solo action=all, period=mes"
  }
  profiles {
    uuid id PK,FK "auth.users.id"
    text display_name
    smallint age "13 a 120"
    text timezone "America/Mexico_City"
    text occupation
    text plan_id FK "solo servicio"
    timestamptz plan_renews_at "solo servicio"
    text billing_customer_id "solo servicio"
    smallint sleep_target_min "480"
    smallint sleep_start_min "1380 = 23:00"
    smallint wake_min "420 = 07:00"
    jsonb sleep_overrides "por día de semana"
    text auto_complete_on_arrival "preguntar | automatico"
    boolean location_enabled
    uuid home_place_id FK
    timestamptz guardian_consent_at "menores"
    timestamptz onboarded_at
  }
  preferences {
    uuid user_id PK,FK
    text theme "sistema | claro | oscuro"
    smallint gap_min "10"
    smallint focus_block_min "90"
    smallint break_every_min "120"
    smallint break_min "15"
    smallint default_travel_min "15"
    smallint arrival_buffer_min "5"
    jsonb preferred_windows "categoria -> ventanas"
    jsonb learned_durations "titulo normalizado -> min"
    jsonb notification_settings
    boolean ai_weekly_review
  }
  availability {
    uuid user_id PK,FK
    smallint_array days "0 dom a 6 sab"
    smallint start_min
    smallint end_min
  }
  fixed_blocks {
    uuid id PK
    uuid user_id FK
    text label
    text kind "fijo | dormir | turno"
    smallint_array days
    smallint start_min
    smallint end_min
    uuid place_id FK
    date valid_from
    date valid_until
  }
  places {
    uuid id PK
    uuid user_id FK
    text name
    text kind "casa, escuela, trabajo, gimnasio, tienda, otro"
    text address
    float8 lat
    float8 lng
    int radius_m "150"
    text google_place_id
  }
  transport_modes {
    uuid id PK
    uuid user_id FK
    text mode "coche, moto, transporte_publico, bici, a_pie"
    boolean enabled "la persona lo tiene"
    boolean available
    timestamptz unavailable_until
    text note
    smallint rank
  }
  travel_times {
    uuid from_place_id PK,FK
    uuid to_place_id PK,FK
    text mode PK
    uuid user_id FK
    smallint duration_min
    int distance_m
    text source "google | regla | manual"
    timestamptz computed_at
    timestamptz expires_at "regla 30 dias, google corto"
  }
  resources {
    uuid id PK
    uuid user_id FK
    text name "Impresora 3D, Claude"
    text kind "maquina, herramienta, servicio, espacio"
    uuid place_id FK
    smallint concurrency "1"
    boolean runs_overnight
    jsonb available_windows "null = siempre"
  }
  constraints {
    uuid id PK
    uuid user_id FK
    text kind "no_antes_de, no_despues_de, bloqueo, recurso_ventana, ventana_categoria"
    uuid resource_id FK
    text category
    smallint start_min
    smallint end_min
    smallint_array days
    timestamptz valid_from
    timestamptz valid_until
    text source "regla | ia | manual"
    text source_text "max 200"
  }
  tasks {
    uuid id PK
    uuid user_id FK
    text title
    text notes
    text category
    text priority
    smallint duration_min "5 a 1440"
    boolean duration_estimated
    timestamptz scheduled_at
    timestamptz deadline
    date preferred_day
    boolean locked
    text source "voz, texto, manual, calendario, integracion, ia"
    uuid place_id FK
    text attendance "presente | desatendida"
    uuid resource_id FK
    smallint setup_min
    smallint teardown_min
    uuid parent_id FK "subtarea"
    uuid series_id FK "instancia de serie"
    jsonb recurrence "solo en la serie"
    date occurrence_date
    boolean is_exception
    text completion_rule "manual | al_llegar"
    smallint reminder_min
    timestamptz completed_at
    timestamptz deleted_at
    int version
    timestamptz updated_at
  }
  task_shares {
    uuid id PK
    uuid task_id FK
    uuid owner_id FK
    uuid shared_with_user_id FK
    citext shared_with_email
    text role "ver | editar"
    text status "pendiente, aceptada, rechazada"
    text shared_completion "individual | conjunta"
    timestamptz recipient_completed_at
  }
  sleep_logs {
    uuid id PK
    uuid user_id FK
    date night_of
    timestamptz slept_at
    timestamptz woke_at
    smallint duration_min
    smallint quality "1 a 5"
    text source "manual, pregunta, frase"
  }
  integrations {
    uuid id PK
    uuid user_id FK
    text provider "google_calendar, google_classroom, google_tasks, microsoft_calendar, microsoft_todo, notion, todoist, apple_caldav, apple_ics"
    text status "conectando, conectada, error, revocada"
    text account_label
    text_array scopes
    jsonb settings "calendarios, base Notion, mapeo"
    timestamptz last_synced_at
    text last_error
  }
  integration_tokens {
    uuid integration_id PK,FK
    uuid user_id FK
    bytea access_token_enc
    bytea refresh_token_enc
    timestamptz token_expires_at
    smallint key_version
    jsonb sync_state "syncToken, deltaLink, cursor"
    jsonb watch "canal, expiracion"
    text feed_token_hash "solo apple_ics"
  }
  external_links {
    uuid id PK
    uuid user_id FK
    uuid integration_id FK
    uuid task_id FK
    text external_id
    text external_parent_id
    text etag
    timestamptz external_updated_at
    text last_synced_hash
    text direction "entrada, salida, ambos"
    jsonb conflict
  }
  ai_usage {
    bigint id PK
    uuid user_id FK "null al borrar cuenta"
    text action
    text model
    text status "ok, cache, error, off_topic, quota, rate_limited, blocked, refusal, invalid"
    int input_tokens
    int output_tokens
    int cache_read_tokens
    int cache_write_tokens
    numeric cost_usd
    int latency_ms
    boolean escalated
    boolean batch
    numeric parser_confidence
    timestamptz created_at
  }
  ai_cache {
    text key PK "sha256"
    uuid user_id FK "null = global"
    text action
    text model
    jsonb response
    int hits
    timestamptz expires_at
  }
  ai_blocks {
    uuid user_id PK,FK
    smallint strikes
    timestamptz window_started_at
    timestamptz blocked_until
    text reason
  }
  usage_counters {
    uuid user_id PK,FK
    text action PK
    text period PK
    timestamptz period_start PK
    int count
    numeric cost_usd
  }
  push_subscriptions {
    uuid id PK
    uuid user_id FK
    text endpoint "unico"
    text p256dh
    text auth
    text user_agent
    smallint failures
    timestamptz last_used_at
  }
  notifications {
    uuid id PK
    uuid user_id FK
    uuid task_id FK
    text kind "recordatorio, sal_pronto, sal_ahora, llegada, cercania, sobrecarga_manana, resumen, repaso, compartida, conflicto"
    timestamptz send_at
    timestamptz sent_at
    timestamptz canceled_at
    jsonb payload "title, body, url"
    text dedupe_key "unico"
  }
  location_reminders {
    uuid id PK
    uuid user_id FK
    uuid task_id FK
    uuid place_id FK
    text trigger "cerca, al_llegar, al_salir, en_ruta"
    int radius_m "300"
    text message
    boolean active
    smallint cooldown_min "240"
    timestamptz last_fired_at
    timestamptz valid_until
  }
  weekly_reviews {
    uuid id PK
    uuid user_id FK
    date week_start
    jsonb stats
    text summary
    text ai_batch_id FK
    text status "calculado, en_batch, listo, sin_ia"
  }
  ai_batches {
    text id PK "id de Anthropic"
    text kind "weekly_review"
    text status
    int request_count
    timestamptz ended_at
  }
  oauth_states {
    text state PK
    uuid user_id FK
    text provider
    text code_verifier
    text redirect_to
    timestamptz expires_at "10 min"
  }
```

### 5.2 Notas por tabla

- **`profiles`** se crea con un trigger `on auth.users insert` (`handle_new_user`) junto con `preferences` y `availability` por defecto. El plan de un usuario anónimo es `anonimo` (se detecta con `auth.jwt() ->> 'is_anonymous'`); al convertirse en cuenta permanente, un trigger lo pasa a `gratis`.
- **`tasks`**: una **serie** recurrente es una fila con `recurrence` no nulo y sin `occurrence_date`; sus **instancias** tienen `series_id` y `occurrence_date` (índice único `(series_id, occurrence_date)`). Una instancia editada tiene `is_exception = true` y la expansión no la vuelve a tocar. Formato de `recurrence`:
  ```json
  { "freq": "weekly", "interval": 1, "by_day": [1, 3, 5], "by_month_day": null,
    "time_min": 420, "until": "2027-06-30", "count": null }
  ```
  `freq`: `daily` | `weekly` | `monthly`. Equivale a un subconjunto de RRULE (`FREQ`, `INTERVAL`, `BYDAY`, `BYMONTHDAY`, `UNTIL`, `COUNT`) para poder exportarlo tal cual a ICS y a Google/Microsoft.
- **Subtareas:** `parent_id`. La madre no se agenda (`scheduled_at null`) y se considera completada cuando todas sus hijas lo están (derivado).
- **Tareas desatendidas:** `attendance = 'desatendida'` exige `resource_id` (check). En ellas `duration_min` es el **tiempo de máquina** (lo que la persona dice: "tarda 8 horas"); el recurso queda ocupado `setup_min + duration_min + teardown_min` y la persona solo `setup_min` al inicio y `teardown_min` al final ([06](06-ubicacion-y-traslados.md) §5.3).
- **Eventos externos:** `locked = true`, `source = 'calendario'` o `'integracion'`, vínculo en `external_links`. Sustituye a `externalOrigin` del prototipo.
- **`constraints`** con `valid_until` pasado se ignoran; `maintenance` las borra a los 7 días.
- **`travel_times`**: llave primaria `(from_place_id, to_place_id, mode)`; se guarda en una sola dirección por par y modo (A→B y B→A son filas distintas, pueden diferir).
- **`usage_counters`** se escribe solo con la función `consume_quota()` (security definer) para que sea atómico.
- **`integration_tokens`** guarda también el estado de sincronización (`sync_state`, `watch`) porque es información de servicio que el cliente no debe leer ni escribir.
- **Índices principales:** `tasks (user_id, scheduled_at)`, `tasks (user_id, deadline) where completed_at is null and deleted_at is null`, `tasks (series_id, occurrence_date) unique`, `notifications (send_at) where sent_at is null and canceled_at is null`, `ai_usage (user_id, created_at)`, `ai_usage (created_at)`, `external_links (integration_id, external_id) unique`, `places (user_id)`, `task_shares (shared_with_user_id)`, `task_shares (shared_with_email) where shared_with_user_id is null`.

### 5.3 Funciones SQL

| Función | Tipo | Qué hace |
|---|---|---|
| `handle_new_user()` | trigger, security definer | Crea `profiles`, `preferences`, `availability`. |
| `handle_user_converted()` | trigger, security definer | Al convertir una cuenta anónima en permanente, pasa `anonimo` → `gratis`. |
| `consume_quota(p_user uuid, p_action text, p_cost numeric default 0, p_amount int default 1, p_user_cap numeric default null, p_global_cap numeric default null) returns jsonb` | security definer, solo `service_role` | Traduce la acción a su bolsa (`quota_bucket`) y revisa el límite por minuto (`all/minuto`, solo IA), el tope de costo del mes (plan y `p_user_cap`), el tope global (`p_global_cap`, tabla `usage_global`) y cada periodo de la bolsa. Si algo se pasa devuelve `{ok:false, reason, bucket, resets_at, retry_after_s}` (`reason`: `rate_limited`, `quota_exceeded`, `cost_cap`, `not_in_plan`); si no, incrementa todo en la misma transacción y devuelve `{ok:true, bucket, remaining, resets_at}`. Sin fila de cuota para la bolsa: falla cerrado. |
| `refund_quota(p_user, p_action, p_amount default 1)` | security definer, solo `service_role` | Devuelve unidades (caché, error del proveedor, salida vacía). El límite por minuto no se devuelve. |
| `record_ai_cost(p_user, p_cost)` | security definer, solo `service_role` | Suma el costo real a `usage_counters (all, mes)` y a `usage_global`. |
| `register_strike(p_user, p_reason) returns timestamptz` | security definer, solo `service_role` | Guarda el strike en `ai_strikes`: 3 en 10 min → 15 min; 10 en 24 h → 24 h; 3.er bloqueo de 24 h en 30 días → `revision`. Devuelve `blocked_until` o null. |
| `quota_bucket(text)`, `quota_period_start(text, timestamptz)`, `quota_period_end(text, timestamptz)` | puras | Bolsa de una acción y periodos en `America/Mexico_City` (día, semana desde el lunes, mes). |
| `report_local_captures(p_count int)` | security definer, `authenticated` | Suma capturas resueltas sin IA (`usage_counters`, acción `local_capture`). |
| `start_pro_trial() returns timestamptz` | security definer, `authenticated` | Prueba de 14 días de Pro, una vez por cuenta permanente. |
| `task_status(t tasks, p_now timestamptz default now(), p_tz text default 'America/Mexico_City') returns text` | stable | Estado derivado (§6) para vistas y para `notify`. |
| `accept_share(p_share uuid) returns boolean` | security definer | Liga una invitación por correo al usuario actual. |
| `is_task_visible(p_task)`, `can_edit_task(p_task)`, `owns_task(p_task)` | stable, security definer | Visibilidad, edición (rol `editar`) y propiedad de una tarea; las usan las políticas RLS. |
| `enqueue_task_sync()` | trigger, security definer | Encola en `sync_queue` (una fila por tarea e integración de dos sentidos) los cambios de tareas no bloqueadas; ignora lo que escribe el servicio. |
| `cancel_task_notifications()` | trigger, security definer | Al completar o borrar una tarea cancela sus avisos y desactiva sus recordatorios por lugar. |
| `claim_due_notifications(p_limit int)` | security definer, solo `service_role` | Reserva los avisos que tocan con `for update skip locked` (lo usa `notify`). |
| `invoke_edge_function(name, body)`, `dispatch_sync_queue()`, `schedule_aoraa_jobs()`, `unschedule_aoraa_jobs()` | security definer, solo servicio / SQL Editor | Llamadas de `pg_cron` a las funciones con los secretos de Vault, y alta/baja de los jobs. |

**Agregado en la implementación.** Tablas de servicio sin políticas RLS: `sync_queue`, `webhook_events`, `ai_strikes`, `ai_block_events`, `usage_global`. Columnas: `profiles.billing_provider`, `billing_subscription_id`, `trial_started_at`; `preferences.peak_multiplier`, `ai_enabled`; `integrations.error_count`, `next_retry_at`; `notifications.attempts`, `claimed_until`, `traffic_checked_at`; `weekly_reviews.content`; `ai_batches.collected_at`. `transport_modes.mode` y `travel_times.mode` usan `coche, moto, transporte_publico, bici, a_pie`; el contrato de funciones usa `coche, moto, transporte, bici, pie` y `travel` traduce. `integrations.provider` usa los ids del contrato (`microsoft` en lugar de `microsoft_calendar` y `microsoft_todo`). `notifications.dedupe_key` es único por persona (`unique (user_id, dedupe_key)`). Migraciones con los nombres de §9.

### 5.4 Resumen de seguridad por filas (RLS)

RLS activada en **todas** las tablas. "Propio" = `user_id = auth.uid()`.

| Tabla | select | insert | update | delete | Notas |
|---|---|---|---|---|---|
| `plans` | todos (autenticados) | — | — | — | Catálogo. |
| `plan_quotas` | todos (autenticados) | — | — | — | Para mostrar "te quedan X". Escribe solo el administrador (service role / SQL editor). |
| `profiles` | propio (`id = auth.uid()`) | trigger | propio, **solo columnas permitidas** (`grant update (display_name, age, timezone, occupation, sleep_*, auto_complete_on_arrival, location_enabled, home_place_id, onboarded_at, guardian_consent_at)`) | — (vía `account`) | `plan_id`, `plan_renews_at`, `billing_customer_id` solo servicio. |
| `preferences`, `availability` | propio | trigger | propio | — | |
| `fixed_blocks`, `places`, `transport_modes`, `resources`, `constraints`, `sleep_logs`, `location_reminders` | propio | propio (`with check user_id = auth.uid()`) | propio | propio | |
| `travel_times` | propio | servicio | servicio | propio (al borrar lugar, cascada) | El cliente solo lee; `travel` escribe. Lugares de otro usuario nunca se cruzan. |
| `tasks` | propio **o** compartida aceptada (`is_task_visible(id)`) | propio | propio **o** compartida con rol `editar` (no puede cambiar `user_id`) | propio | Las compartidas se leen; el receptor marca su avance en `task_shares`. |
| `task_shares` | dueño o receptor (`owner_id = auth.uid() or shared_with_user_id = auth.uid()`) | dueño de la tarea | dueño (rol, revocar); receptor (solo `status`, `recipient_completed_at`) | dueño | Invitación por correo se liga con `accept_share`. |
| `integrations` | propio | servicio | propio, solo `settings` | propio (dispara revocación vía `account`/`sync-*`) | |
| `integration_tokens` | **ninguno** | servicio | servicio | servicio | Sin políticas: solo `service_role`. |
| `external_links` | propio | servicio | servicio (el cliente resuelve conflictos con `sync-*` acción `resolve`) | servicio | |
| `oauth_states`, `ai_cache`, `ai_batches` | **ninguno** | servicio | servicio | servicio | |
| `ai_usage` | propio | servicio | — | — | Para "tu uso de IA". |
| `ai_blocks` | propio | servicio | servicio | servicio | |
| `usage_counters` | propio | servicio | servicio | servicio | |
| `push_subscriptions` | propio | propio | propio | propio | |
| `notifications` | propio | propio (el cliente programa recordatorios y "sal ahora") | propio (cancelar) | propio | `notify` (servicio) marca `sent_at`. |
| `weekly_reviews` | propio | servicio | — | propio | |

Pruebas de RLS con pgTAP en `supabase/tests/` ([11](11-pruebas.md)).

## 6. Estado de una tarea (derivado)

El prototipo guarda `status` y lo corrige con `refreshStatuses()`. En la nueva versión **no se guarda**: `src/lib/status.ts` lo calcula a partir de los datos (mismas reglas que hoy en `useAppStore.refreshStatuses`), y la columna desaparece en la nube. En modo local se conserva `status` en el JSON por compatibilidad, pero la UI lee siempre `deriveStatus(task, now)`.

```ts
// Reglas (en orden):
// 1. completed_at != null                                   → 'completada'
// 2. deadline < now                                          → 'vencida'
// 3. !locked && scheduled_at < inicio de hoy                 → 'vencida'  (se pasó sin hacerse)
// 4. scheduled_at != null                                    → 'programada'
// 5. si no                                                    → 'pendiente'
// Subtareas: una madre está 'completada' si todas sus hijas lo están.
// Bloqueadas (eventos externos) que ya pasaron: 'programada' (simplemente ocurrieron).
```

```mermaid
stateDiagram-v2
  [*] --> pendiente: se crea sin hora
  [*] --> programada: se crea con hora / el motor la coloca
  pendiente --> programada: motor o persona le da hora
  programada --> pendiente: se le quita la hora
  programada --> programada: se mueve (arrastre, sugerencia, replan)
  programada --> vencida: pasa su fecha límite o su día sin hacerse
  pendiente --> vencida: pasa su fecha límite
  vencida --> programada: se reagenda (nueva hora en el futuro)
  pendiente --> completada: completed_at
  programada --> completada: completed_at (manual, al llegar, sincronización)
  vencida --> completada: completed_at
  completada --> programada: deshacer (tiene hora)
  completada --> pendiente: deshacer (sin hora)
  completada --> [*]
  note right of vencida
    Ningún evento escribe el estado.
    Se recalcula con deriveStatus(task, now)
    cada vez que se lee.
  end note
```

## 7. Diagramas de secuencia

### 7.1 Captura sin IA (camino principal)

```mermaid
sequenceDiagram
  actor P as Persona
  participant UI as Captura (UI)
  participant R as ai/router
  participant Pre as Prefiltro
  participant Rules as Reglas de perfil
  participant Par as parser + confianza
  participant S as scheduler
  participant St as Store + outbox
  participant DB as Supabase

  P->>UI: "El viernes voy al dentista a las 4"
  UI->>R: route(text)
  R->>Pre: longitud ≤ 600, tema
  Pre-->>R: ok (señales de agenda)
  R->>Rules: buscar perfil / restricciones
  Rules-->>R: ninguna
  R->>Par: parsePhraseWithConfidence(text, now)
  Par-->>R: 1 tarea, confianza 0.95, razones []
  R->>S: scheduleTasks(con traslados, sueño, restricciones)
  S-->>R: colocada viernes 16:00, explicación
  R-->>UI: vista previa
  P->>UI: Confirmar
  UI->>St: addTask()
  St-->>UI: estado actualizado (optimista)
  St->>DB: upsert tasks (cuando hay red)
  DB-->>St: ok (version 1)
```

### 7.2 Captura con IA (Haiku y escalamiento)

```mermaid
sequenceDiagram
  actor P as Persona
  participant R as ai/router (cliente)
  participant F as Edge ai
  participant Q as consume_quota()
  participant C as ai_cache
  participant H as Claude Haiku 5.5
  participant So as Claude Sonnet 5.5
  participant U as ai_usage

  P->>R: "Tengo un encargo de impresión 3D para Juan, lo entrego el viernes…"
  R->>R: parser → confianza 0.45 (dominio desconocido, sin duración)
  R->>F: POST /ai {action: interpret, text, context: agenda compacta, parser}
  F->>F: verificar JWT, tamaño, prefiltro, ai_blocks
  F->>Q: consume_quota(user, 'interpret')
  Q-->>F: ok, quedan 11 hoy
  F->>C: get(sha256(texto normalizado + hash contexto))
  C-->>F: no existe
  F->>H: messages.create(system congelado, schema, effort low)
  H-->>F: JSON {tasks, constraints, needs_escalation: false}
  F->>F: validar con zod (fechas, rangos)
  F->>U: insert tokens, costo, latencia
  F->>C: put(key, respuesta, 24 h)
  F-->>R: {ok, result, model: haiku, quota}
  R->>R: aplicar con scheduler (recurso Impresora 3D)
  R-->>P: vista previa con carriles Tú / Impresora

  alt Haiku pide escalar y hay cuota
    F->>Q: consume_quota(user, 'escalation')
    F->>So: mismo request (schema igual)
    So-->>F: JSON
    F->>U: insert (escalated = true)
  else Sin cuota / error / rechazo
    F-->>R: 429 quota_exceeded | 503 ai_unavailable
    R-->>P: vista previa del intérprete con campos en ámbar
  end
```

### 7.3 Conectar una integración (OAuth) y sincronizar

```mermaid
sequenceDiagram
  actor P as Persona
  participant App as App (Conexiones)
  participant OS as Edge oauth-start
  participant G as Proveedor (Google / Microsoft / Notion / Todoist)
  participant OC as Edge oauth-callback
  participant DB as Postgres
  participant SY as Edge sync-provider
  participant WH as Edge webhook-provider
  participant Cron as pg_cron

  P->>App: Conectar Google Calendar
  App->>OS: GET /oauth-start?provider=google_calendar (JWT)
  OS->>DB: insert oauth_states(state, code_verifier, user, 10 min)
  OS-->>App: {url} con state y code_challenge (PKCE)
  App->>G: redirigir a consentimiento
  P->>G: Aceptar permisos
  G->>OC: GET /oauth-callback?code&state
  OC->>DB: buscar y borrar oauth_states(state)
  OC->>G: POST token (code + code_verifier + client_secret)
  G-->>OC: access_token, refresh_token, expires_in
  OC->>OC: cifrar con AES-256-GCM (TOKEN_ENCRYPTION_KEY)
  OC->>DB: upsert integrations, integration_tokens
  OC->>SY: invocar sync inicial (asíncrono)
  OC-->>App: 302 → APP_URL/conexiones?ok=google_calendar
  SY->>G: listar eventos (completo) → nextSyncToken
  SY->>DB: upsert tasks (locked) + external_links
  SY->>G: crear calendario AORAA y subir tareas
  SY->>G: events.watch(canal → webhook-google)
  Note over G,WH: Más tarde, algo cambia en Google
  G->>WH: POST notificación (X-Goog-Channel-Token)
  WH->>SY: sync incremental(integration)
  SY->>G: events.list(syncToken)
  SY->>DB: aplicar cambios / conflictos
  Cron->>SY: cada 15 min: respaldo por sondeo
  Cron->>SY: diario: renovar canales por vencer
```

### 7.4 Tiempo de traslado con caché

```mermaid
sequenceDiagram
  participant S as scheduler (cliente)
  participant TC as travel/cache local
  participant DB as travel_times (RLS lectura)
  participant TF as Edge travel
  participant GM as Google Routes API

  S->>TC: travel(casa → gimnasio, día)
  TC->>TC: mejor modo disponible ese día (coche no: en taller)
  TC->>DB: select duration where from, to, mode = transporte_publico
  alt Hay fila vigente (expires_at > ahora)
    DB-->>TC: 35 min (google)
  else No hay o venció
    TC->>TF: POST /travel {origins:[casa], destinations:[gimnasio], modes:[transporte_publico]}
    TF->>TF: ¿GOOGLE_MAPS_API_KEY? cuota 'travel'?
    alt Con llave
      TF->>GM: computeRouteMatrix (field mask mínima)
      GM-->>TF: duration, distanceMeters
      TF->>DB: upsert travel_times (source google, TTL según política de Google)
    else Sin llave o error
      TF->>TF: regla: distancia en línea recta × 1.3 ÷ velocidad del modo, o 15 min
      TF->>DB: upsert (source regla, 7 días)
    end
    TF-->>TC: 35 min
  end
  TC-->>S: 35 min + 5 min de colchón
```

### 7.5 Detección de llegada

```mermaid
sequenceDiagram
  participant GEO as Geolocation (watchPosition)
  participant LW as location/watcher
  participant AD as location/arrival
  participant St as Store
  actor P as Persona

  Note over LW: Solo activo si location_enabled<br/>y hay tareas con lugar en ±60 min<br/>o recordatorios activos
  GEO->>LW: fix {lat, lng, accuracy 35 m}
  LW->>LW: descartar si accuracy > 200 m o fix viejo (> 2 min)
  LW->>AD: evaluar contra lugares candidatos
  AD->>AD: distancia 80 m ≤ radio 150 m → "dentro" (1.ª muestra)
  GEO->>LW: fix 3 min después, 60 m
  LW->>AD: evaluar
  AD->>AD: dentro por ≥ 3 min → LLEGADA confirmada
  AD->>St: tareas de Escuela en ventana
  alt autoCompleteOnArrival = automatico y completion_rule = al_llegar
    St->>St: completed_at = ahora
    St-->>P: "Marqué 'Ir a la escuela' como hecha" [Deshacer]
  else preguntar
    St-->>P: "Llegaste a Escuela. ¿Ya hiciste 'Ir a la escuela'?" [Sí] [Todavía no]
  end
  AD->>AD: posición descartada (no se guarda)
```

### 7.6 Programación de notificaciones push

```mermaid
sequenceDiagram
  participant App as App (store)
  participant DB as notifications
  participant Cron as pg_cron (cada minuto)
  participant N as Edge notify
  participant TT as travel (tráfico)
  participant PS as push_subscriptions
  participant WP as Servicio Web Push
  participant SW as Service worker

  App->>DB: al guardar/mover tarea: upsert por dedupe_key<br/>(recordatorio, sal_pronto, sal_ahora)
  App->>DB: al completar/borrar: canceled_at = ahora
  Cron->>N: net.http_post(/notify, Bearer CRON_SECRET)
  N->>DB: select … where send_at ≤ ahora + 1 min<br/>and sent_at is null and canceled_at is null<br/>for update skip locked limit 500
  opt sal_ahora en coche con llave de Maps, 45 min antes
    N->>TT: duración con tráfico
    TT-->>N: 28 min (antes 18)
    N->>DB: adelantar send_at 10 min
  end
  N->>PS: suscripciones del usuario
  N->>WP: POST cifrado (VAPID, TTL 600, urgency high)
  WP-->>N: 201 / 410 Gone
  N->>PS: 410 → borrar suscripción; error → failures + 1
  N->>DB: sent_at = ahora
  WP->>SW: evento push
  SW->>SW: showNotification(título, cuerpo, url)
```

## 8. Contratos de las Edge Functions

Todas responden JSON `{ ok: boolean, … }` y errores `{ ok: false, error: <código>, message_es, retry_after_s? }`. CORS: solo `ALLOWED_ORIGINS` (GitHub Pages y `localhost:5173`). Tipos de entrada y salida: `supabase/functions/_shared/contracts.ts`.

| Función | Método y ruta | Auth | Entrada | Salida |
|---|---|---|---|---|
| `ai` | `POST /functions/v1/ai` | JWT usuario | `{action, text?, context, parser?, options?}` ([04](04-ia.md) §5) | `{ok, action, model, cached, escalated, result, usage, quota}` |
| `travel` | `POST /functions/v1/travel` | JWT | `{pairs: [{from_place_id, to_place_id}], modes: [...], departure_at?}` | `{ok, times: [{from, to, mode, duration_min, distance_m, source}]}` |
| `places` | `POST /functions/v1/places` | JWT | `{op: 'autocomplete'|'details'|'geocode', input?, place_id?, session_token, bias?: {lat,lng}}` | `{ok, suggestions?, place?: {name, address, lat, lng, google_place_id}}` |
| `oauth-start` | `GET /functions/v1/oauth-start?provider=` | JWT | — | `{ok, url}` |
| `oauth-callback` | `GET /functions/v1/oauth-callback` | `state` | `code`, `state` | 302 a `APP_URL/conexiones?ok=` o `?error=` |
| `sync-<proveedor>` | `POST /functions/v1/sync-google` (etc.) | JWT o `CRON_SECRET` | `{integration_id?, mode: 'full'|'incremental', action?: 'resolve', link_id?, keep?: 'local'|'remote'}`. El cron agrega `scope: 'poll'|'outbox'`. `sync-apple` acepta `{op: 'connect', username, password}` y `{op: 'connect_public', url}`; `sync-notion`, `{op: 'list_databases'}` | `{ok, changes: {in, out, conflicts}}`; `list_databases`: `{ok, databases}` |
| `webhook-<proveedor>` | `POST` | firma del proveedor | payload del proveedor | 200 rápido; trabajo en segundo plano (`EdgeRuntime.waitUntil`) |
| `ics` | `GET /functions/v1/ics/<token>.ics` y `POST /functions/v1/ics` | token del feed; JWT para el POST | POST: `{op: 'create'|'rotate'|'revoke'}` | `text/calendar`; POST: `{ok, url, webcal}` |
| `notify` | `POST` | `CRON_SECRET` | — | `{ok, sent, failed}` |
| `weekly-review` | `POST` | `CRON_SECRET` | `{op: 'submit'|'collect'}` | `{ok, batch_id?}` |
| `account` | `POST` | JWT | `{op: 'export'|'delete'|'import_local', payload?}` | `{ok, data?}` |
| `maintenance` | `POST` | `CRON_SECRET` | `{job?}` | `{ok}` |
| `billing-webhook` | `POST` | firma del proveedor de pago | evento | 200 |

### Trabajos de `pg_cron`

| Nombre | Horario | Llama a |
|---|---|---|
| `aoraa-notify` | `* * * * *` | `notify` |
| `aoraa-sync-push` | `* * * * *` | `dispatch_sync_queue()`: cada `sync-<proveedor>` con `scope: 'outbox'`, solo si tiene filas en `sync_queue` |
| `aoraa-sync-poll` | `*/15 * * * *` | `sync-google`, `sync-microsoft`, `sync-notion`, `sync-todoist`, `sync-apple` (modo incremental, solo integraciones sin webhook vivo) |
| `aoraa-classroom-poll` | `0 */2 * * *` | `sync-classroom` |
| `aoraa-maintenance` | `0 9 * * *` (03:00 Ciudad de México) | `maintenance` |
| `aoraa-weekly-submit` | `0 0 * * 1` (domingo 18:00 CDMX) | `weekly-review` `submit` |
| `aoraa-weekly-collect` | `*/15 * * * *` | `weekly-review` `collect` (si hay batches abiertos) |

`pg_cron` usa UTC. Los jobs se crean con `select public.schedule_aoraa_jobs();` (migración `20261130000700_cron.sql`) después de guardar en Vault `project_url` y `cron_secret` (el valor de `CRON_SECRET`, no la llave de servicio). Cada job llama a `public.invoke_edge_function()`, que lee los secretos con `vault.decrypted_secrets`: nunca van en texto plano en la definición del job.

## 9. Estructura de carpetas

```
aoraapp/
├── docs/                              Esta documentación
├── public/
│   ├── manifest.webmanifest           PWA (nombre, íconos, theme_color, start_url /aoraapp/)
│   ├── sw.js                          Service worker: caché de la app + push + notificationclick
│   └── icons/                         192, 512, maskable
├── src/
│   ├── lib/
│   │   ├── parser.ts                  (existe) + export parsePhraseWithConfidence
│   │   ├── scheduler.ts               (existe) + traslados, recursos, sueño, restricciones, ventanas
│   │   ├── capacity.ts                (existe) + traslados y presencia
│   │   ├── status.ts                  deriveStatus(task, now)
│   │   ├── recurrence.ts              expandir series (diaria, semanal, mensual)
│   │   ├── sleep.ts                   promedios, déficit, sobresaturado
│   │   ├── ai/
│   │   │   ├── router.ts              decide sin IA / Haiku / Sonnet y aplica
│   │   │   ├── confidence.ts          reglas de confianza del intérprete
│   │   │   ├── profileRules.ts        transporte, horario, sueño, edad, lugares, recordatorios por lugar
│   │   │   ├── replanRules.ts         transformaciones deterministas de reorganización
│   │   │   ├── askRules.ts            "¿me cabe…?" sin IA
│   │   │   ├── offTopic.ts            prefiltro (compartido con el servidor)
│   │   │   ├── compactAgenda.ts       agenda compacta
│   │   │   ├── schemas.ts             tipos de salida por acción
│   │   │   └── client.ts              llamada a la función ai
│   │   ├── cloud/
│   │   │   ├── mode.ts                CLOUD_ENABLED
│   │   │   ├── supabase.ts            createClient
│   │   │   ├── auth.ts                Google, Apple, correo, anónima, linkIdentity
│   │   │   ├── repos/                 tasks.ts, places.ts, … (mapeo fila ↔ tipo)
│   │   │   ├── outbox.ts              cola sin conexión
│   │   │   ├── realtime.ts            suscripciones
│   │   │   └── migrateLocal.ts        subir datos locales
│   │   ├── travel/
│   │   │   ├── rules.ts               reglas sin Maps, velocidades por modo
│   │   │   ├── haversine.ts
│   │   │   ├── modes.ts               mejor modo disponible por fecha
│   │   │   └── cache.ts               lectura de travel_times + llamada a travel
│   │   ├── location/
│   │   │   ├── watcher.ts             watchPosition con ahorro de batería
│   │   │   ├── arrival.ts             algoritmo de llegada (puro, probado)
│   │   │   └── proximity.ts           cerca / al salir / en ruta
│   │   └── notifications/
│   │       ├── push.ts                suscribir, desuscribir
│   │       └── schedule.ts            calcular filas de notifications para una tarea
│   ├── store/                         (existe) + slices de perfil, lugares, transporte, recursos
│   └── screens/                       (existe) + Lugares, Bienestar, Estadísticas, Privacidad
├── supabase/
│   ├── config.toml
│   ├── migrations/
│   │   ├── 20261130000100_base.sql            extensiones, plans, plan_quotas, profiles, preferences, availability
│   │   ├── 20261130000200_agenda.sql          fixed_blocks, places, transport_modes, travel_times, resources, constraints, tasks, task_shares, sleep_logs
│   │   ├── 20261130000300_integraciones.sql   integrations, integration_tokens, external_links, oauth_states
│   │   ├── 20261130000400_ia.sql              ai_usage, ai_cache, ai_blocks, usage_counters, ai_batches, consume_quota, register_strike
│   │   ├── 20261130000500_notificaciones.sql  push_subscriptions, notifications, location_reminders, weekly_reviews
│   │   ├── 20261130000600_rls.sql             políticas y grants de columnas
│   │   └── 20261130000700_cron.sql            jobs de pg_cron (comentados hasta tener Vault)
│   ├── seed.sql                       plans y plan_quotas por defecto
│   ├── tests/                         pgTAP: rls.test.sql, quota.test.sql
│   └── functions/
│       ├── _shared/
│       │   ├── cors.ts  auth.ts  errors.ts  supabaseAdmin.ts
│       │   ├── crypto.ts              AES-256-GCM para tokens
│       │   ├── quota.ts               consume_quota, rate limit, bloqueos
│       │   ├── anthropic.ts           cliente, precios, registro de uso
│       │   ├── prompts/               interpret.ts, estimate.ts, analyze_day.ts, replan.ts, ask.ts, profile_update.ts, weekly_review.ts
│       │   ├── schemas/               JSON schema + zod por acción
│       │   ├── domain/                copia o import de src/lib puros (dates, status, recurrence, offTopic)
│       │   └── providers/             google.ts, microsoft.ts, notion.ts, todoist.ts, caldav.ts, ics.ts
│       ├── ai/  travel/  places/
│       ├── oauth-start/  oauth-callback/
│       ├── sync-google/  sync-classroom/  sync-microsoft/  sync-notion/  sync-todoist/  sync-apple/
│       ├── webhook-google/  webhook-microsoft/  webhook-notion/  webhook-todoist/
│       ├── ics/  notify/  weekly-review/  account/  maintenance/  billing-webhook/
│       ├── deno.json                  nodeModulesDir none (el package.json de la raíz es de la app)
│       └── (pruebas)                  Vitest: _shared/**/*.test.ts
└── capacitor/ (fase C)                ios/, android/, capacitor.config.ts
```

**Código compartido navegador ↔ Deno:** el servidor no importa nada de `src/`. Lo que necesita vive en `supabase/functions/_shared/logic/` (prefiltro, cuotas, costos, validación, ICS, recurrencia, traslados por regla, criptografía) y `_shared/providers/` (mapeadores y clientes de cada proveedor): TypeScript sin `Deno.`, `npm:` ni `jsr:`, probado con Vitest (`supabase/functions/**/*.test.ts`). Las dependencias de Deno tienen versión fija en `_shared/deps.ts`; `_shared/sync/` tiene el motor y los adaptadores de sincronización. El navegador solo importa el contrato `_shared/contracts.ts`. Una prueba compara las reglas de traslado del servidor con `src/lib/travel.ts`.

## 10. Cambios al motor de agendado (resumen)

Detalle en [06](06-ubicacion-y-traslados.md) §5. En `scheduleTasks` se agregan, sin romper la firma actual (parámetro `options` opcional):

| Entrada nueva | Efecto |
|---|---|
| `sleep` (ventanas por día) | Se restan como bloques fijos `dormir`. |
| `constraints` vigentes | `no_antes_de` / `no_despues_de` / `bloqueo` restan tramos; `recurso_ventana` limita tareas que usan ese recurso; `ventana_categoria` ordena huecos preferidos primero. |
| `places`, `travelLookup(from, to, date)` | Antes de aceptar un hueco, verifica traslado de llegada y de salida con la actividad vecina. Devuelve `travelBlocks[]` derivados. |
| `resources` | Tareas `desatendida`: la persona se ocupa solo en `setup`/`teardown` (y en el lugar del recurso); el recurso se ocupa toda la duración; un trabajo a la vez por recurso; respeta `runs_overnight` y `available_windows`. |
| `preferences.gap_min` | Sustituye la constante `GAP_MIN = 10` (que queda como valor por defecto). |

Las pruebas existentes (30) deben seguir pasando sin cambios: las entradas nuevas son opcionales.
