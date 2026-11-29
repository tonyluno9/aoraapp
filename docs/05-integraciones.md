# 05 · Integraciones

## Resumen para el dueño del producto

AORAA se conecta con los calendarios y apps de tareas que la gente ya usa: **Google Calendar, Google Classroom, Outlook / Microsoft 365, Notion, Todoist y Apple Calendar** (y, si sale fácil, Google Tasks y Microsoft To Do). Lo que tienes en esos calendarios aparece en AORAA como bloques que no se mueven, y lo que AORAA acomoda aparece en un calendario llamado "AORAA". Para conectarte, la persona da permiso en la pantalla oficial de cada servicio; AORAA guarda esas llaves **cifradas en el servidor** y nunca en el teléfono. También aquí están Google Maps (para calcular traslados y buscar lugares) y las notificaciones push. Cada sección dice qué consola abrir, qué permisos pedir, qué variables configurar y qué limitaciones hay (por ejemplo: Apple no tiene una API web para su calendario, por eso usamos un feed de suscripción y CalDAV). **No hay WhatsApp ni Telegram.**

---

## 1. Arquitectura común

```mermaid
flowchart LR
  App["App (Conexiones)"] -->|"1 GET oauth-start?provider"| OS["oauth-start"]
  OS -->|"2 URL con state + PKCE"| App
  App -->|"3 consentimiento"| P["Proveedor"]
  P -->|"4 code + state"| OC["oauth-callback"]
  OC -->|"5 tokens cifrados"| DB[("integrations<br/>integration_tokens")]
  OC -->|"6 sync inicial"| SY["sync-proveedor"]
  P -->|"webhook"| WH["webhook-proveedor"] --> SY
  Cron["pg_cron (respaldo)"] --> SY
  SY <-->|"API"| P
  SY --> T[("tasks · external_links")]
```

- **Una sola URL de retorno** para todos los proveedores con OAuth: `https://<PROJECT_REF>.supabase.co/functions/v1/oauth-callback`. En desarrollo local (`supabase start`): `http://127.0.0.1:54321/functions/v1/oauth-callback`. El proveedor se sabe por el `state`.
- **`state`**: 32 bytes aleatorios en base64url, guardado en `oauth_states` con `user_id`, `provider`, `code_verifier` (PKCE S256 cuando el proveedor lo soporta) y vencimiento de 10 min; se borra al usarse.
- **Tokens:** cifrados con AES-256-GCM (`TOKEN_ENCRYPTION_KEY`, 32 bytes en base64) en `integration_tokens`, tabla sin políticas RLS para clientes. Formato `bytea` = `version(1) | iv(12) | ciphertext | tag(16)`. Rotación: `key_version` y `TOKEN_ENCRYPTION_KEY_PREV` durante la transición ([08](08-seguridad-y-privacidad.md)).
- **Refresco:** antes de cada llamada, si `token_expires_at < now() + 2 min`, se refresca y se vuelve a cifrar. Si el refresco falla con `invalid_grant` → `integrations.status = 'revocada'` y aviso en la app.
- **Requiere cuenta permanente:** una cuenta anónima debe convertirse antes de conectar (las conexiones atan datos de terceros a una identidad).
- **Desconectar:** revoca el token con el proveedor (cuando tiene endpoint de revocación), borra `integration_tokens`, `external_links` y las tareas importadas bloqueadas (las tareas AORAA quedan). Pregunta si borrar el calendario "AORAA" del proveedor.

### 1.1 Estrategia de sincronización

