# 12 · Hoja de ruta

## Resumen para el dueño del producto

El trabajo va en cuatro fases. **A** pone la base: servidor, cuentas, el "¿hace falta IA?", la app instalable con notificaciones y la limpieza técnica. **B** agrega lugares y traslados, las conexiones principales (Google Calendar, Notion, Outlook, Classroom, Todoist) y la IA para interpretar, estimar y explicar el día. **C** es la app para teléfono (ubicación en segundo plano) y Apple. **D** suma reorganizar la semana con IA, las preguntas "¿me cabe…?", estadísticas y tareas compartidas. **Esta noche** se deja escrito y probado todo el código que no necesita llaves (funciona en modo local o con simulaciones); **mañana** pones las llaves siguiendo [10-puesta-en-marcha.md](10-puesta-en-marcha.md) y se encienden las partes reales.

---

## Leyenda

| Marca | Significa |
|---|---|
| **Noche** | Se construye esta noche en la rama `noche-aoraa`: código, migraciones y pruebas; funciona en modo local o con simulaciones. |
| **Llaves** | El código queda listo esta noche, pero se enciende cuando el dueño completa el paso indicado de [10](10-puesta-en-marcha.md). |
| **Después** | Se construye en una sesión posterior. |

```mermaid
flowchart LR
  A["Fase A · Base<br/>servidor, cuentas, router IA,<br/>PWA, deuda técnica"] --> B["Fase B · Lugares y conexiones<br/>traslados, Google, Notion,<br/>Outlook, Classroom, Todoist,<br/>IA interpret/estimate/analyze"]
  B --> C["Fase C · Nativo y Apple<br/>Capacitor, segundo plano,<br/>Apple ICS/CalDAV/EventKit"]
  B --> D["Fase D · Inteligencia extra<br/>replan con escalamiento, ask,<br/>estadísticas, compartir"]
```

C y D pueden avanzar en paralelo cuando B esté lista.

## Fase A · Base

| # | Entregable | Docs | Estado |
|---|---|---|---|
| A1 | Migraciones de Supabase: todas las tablas de [03](03-arquitectura.md) §5, índices, funciones SQL (`handle_new_user`, `consume_quota`, `refund_quota`, `register_strike`, `task_status`, `accept_share`, `is_task_visible`), RLS y grants de columnas, `seed.sql` con planes y cuotas provisionales | 03, 04 §8 | **Noche** (aplicar: **Llaves**, paso 2) |
| A2 | Pruebas pgTAP de RLS, cuotas, strikes y cascada | 11 §4 | **Noche** |
| A3 | `src/lib/cloud/`: modo local/nube, cliente Supabase, repos, outbox, Realtime | 03 §4 | **Noche** (probar en vivo: **Llaves**, pasos 1, 16) |
| A4 | Auth: anónima, Google, Apple, correo; conversión de anónima con `linkIdentity`; pantalla `/entrar` real | CU-36 | **Noche** (Google: **Llaves** paso 3 y 5; Apple: paso 3) |
| A5 | Migración local → nube (`account import_local`) | CU-36 | **Noche** |
| A6 | Deuda técnica: estado derivado (`status.ts`, nueva `STORE_VERSION` con migración), un solo motor de agendado, dependencias actualizadas | 00, 03 §6 | **Noche** |
| A7 | Enrutador de IA en el cliente: `confidence.ts`, `profileRules.ts`, `offTopic.ts`, `compactAgenda.ts`, `router.ts` con respaldo al parser | 04 §2–3 | **Noche** |
| A8 | Edge Function `ai` (esqueleto completo: auth, prefiltro, bloqueos, cuotas, caché, `ai_usage`, contrato de errores) con la acción `profile_update` y el andamiaje de las demás | 04 §4 | **Noche** (llamadas reales: **Llaves** paso 4) |
| A9 | PWA: `manifest.webmanifest`, `sw.js` (caché de la app y push), instalación guiada | RF-53, CU-39 | **Noche** |
| A10 | Web Push: suscripción, tabla `notifications`, `notify`, jobs de `pg_cron` | 05 §9, 03 §8 | **Noche** (encender: **Llaves** pasos 6, 13–15) |
| A11 | Pantalla principal: botón grande de audio + campo de texto + tablero de la semana | 00, [09](09-diseno.md) | **Noche** |
| A12 | Perfil: nombre, edad, zona horaria; sueño (meta, ventana, registros); indicador sobresaturado; preferencias | RF-24 a RF-28 | **Noche** |
| A13 | Recurrencia real (`recurrence.ts`, series e instancias) | RF-22, CU-34 | **Noche** |
| A14 | Subtareas (`parent_id`) y "partir en pasos" sin IA | CU-05 | **Noche** |
| A15 | Tema claro | RF-57, [09](09-diseno.md) | **Noche** |
| A16 | `account`: exportar y borrar | CU-38 | **Noche** |
| A17 | CI: job de Deno; el build sigue en modo local | 11 §9 | **Noche** |