| Paso | Regla |
|---|---|
| Ventana | 14 días atrás a 60 días adelante para calendarios; todo lo activo para listas de tareas. |
| Inicial | Lectura completa → guarda el cursor del proveedor en `integration_tokens.sync_state`. |
| Incremental | Con el cursor (`syncToken`, `deltaLink`, `sync_token`, `last_edited_time`, `sync-token` de CalDAV). Si el proveedor lo invalida (410 / `syncStateNotFound`) → lectura completa. |
| Disparadores | Webhook del proveedor (si existe) → `EdgeRuntime.waitUntil(sync)`; respaldo `pg_cron` cada 15 min solo para integraciones sin webhook vivo; botón "Sincronizar ahora" (máximo 1 por minuto). |
| Salida (AORAA → proveedor) | Trigger en `tasks` (insert/update/delete de tareas con hora) que encola un `pg_net` a `sync-<proveedor>` con `{task_id}`; agrupa cambios en 5 s. |
| Eco | Al escribir en el proveedor se guarda `etag` y `last_synced_hash` (sha256 de título, inicio, fin, completado). Un cambio entrante con el mismo hash se ignora. |
| Errores | `integrations.last_error`; reintento con espera exponencial (1, 2, 4, 8 min; máx. 1 h); 429 respeta `Retry-After`. |

### 1.2 Mapeo general

| AORAA (`tasks`) | Evento de calendario | Tarea (Todoist / Notion / Tasks / To Do) |
|---|---|---|
| `title` | `summary` / `subject` | `content` / título |
| `scheduled_at` + `duration_min` | `start` / `end` | fecha y hora + duración (si el proveedor la tiene) |
| `deadline` | descripción ("Vence: …") | `due` / fecha límite |
| `completed_at` | (no aplica; se quita del calendario AORAA o se marca "✓" en el título según ajuste) | completado |
| `category` | color (`colorId` / categoría) | etiqueta o propiedad select |
| `id` | propiedad privada (`extendedProperties.private.aoraaTaskId`, `singleValueExtendedProperties`) | campo oculto o propiedad "AORAA ID" |

**Eventos externos → AORAA:** `locked = true`, `source = 'calendario'`. Se ignoran: eventos marcados como libres (`transparency = transparent`, `showAs = free`), eventos rechazados por la persona, y eventos de todo el día (salvo que la persona active "Bloquear eventos de todo el día").

### 1.3 Reglas de conflicto

| Caso | Gana | Notas |
|---|---|---|
| Evento externo (no creado por AORAA) cambió | Proveedor | AORAA nunca edita eventos ajenos. |
| Tarea AORAA cambió solo en un lado | Ese lado | |
| Tarea AORAA cambió en ambos lados | Último `updated_at` / `external_updated_at` | Salvo los dos casos siguientes. |
| El cambio externo pone la tarea dentro del sueño o encima de un bloque fijo | Se pregunta | `external_links.conflict` + aviso en Conexiones. |
| Completado en cualquier lado | Completado | Deshacer en AORAA reabre en ambos. |
| Borrado en el proveedor de una tarea AORAA | Se desvincula; la tarea sigue en AORAA | Aviso "La borraste en Google; aquí sigue". |
| Borrado en AORAA | Se borra en el proveedor (solo en el calendario "AORAA" o la base elegida). | |
| Misma tarea importada de dos proveedores (Classroom y Google Calendar) | Se deduplica por título normalizado + fecha ±15 min; queda una con dos `external_links`. | |

---

## 2. Google (Calendar, Classroom, Tasks)

### 2.1 Consola y configuración

1. **Google Cloud Console** → crear proyecto "AORAA".
2. **APIs y servicios → Biblioteca:** habilitar Google Calendar API, Google Classroom API, Google Tasks API (opcional), Routes API, Places API (New), Geocoding API.
3. **Pantalla de consentimiento de OAuth** (Google Auth Platform → Branding / Audiencia / Acceso a datos): tipo **Externo**; nombre "AORAA"; correo de soporte; logotipo; página principal y **política de privacidad** y **términos** en un dominio que el dueño controle; dominios autorizados; agregar los alcances de abajo con su justificación.
4. **Clientes OAuth** (tipo "Aplicación web"), dos clientes en el mismo proyecto:
   - **Inicio de sesión (Supabase Auth):** URI de redirección `https://<PROJECT_REF>.supabase.co/auth/v1/callback`. Solo `openid email profile`.
   - **Integraciones:** URI de redirección `https://<PROJECT_REF>.supabase.co/functions/v1/oauth-callback` (y la local).
5. **Publicación:** mientras esté en **Prueba**, solo hasta 100 usuarios de prueba agregados a mano y **los refresh tokens vencen a los 7 días**. Para uso real hay que **publicar y verificar** (abajo).

Variables (secretos de Edge Functions):

| Variable | Uso |
|---|---|
| `GOOGLE_OAUTH_CLIENT_ID` | Cliente de integraciones |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Cliente de integraciones |
| `GOOGLE_WEBHOOK_TOKEN` | Valor fijo enviado como `token` en `events.watch` y verificado en `X-Goog-Channel-Token` |
| `GOOGLE_MAPS_API_KEY` | Maps (§8) |

El cliente de inicio de sesión se configura en el panel de Supabase (Authentication → Providers → Google), no como secreto de funciones.

Parámetros de autorización: `https://accounts.google.com/o/oauth2/v2/auth?client_id=…&redirect_uri=…&response_type=code&scope=…&access_type=offline&prompt=consent&include_granted_scopes=true&state=…&code_challenge=…&code_challenge_method=S256`. Token: `POST https://oauth2.googleapis.com/token`. Revocación: `POST https://oauth2.googleapis.com/revoke?token=…`.

**Autorización incremental:** cada integración de Google pide solo sus alcances; si la persona conecta Calendar y luego Classroom, se pide solo lo nuevo (`include_granted_scopes=true`) y se guarda un solo token por cuenta de Google con la unión de alcances.

### 2.2 Google Calendar (dos sentidos)

| | |
|---|---|
| **Lee** | Lista de calendarios; eventos de los calendarios elegidos (por defecto el principal) → bloques bloqueados. |
| **Escribe** | Calendario secundario **"AORAA"** creado por la app; eventos por cada tarea agendada (no completada). |
| **Alcances** | `https://www.googleapis.com/auth/calendar.calendarlist.readonly`, `https://www.googleapis.com/auth/calendar.events.readonly`, `https://www.googleapis.com/auth/calendar.app.created` (crear calendarios secundarios y administrar sus eventos). Mínimos posibles: no se pide `calendar` completo. Clasificación: **sensibles** (confirmar en la consola). |
| **Sincronización** | `events.list` con `syncToken` (incremental) por calendario; inicial con `timeMin`/`timeMax` y `singleEvents=true`. Si devuelve 410 → completa. |
| **Cambios en vivo** | `events.watch` por calendario con `address = …/functions/v1/webhook-google`, `token = GOOGLE_WEBHOOK_TOKEN`, `id = uuid`. Encabezados entrantes: `X-Goog-Channel-ID`, `X-Goog-Channel-Token`, `X-Goog-Resource-State` (`sync` al crear, `exists` en cambios). Los canales vencen: `maintenance` los renueva cuando faltan < 48 h (`channels.stop` del viejo). |
| **Respaldo** | Sondeo incremental cada 15 min si no hay canal vivo. |
| **Escritura** | `events.insert/patch/delete` en el calendario AORAA con `extendedProperties.private.aoraaTaskId`, `colorId` por categoría, sin recordatorios propios (avisa AORAA). Recurrentes: se exportan las instancias (no RRULE) para que mover una no rompa la serie. |
| **Límites** | Cuotas por proyecto y por usuario por minuto (ver en la consola, "Cuotas"). En `403 rateLimitExceeded` / `429` → espera exponencial. |
| **Limitaciones** | Eventos de calendarios de otros (compartidos) se leen si la persona los eligió; nunca se editan. |

### 2.3 Google Classroom (lectura)

| | |
|---|---|
| **Lee** | Cursos activos donde la persona es alumna; trabajos (`courseWork`) con `dueDate`; estado de su entrega (`studentSubmissions`). |
| **Escribe** | Nada. |
| **Alcances** | `https://www.googleapis.com/auth/classroom.courses.readonly`, `https://www.googleapis.com/auth/classroom.coursework.me.readonly`. Sensibles (confirmar). |
| **Sincronización** | `courses.list?studentId=me&courseStates=ACTIVE`; por curso `courseWork.list?orderBy=dueDate desc` y `studentSubmissions.list?userId=me`. Sin cursor incremental: se compara `updateTime`. |
| **Cambios en vivo** | Classroom envía notificaciones por **Cloud Pub/Sub** (`registrations.create` con `courseWorkChangesInfo`), lo que exige un tema de Pub/Sub y un push endpoint. **Fase B usa sondeo cada 2 h** (`aoraa-classroom-poll`) y deja Pub/Sub como mejora. |
| **Mapeo** | Trabajo → tarea `escuela`, `deadline` = `dueDate` + `dueTime` (zona del curso), título "Curso: título", duración por tabla o `learned_durations`, nota con `alternateLink`. Entregado (`TURNED_IN`/`RETURNED`) → `completed_at`. |
| **Limitaciones** | Las escuelas con Google Workspace for Education pueden bloquear apps de terceros: el administrador debe permitir AORAA. Las cuentas personales funcionan. Trabajos sin fecha → Pendientes. |