**Listo cuando:** las 30 pruebas existentes y las nuevas pasan; la app funciona igual sin variables; con un proyecto Supabase real se puede crear cuenta, capturar, sincronizar entre dos navegadores y recibir un push.

## Fase B · Lugares, traslados, conexiones e IA principal

| # | Entregable | Docs | Estado |
|---|---|---|---|
| B1 | Lugares: tabla, pantalla Perfil → Lugares, onboarding conversacional | 06 §1–2, CU-10 | **Noche** |
| B2 | `places` (autocompletado, detalles, geocodificación) | 05 §8.3 | **Noche** (encender: **Llaves** paso 5) |
| B3 | `travel` + `travel_times` + reglas sin Maps + medios de transporte y disponibilidad | 06 §3–5.1 | **Noche** (Google: **Llaves** paso 5) |
| B4 | Motor: traslados, recursos/desatendidas, sueño, restricciones, ventanas preferidas | 06 §5 | **Noche** |
| B5 | "Sal ahora" (cálculo en cliente, envío por `notify`, ajuste por tráfico) | 06 §6, CU-12 | **Noche** (tráfico: **Llaves** paso 5) |
| B6 | Ubicación en primer plano: llegada (preguntar / automático), recordatorios por lugar | 06 §7–8, CU-13 a CU-15 | **Noche** |
| B7 | IA `interpret` y `estimate` con Haiku (prompts, schemas, validación, caché global de estimate) | 04 §5.1–5.2 | **Noche** (real: **Llaves** paso 4) |
| B8 | IA `analyze_day` + plantilla sin IA | 04 §5.3, CU-20 | **Noche** (real: **Llaves** paso 4) |
| B9 | Escalamiento a Sonnet para `interpret` | 04 §6 | **Noche** (real: **Llaves** paso 4) |
| B10 | OAuth común (`oauth-start`, `oauth-callback`, cifrado, `oauth_states`) | 05 §1 | **Noche** |
| B11 | Google Calendar (dos sentidos, `events.watch`, sondeo) | 05 §2.2 | **Noche** (**Llaves** paso 5; verificación de Google: **Después**, días/semanas) |
| B12 | Notion (dos sentidos, mapeo de propiedades, webhooks) | 05 §4 | **Noche** (**Llaves** paso 8) |
| B13 | Outlook / Microsoft 365 (delta, suscripciones) | 05 §3 | **Noche** o **Después** según tiempo (**Llaves** paso 7) |
| B14 | Google Classroom (lectura, sondeo cada 2 h) | 05 §2.3 | **Noche** o **Después** (**Llaves** paso 5) |
| B15 | Todoist (importar y dos sentidos, webhooks) | 05 §5 | **Después** (**Llaves** paso 9) |
| B16 | Conflictos de sincronización (reglas + aviso) | 05 §1.3, CU-32 | **Noche** (con la primera integración) |
| B17 | Set de evaluación y script `ai:eval` | 04 §10, 11 §8 | **Noche** (correr: **Llaves** paso 4) |

**Listo cuando:** el set de evaluación pasa los criterios de [11](11-pruebas.md) §8; una semana con lugares muestra traslados y "sal ahora"; Google Calendar sincroniza en ambos sentidos con una cuenta de prueba.

## Fase C · App nativa y Apple