### 2.4 Google Tasks (opcional)

Alcance `https://www.googleapis.com/auth/tasks`. Lista elegida ↔ tareas AORAA sin hora (Google Tasks solo guarda fecha, no hora). `tasks.list?updatedMin=` para incremental; sondeo cada 15 min (no hay webhooks).

### 2.5 Verificación de Google

- Alcances **sensibles** (Calendar, Classroom, Tasks) exigen **verificación de la app**: marca verificada, dominio propio verificado en Search Console, política de privacidad pública que explique el uso de datos de Google (incluida la "Limited Use" de la política de datos de usuario de las API de Google), justificación por alcance y **video** mostrando el flujo. Tiempo típico: de días a semanas.
- No usamos alcances **restringidos** (Gmail, Drive), así que no hace falta la evaluación de seguridad CASA.
- Mientras tanto: modo Prueba con usuarios agregados, o publicada sin verificar (Google muestra "app no verificada" y limita a 100 usuarios nuevos).
- **Dominio:** se recomienda un dominio propio para la página de privacidad y como dominio autorizado; un subdominio de `github.io` complica la verificación (pregunta abierta en el reporte).

---

## 3. Outlook / Microsoft 365 (Microsoft Graph)

| | |
|---|---|
| **Consola** | Microsoft Entra admin center → Identidad → Aplicaciones → **Registros de aplicaciones** → Nuevo. Tipos de cuenta: **"Cuentas en cualquier directorio organizativo y cuentas personales de Microsoft"**. URI de redirección (Web): `…/functions/v1/oauth-callback`. Certificados y secretos → nuevo secreto de cliente (vence: máximo 24 meses; poner recordatorio). |
| **Permisos delegados** | `offline_access`, `User.Read`, `Calendars.ReadWrite`; opcional `Tasks.ReadWrite` (To Do). No requieren consentimiento de administrador en la mayoría de los tenants. |
| **Verificación** | **Verificación de publicador** (Partner Center / MPN ID) muy recomendada: sin ella muchas organizaciones bloquean el consentimiento de usuario a apps multiinquilino no verificadas. |
| **Endpoints** | `https://login.microsoftonline.com/common/oauth2/v2.0/authorize` y `/token` (PKCE soportado). Graph `https://graph.microsoft.com/v1.0`. |
| **Lee** | `GET /me/calendars`; eventos con **consulta delta**: `GET /me/calendarView/delta?startDateTime=…&endDateTime=…` → `@odata.deltaLink` en `sync_state`. |
| **Escribe** | `POST /me/calendars {name: "AORAA"}`; eventos en ese calendario con `singleValueExtendedProperties` para el id AORAA, `categories` por categoría. |
| **Cambios en vivo** | `POST /subscriptions` con `changeType: "created,updated,deleted"`, `resource: "me/events"`, `notificationUrl: …/webhook-microsoft`, `clientState: MICROSOFT_WEBHOOK_CLIENT_STATE`, `expirationDateTime` máximo permitido para eventos (del orden de días; confirmar el máximo vigente). Al crear, Graph manda `?validationToken=` y hay que responder **200 `text/plain` con el token en < 10 s**. `maintenance` renueva con `PATCH /subscriptions/{id}`. |
| **Respaldo** | Delta cada 15 min. |
| **Límites** | Limitación por buzón (del orden de 10,000 solicitudes por 10 min por app y buzón; confirmar); `429` con `Retry-After`. |
| **To Do (opcional)** | `/me/todo/lists`, `/me/todo/lists/{id}/tasks/delta`. |
| **Variables** | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT` (= `common`), `MICROSOFT_WEBHOOK_CLIENT_STATE`. |
| **Limitaciones** | Cuentas de trabajo con políticas de acceso condicional pueden exigir aprobación del administrador (mensaje con enlace). |

---

## 4. Notion (dos sentidos)

| | |
|---|---|
| **Consola** | `https://www.notion.so/profile/integrations` → Nueva integración → tipo **Pública**. Requiere nombre, logotipo, sitio web, política de privacidad, términos, correo de soporte y URI de redirección `…/functions/v1/oauth-callback`. Capacidades: leer, actualizar e insertar contenido; información de usuario sin correo. |
| **Autorización** | `https://api.notion.com/v1/oauth/authorize?client_id=…&response_type=code&owner=user&redirect_uri=…&state=…`. En esa pantalla la persona **elige qué páginas y bases comparte**. |
| **Token** | `POST https://api.notion.com/v1/oauth/token` con autenticación básica `client_id:client_secret` y `{grant_type: "authorization_code", code, redirect_uri}`. Respuesta: `access_token`, `bot_id`, `workspace_id`, `workspace_name`. Si la respuesta trae `refresh_token`, guardarlo y renovar con `grant_type: "refresh_token"` (confirmar comportamiento vigente). |
| **Versión** | Encabezado `Notion-Version` fijo (constante en `_shared/providers/notion.ts`). Las versiones recientes separan "bases de datos" y "data sources" (consulta en `/v1/data_sources/{id}/query`); fijar una versión y probarla (confirmar tras implementación). |
| **Configuración** | Tras conectar: `POST /v1/search` con filtro de bases → la persona elige una → mapeo de propiedades sugerido: Título (title), Fecha (date, con hora y fin), Estado (status o checkbox), Duración (number, minutos), Categoría (select), "AORAA ID" (rich_text, la crea AORAA si falta). Se guarda en `integrations.settings`. |
| **Lee** | Filas con Fecha → tareas (movibles si no tienen hora; si tienen hora, se respetan y se pueden mover desde AORAA). |
| **Escribe** | Tareas AORAA nuevas → filas; cambios de hora/estado → `PATCH /v1/pages/{id}`. |
| **Cambios en vivo** | **Webhooks de integración**: se configura la URL `…/webhook-notion` en la consola; Notion manda primero un `verification_token` que se copia a `NOTION_WEBHOOK_SECRET`; cada evento trae firma `X-Notion-Signature` (HMAC-SHA256 del cuerpo). Eventos: `page.created`, `page.properties_updated`, `page.deleted`, etc. Pueden llegar agregados y con retraso. |
| **Respaldo** | Cada 15 min, consulta de la base con filtro `last_edited_time on_or_after <cursor>`. |
| **Límites** | Promedio de **3 solicitudes por segundo** por integración; `429` con `Retry-After`. Páginas de 100 resultados. |
| **Variables** | `NOTION_CLIENT_ID`, `NOTION_CLIENT_SECRET`, `NOTION_WEBHOOK_SECRET`. |
| **Limitaciones** | Solo ve lo que la persona compartió; si quita el acceso a la base, la API responde 404 → estado `error` con aviso. |

---

## 5. Todoist (importar y dos sentidos)

| | |
|---|---|
| **Consola** | App Management Console de Todoist (`developer.todoist.com/appconsole.html`) → Crear app → OAuth redirect URL `…/functions/v1/oauth-callback`; en "Webhooks": URL `…/webhook-todoist`, eventos `item:added`, `item:updated`, `item:completed`, `item:uncompleted`, `item:deleted`; activar. |
| **Autorización** | `https://todoist.com/oauth/authorize?client_id=…&scope=data:read_write&state=…` → `POST https://todoist.com/oauth/access_token` (`client_id`, `client_secret`, `code`). El token **no vence** (hasta que se revoca). |
| **API** | API unificada v1 de Todoist (`https://api.todoist.com/api/v1/`): endpoint de sincronización con `sync_token` y `resource_types: ["items","projects"]` para incremental; endpoints REST para crear/editar/cerrar. |
| **Lee** | Tareas activas (proyectos elegidos o todos). `due.datetime` → `scheduled_at`; `due.date` sin hora → `preferred_day`/`deadline`; `duration {amount, unit}` → `duration_min`; prioridad 4/3/2/1 → alta/media/media/baja. |
| **Escribe** | Tareas AORAA con fecha en el proyecto "AORAA" (se crea); completar/reabrir en ambos sentidos. |
| **Recurrentes de Todoist** | Se importa solo la próxima ocurrencia (Todoist mueve la fecha al completarla y avisa por webhook). No se convierte a serie AORAA. |
| **Webhooks** | Solo llegan para usuarios que autorizaron por OAuth. Firma: `X-Todoist-Hmac-SHA256` = base64(HMAC-SHA256(cuerpo, `TODOIST_CLIENT_SECRET`)). Responder 200 rápido. |
| **Respaldo** | Sync incremental cada 15 min. |
| **Límites** | Del orden de 1,000 solicitudes por usuario cada 15 min, menos para sincronización completa (confirmar en la documentación). |
| **Variables** | `TODOIST_CLIENT_ID`, `TODOIST_CLIENT_SECRET`. |