| # | Entregable | Docs | Estado |
|---|---|---|---|
| C1 | Feed ICS de AORA (`ics`, token rotativo) | 05 §6.1 | **Después** (no requiere llaves; puede adelantarse a B) |
| C2 | CalDAV de iCloud con contraseña de app | 05 §6.2 | **Después** |
| C3 | Importar calendario público de iCloud | 05 §6.3 | **Después** |
| C4 | Proyecto Capacitor iOS/Android, deep links de Auth | 06 §11 | **Después** (requiere cuenta de Apple Developer y Google Play) |
| C5 | Geocercas en segundo plano (máx. 20 en iOS), notificaciones locales con acciones | 06 §10–11 | **Después** |
| C6 | Push nativo (FCM/APNs) en `notify` | 06 §11 | **Después** (llaves de Firebase y APNs) |
| C7 | EventKit (calendario del iPhone) | 05 §6.4 | **Después** |
| C8 | Publicación en tiendas (textos de permisos, video de ubicación en Play) | 06 §11, 08 §9 | **Después** |

## Fase D · Inteligencia extra y colaboración

| # | Entregable | Docs | Estado |
|---|---|---|---|
| D1 | Reorganizar la semana: transformaciones deterministas (`replanRules.ts`) | 04 §2.3, CU-17 | **Noche** (no usa IA) |
| D2 | `replan` con Haiku y escalamiento a Sonnet, vista antes/después, deshacer | 04 §5.4, CU-18 | **Después** (real: **Llaves** paso 4) |
| D3 | "¿Me cabe…?": `askRules.ts` sin IA | 04 §2.4, CU-19 | **Noche** |
| D4 | `ask` con Haiku sobre huecos del motor | 04 §5.5 | **Después** |
| D5 | Estadísticas y repaso semanal (plantilla) + `weekly-review` con Message Batches | 04 §5.7, CU-40 | **Después** |
| D6 | Tareas compartidas (`task_shares`, invitaciones, Realtime) | CU-33 | **Después** |
| D7 | Google Tasks y Microsoft To Do | 05 §2.4, §3 | **Después** |
| D8 | Pago de Pro (`billing-webhook`) — puede adelantarse según [07](07-modelo-de-negocio.md) | CU-37 | **Después** (llaves del proveedor de pago) |
| D9 | Vista de administrador (`admin_ai_costs`) y ajuste de cuotas | CU-41 | **Noche** (vista SQL) |
| D10 | Rewind semanal para presumir (historias y tarjeta para compartir) | 09 | **Hecho** (30 nov 2026) |
| D11 | Planear en familia o en equipo (plan Familia de la investigación) | investigación §2.6 | **Después** (el dueño lo quiere a futuro) |
| D12 | Widgets en el teléfono | — | **Después** (pide la app nativa, fase C) |
| D13 | Modo sin conexión más completo | 08 | **Pendiente** (el dueño dijo que sí) |

## Qué hace el dueño y cuándo

| Cuándo | Acción | Desbloquea |
|---|---|---|
| Mañana | Pasos 1–4, 6, 12–17 de [10](10-puesta-en-marcha.md) | Fase A completa, IA real (Haiku/Sonnet), push |
| Mañana | Paso 5 (Google Cloud) | Inicio con Google, Maps, Calendar, Classroom en modo Prueba |
| Esta semana | Pasos 7–9 | Outlook, Notion, Todoist |
| Esta semana | Revisar [07](07-modelo-de-negocio.md), fijar cuotas en `plan_quotas` y elegir proveedor de pago (paso 11) | Pro de pago |
| Antes de abrir al público | Dominio propio, aviso de privacidad revisado por abogado, verificación de Google, verificación de publicador de Microsoft | Usuarios reales sin avisos de "app no verificada" |
| Fase C | Apple Developer Program, cuenta de Google Play, Firebase | App nativa |

## Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| La verificación de Google tarda semanas | Integraciones de Google limitadas a 100 usuarios de prueba y tokens de 7 días | Empezar el trámite en cuanto haya dominio y aviso de privacidad; mientras, modo Prueba. |
| Costo de IA mayor al esperado | Margen de Pro | Cuotas y tope de costo en servidor, medición semanal, umbral de confianza ajustable, apagar Sonnet si no aporta. |
| Web Push en iPhone requiere PWA instalada | Menos avisos "sal ahora" en iOS | Guía de instalación; fase C con push nativo. |
| Ubicación solo con la app abierta en web | "Completar al llegar" limitado | Expectativa clara en la UI; fase C. |
| Proyecto gratuito de Supabase se pausa | App caída tras inactividad | Plan Pro antes de usuarios reales. |
| Cambios en APIs de terceros (Notion versiones, Todoist v1) | Sincronización rota | Versiones fijadas, pruebas con respuestas grabadas, `last_error` visible. |