---

## 6. Apple Calendar

**Limitación central:** Apple **no tiene una API web** (REST/OAuth) para iCloud Calendar. Hay tres caminos, de más simple a más completo:

### 6.1 Feed ICS publicado por AORAA (solo AORAA → Apple)

- Conexiones → Apple → **Suscribirme**: `account` genera un token de 32 bytes (base64url), guarda su **sha256** en `integration_tokens.feed_token_hash` (`provider = apple_ics`) y muestra `webcal://<PROJECT_REF>.supabase.co/functions/v1/ics/<token>.ics` con botón y código QR.
- `ics` (sin JWT, `--no-verify-jwt`) busca por hash, devuelve `text/calendar; charset=utf-8` con las tareas agendadas de −14 a +60 días: `UID:<task_id>@aoraa`, `DTSTAMP`, `DTSTART`/`DTEND` con `TZID`, `SUMMARY`, `SEQUENCE:<version>`, `LAST-MODIFIED`, `X-WR-CALNAME:AORAA`, `REFRESH-INTERVAL;VALUE=DURATION:PT15M`, `X-PUBLISHED-TTL:PT15M`. Sin notas ni lugares completos (privacidad: quien tenga el enlace lo ve). `ETag` y `304 Not Modified`.
- Apple decide cada cuánto actualiza (en Mac se elige; en iPhone puede tardar). Botón **"Cambiar enlace"** rota el token.
- Sirve también para Google/Outlook de solo lectura, pero ahí preferimos la integración real.

### 6.2 CalDAV con contraseña de app (dos sentidos)

- La persona activa la autenticación de dos factores en su Apple ID y crea una **contraseña específica para apps** en `appleid.apple.com` → Inicio de sesión y seguridad. En AORAA escribe su Apple ID y esa contraseña (nunca la contraseña normal).
- `sync-apple` valida con `PROPFIND` a `https://caldav.icloud.com/` (descubre `current-user-principal` → `calendar-home-set` → calendarios) usando autenticación básica, y guarda **cifrados** el Apple ID y la contraseña en `integration_tokens.access_token_enc`.
- Lee los calendarios elegidos con `REPORT sync-collection` (RFC 6578, `sync-token` en `sync_state`); escribe en un calendario "AORAA" (creado con `MKCALENDAR`, confirmar soporte) con `PUT` de VEVENT e `If-Match: <etag>`; borra con `DELETE`.
- Sin webhooks: sondeo cada 15 min.
- Riesgos: la contraseña de app da acceso a calendario, contactos y más de iCloud: se cifra, nunca se registra en logs, y se explica cómo revocarla en `appleid.apple.com`.

### 6.3 Leer un calendario público de iCloud (solo Apple → AORAA, opcional)

Si la persona comparte un calendario de iCloud como **público**, pega el enlace `webcal://…icloud.com/published/…`; `sync-apple` lo descarga cada 30 min y lo convierte en bloques bloqueados. Sin contraseña.

### 6.4 EventKit (app nativa, fase C)

Con Capacitor, un plugin de EventKit (iOS) lee y escribe en el calendario del teléfono con permiso del sistema, sin contraseñas. Reemplaza a 6.2 en iPhone.

---

## 7. Variables de entorno de integraciones (resumen)

| Variable | Dónde | Obligatoria para |
|---|---|---|
| `APP_URL` = `https://tonyluno9.github.io/aoraapp` | Secretos de funciones | Redirecciones de `oauth-callback` |
| `ALLOWED_ORIGINS` = `https://tonyluno9.github.io,http://localhost:5173` | Secretos de funciones | CORS |
| `TOKEN_ENCRYPTION_KEY` | Secretos de funciones | Todas las integraciones |
| `OAUTH_STATE_SECRET` | Secretos de funciones | Firmar `state` (además de guardarlo) |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_WEBHOOK_TOKEN` | Secretos de funciones | Calendar, Classroom, Tasks |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT`, `MICROSOFT_WEBHOOK_CLIENT_STATE` | Secretos de funciones | Outlook, To Do |
| `NOTION_CLIENT_ID`, `NOTION_CLIENT_SECRET`, `NOTION_WEBHOOK_SECRET` | Secretos de funciones | Notion |
| `TODOIST_CLIENT_ID`, `TODOIST_CLIENT_SECRET` | Secretos de funciones | Todoist |
| `GOOGLE_MAPS_API_KEY` | Secretos de funciones | Traslados y lugares |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Secretos de funciones | Push |
| `VITE_VAPID_PUBLIC_KEY` | Frontend (`.env.local` y GitHub Actions) | Push |

Una integración sin sus variables aparece en Conexiones como "Próximamente" (no da error). La función `oauth-start` responde `{ok:false, error:'not_configured'}`.

---

## 8. Google Maps Platform

Todo pasa por Edge Functions (`travel`, `places`): la llave nunca llega al navegador.

### 8.1 Configuración

- En el mismo proyecto de Google Cloud: habilitar **Routes API**, **Places API (New)** y **Geocoding API**; facturación activa (Maps la exige aunque haya uso gratuito).
- Crear una llave de API → **Restricciones de API**: solo esas tres. Restricción de aplicación: ninguna posible por IP (las Edge Functions no tienen IP fija); por eso la llave solo vive en secretos.
- **Cuotas:** en "Cuotas" poner topes diarios (por ejemplo 2,000 elementos de matriz y 1,000 autocompletados al día al principio). **Alerta de presupuesto** en Facturación (por ejemplo US$10/mes).
- Precios por SKU con umbrales de uso gratuito mensual: revisar la página de precios vigente; con caché y cuotas por usuario el gasto esperado es bajo.

### 8.2 Routes API: `computeRouteMatrix`

```http
POST https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix
X-Goog-Api-Key: <GOOGLE_MAPS_API_KEY>
X-Goog-FieldMask: originIndex,destinationIndex,duration,distanceMeters,status,condition
Content-Type: application/json

{
  "origins":      [{ "waypoint": { "location": { "latLng": { "latitude": 19.50, "longitude": -99.24 } } } }],
  "destinations": [{ "waypoint": { "location": { "latLng": { "latitude": 19.51, "longitude": -99.23 } } } }],
  "travelMode": "DRIVE",
  "routingPreference": "TRAFFIC_UNAWARE",
  "languageCode": "es-MX", "regionCode": "MX"
}
```

- **Modos:** coche → `DRIVE`; moto → `TWO_WHEELER` (si no hay cobertura, `DRIVE`); transporte público → `TRANSIT`; bici → `BICYCLE`; a pie → `WALK`. Una llamada por modo.
- **Límites por solicitud:** hasta 625 elementos (origen × destino), 100 con `TRANSIT` o con tráfico. AORAA agrupa los pares faltantes del usuario en bloques que respetan eso.
- **Preferencia:** `TRAFFIC_UNAWARE` para la matriz base (caché 30 días, SKU más barato). Para "sal ahora" en coche, una ruta con `TRAFFIC_AWARE` y `departureTime` 45 min antes ([06](06-ubicacion-y-traslados.md) §6).
- **Caché:** `travel_times` por `(from, to, mode)`. Solo se piden los pares sin fila vigente. Cuota `travel` por usuario (Gratis 10 al mes, Pro 150; [04](04-ia.md) §8).
- **Política de Google sobre guardar resultados:** [07](07-modelo-de-negocio.md) §4.4 señala que las políticas de la Routes API permiten guardar coordenadas hasta 30 días e identificadores de lugar sin límite, pero no encontró permiso explícito para guardar **duraciones**. Hasta que se confirme (revisión legal o soporte de Google), la caché de duraciones de Google se configura con vencimiento corto (`TRAVEL_CACHE_TTL_HOURS`, por defecto 24 h; confirmar tras implementación) y, al vencer, el motor usa la regla hasta que haya cuota para volver a pedirla. Las duraciones por regla y las escritas por la persona no tienen esa restricción.

### 8.3 Lugares: autocompletado, detalles y geocodificación

- `places op=autocomplete` → `POST https://places.googleapis.com/v1/places:autocomplete` con `input`, `sessionToken` (uuid por búsqueda, generado en el cliente), `languageCode: "es-MX"`, `includedRegionCodes: ["mx"]`, `locationBias` (círculo alrededor de casa si existe). Devuelve `placePrediction.placeId` y texto.
- `places op=details` → `GET https://places.googleapis.com/v1/places/{placeId}` con `X-Goog-FieldMask: id,displayName,formattedAddress,location` y el **mismo `sessionToken`** (así la sesión se cobra como una).
- `places op=geocode` → Geocoding API para textos libres ("vivo en Satélite") cuando no se usa el autocompletado.
- El cliente aplica *debounce* de 300 ms y mínimo 3 caracteres.
- Sin llave: el buscador se oculta y se escribe la dirección como texto; "Usar mi ubicación actual" sigue funcionando (Geolocation del dispositivo).

---

## 9. Web Push (VAPID)

| | |
|---|---|
| **Llaves** | `npx web-push generate-vapid-keys --json` → `publicKey`, `privateKey`. `VAPID_SUBJECT` = `mailto:<correo de soporte>`. |
| **Frontend** | `VITE_VAPID_PUBLIC_KEY`; `registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })` desde un toque de la persona; guardar `endpoint`, `keys.p256dh`, `keys.auth` en `push_subscriptions`. |
| **Servidor** | `notify` cifra (aes128gcm) y firma con VAPID usando una librería de Web Push compatible con Deno (por ejemplo `npm:web-push` o una de JSR; confirmar tras implementación). Encabezados: `TTL` (600 s para "sal ahora", 86,400 para resúmenes), `Urgency: high` para "sal ahora", `Topic` por tarea para que un aviso nuevo reemplace al viejo. |
| **Limpieza** | `404`/`410` → borrar la suscripción; otros errores → `failures + 1`, borrar a las 5. |
| **Service worker** | `public/sw.js`: `push` → `showNotification(title, {body, tag, data: {url}, actions})`; `notificationclick` → abrir o enfocar `APP_URL + url`. Acciones: "Hecho" y "+15 min" (llaman a la API con el JWT guardado en IndexedDB o abren la app). |
| **iPhone** | Web Push solo en **iOS/iPadOS 16.4+** y solo si la PWA está **agregada a la pantalla de inicio**. La app lo explica en CU-39. |
| **Sin llaves** | Sin `VAPID_*`, Ajustes muestra "Notificaciones: solo con la app abierta" y se usan notificaciones locales. |

---

## 10. Pagos (referencia)

El proveedor (por ejemplo Stripe o Mercado Pago) y el precio los define [07-modelo-de-negocio.md](07-modelo-de-negocio.md). La integración técnica es la misma: checkout alojado por el proveedor, `billing-webhook` con verificación de firma (`BILLING_WEBHOOK_SECRET`, confirmar tras implementación) que actualiza `profiles.plan_id`, `plan_renews_at` y `billing_customer_id` con la llave de servicio.
