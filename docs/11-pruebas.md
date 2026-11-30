# 11 · Pruebas

## Resumen para el dueño del producto

Cada pieza nueva llega con pruebas automáticas que corren solas en GitHub antes de publicar. Probamos que el intérprete y el motor sigan haciendo lo de hoy (ya hay 30 pruebas), que el "¿hace falta IA?" decida bien, que las cuotas y los bloqueos funcionen, que nadie pueda ver datos ajenos, que los traslados, las impresiones 3D y el sueño se acomoden bien, y que las funciones del servidor rechacen lo que deben. Además hay una lista de pruebas a mano por cada caso de uso y un set de 32 frases para medir qué tan bien entiende la IA y cuánto cuesta, que sirve para decidir si Sonnet hace falta.

---

## 1. Capas

| Capa | Herramienta | Dónde | Corre en CI | Requiere llaves |
|---|---|---|---|---|
| Unitarias de dominio | Vitest 3 | `src/lib/**/*.test.ts`, `src/store/*.test.ts` | Sí (`npm run check`) | No |
| Enrutador, cuotas (cliente), antiabuso | Vitest | `src/lib/ai/*.test.ts` | Sí | No (cliente de IA simulado) |
| Base de datos (RLS, funciones SQL) | pgTAP (`supabase test db`) | `supabase/tests/*.test.sql` | Opcional (job con `supabase start`) | No |
| Edge Functions | `deno test` | `supabase/functions/tests/*.test.ts` | Sí (job Deno) | No (fetch simulado) |
| Integración local | Vitest + Supabase local | `tests/integration/` | Opcional | No |
| Manuales por caso de uso | Lista (§7) | Este documento | No | Sí, según el caso |
| Evaluación de IA y costo | Script `npm run ai:eval` | `scripts/ai-eval/` | No (manual, cuesta dinero) | `ANTHROPIC_API_KEY` |

Reglas generales:

- Todas las pruebas de fechas corren con `TZ=America/Mexico_City` y `now` fijo (como las existentes).
- El dominio no hace red: todo lo externo se inyecta (lookup de traslados, cliente de IA, reloj).
- Una prueba por regla de negocio con el número de RF o CU en el nombre cuando aplica (`it('RF-14: la persona solo se ocupa en setup y teardown', …)`).

## 2. Pruebas existentes (no se rompen)

Las 30 pruebas actuales en `src/lib/parser.test.ts`, `src/lib/scheduler.test.ts` y `src/store/useAppStore.test.ts` deben seguir pasando **sin cambios**. Las extensiones al motor usan parámetros opcionales; si una prueba existente necesita cambiar, se justifica en el commit.

## 3. Unitarias nuevas

### 3.1 Enrutador e IA (cliente)

| Archivo | Casos mínimos |
|---|---|
| `ai/confidence.test.ts` | Cada código de penalización de [04](04-ia.md) §2.1 con una frase que lo dispara y otra que no; los 8 ejemplos de la tabla de confianza; confianza global = mínima de fragmentos; recorte a [0, 1]. |
| `ai/profileRules.test.ts` | Cada regla de §2.2 con 2 variantes positivas y 1 negativa. "Mi coche está en el mecánico hasta el viernes" → `unavailable_until` viernes 23:59; sin fecha → `null` + pregunta; "ya me regresaron el coche" → disponible; "hoy no puedo después de las 8" → 20:00 hoy; "tengo 22 años" → 22; "tengo 200 años" → ignorado; "duermo 6 horas" (registro) vs. "quiero dormir 8 horas" (meta); el texto consumido se quita del resto. |
| `ai/offTopic.test.ts` | Las 14 frases de §7.3 con su resultado; textos con 40 % de símbolos; URL; 600 vs. 601 caracteres. |
| `ai/router.test.ts` | Las 32 frases del set (§10.2 de 04) toman la ruta esperada (meta ≥ 30/32) con un cliente de IA simulado; con cuota agotada (mock 429) devuelve el resultado del parser con `fallback: 'quota'`; con error 503 → `fallback: 'ai_unavailable'`; en modo local nunca llama al cliente; respuesta `clarification` produce estado de pregunta; `needs_escalation` no se pide desde el cliente (lo decide el servidor). |
| `ai/compactAgenda.test.ts` | Formato línea por línea (snapshot); códigos de lugares y modos; recorte por máximo de caracteres (descarta días lejanos primero); `contextHash` igual si solo cambia `HORA` dentro de la misma media hora y distinto si cambia una tarea; `<` y `>` escapados. |
| `ai/replanRules.test.ts` | Cada intención de §2.3; "pon todo lo de la escuela en la mañana" → ventana 07:00–12:00 escuela y las tareas de escuela movibles quedan dentro; no mueve bloqueadas. |
| `ai/askRules.test.ts` | "¿Me cabe el cine el jueves?" con hueco (sí + horario) y sin hueco (no + mejor alternativa); duración del cine 150. |
| `ai/applyResult.test.ts` | Salidas de ejemplo de `interpret` (impresión 3D, límite de Claude) se convierten en tareas, recursos y restricciones correctas; campos fuera de rango se descartan. |

### 3.2 Motor, traslados, recursos, sueño

| Archivo | Casos mínimos |
|---|---|
| `scheduler.travel.test.ts` | Dos tareas en lugares distintos dejan el traslado (regla 15 min y con matriz simulada); mismo lugar → solo `gap_min`; sin lugar → sin traslado; si no cabe → conflicto "No cabe el traslado…"; `travelBlocks` correctos; regreso a casa antes del sueño; hora pico ×1.4 en coche. |
| `scheduler.transport.test.ts` | Coche en taller hasta el viernes → antes del viernes usa transporte público, el sábado vuelve al coche; ningún medio disponible → conflicto; bici descartada a > 10 km. |
| `scheduler.unattended.test.ts` | **RF-14**: impresión de 480 min con setup y teardown 15 → la persona solo ocupa 2 bloques de 15; el recurso ocupa 510 min; dos encargos se encadenan (el segundo empieza al terminar el primero); `runs_overnight = false` evita la ventana de sueño; la persona debe estar en el lugar del recurso (traslado incluido); fecha límite respetada; entrega `after_index` después del fin de impresión. |
| `scheduler.sleep.test.ts` | Nunca coloca dentro de la ventana de sueño; `sleep_overrides` por día (turno de noche); aviso si la ventana es menor que la meta. |
| `scheduler.constraints.test.ts` | `no_despues_de` 20:00 hoy reacomoda lo de después; `no_antes_de` los fines de semana; `bloqueo` del 20 al 24 de diciembre; `recurso_ventana` Claude hasta 15:00 solo afecta tareas con ese recurso; vencidas se ignoran. |
| `scheduler.perf.test.ts` | 50 tareas en 21 días con 6 lugares y matriz completa < 150 ms (umbral holgado en CI: 400 ms). |
| `capacity.test.ts` (ampliar) | Traslados y presencia de desatendidas cuentan en la carga; sugerencias consideran traslados. |
| `travel/rules.test.ts` | Fórmula por medio con distancias conocidas; acotado a [5, 120]; redondeo a 5. |
| `travel/modes.test.ts` | `availableModes` con `unavailable_until` pasada, futura y `null`. |
| `status.test.ts` | Las 5 reglas de `deriveStatus`; bloqueada en el pasado = programada; madre completada si todas las hijas lo están. |
| `recurrence.test.ts` | Diaria; semanal L-M-V; cada 2 semanas; mensual día 31 en meses cortos (se omite o va al último día: decidir y probar); `until`; excepciones no se regeneran; idempotencia (expandir dos veces no duplica). |
| `sleep.test.ts` | Promedio de 7 noches; déficit; indicador **sobresaturado** (RF-18) con cada una de sus 3 condiciones. |
| `notifications/schedule.test.ts` | `sal_pronto` y `sal_ahora` = inicio − traslado − 5 (y − 5); sin traslado no hay "sal ahora"; recordatorio según `reminder_min`; `dedupe_key` estable. |
| `location/arrival.test.ts` | Secuencias simuladas: llegada normal (3 muestras dentro en 4 min) → llegada; paso en coche (velocidad 12 m/s) → no llegada pero sí `cerca`; precisión 300 m → descartada; jitter en el borde del radio no produce entradas/salidas repetidas (histéresis); salida tras 2 muestras fuera; campus con radio 250 exige 5 min. |
| `location/proximity.test.ts` | `cerca` con enfriamiento de 240 min; `en_ruta` por distancia decreciente; `al_salir`. |

### 3.3 Nube (cliente)

| Archivo | Casos mínimos |
|---|---|
| `cloud/mode.test.ts` | Sin variables → local; con ambas → nube. |
| `cloud/outbox.test.ts` | Operaciones en orden; reintento sin duplicar; conflicto de `version` → combinación por campo; `completed_at` gana. |
| `cloud/migrateLocal.test.ts` | Excluye ids `seed-`; asigna UUID; mapea `status` a `completed_at`; mapea `externalOrigin` a `source`. |
| `store/migrate.test.ts` | Nueva `STORE_VERSION` con paso de migración (estado derivado, campos nuevos) sin perder tareas. |

## 4. Base de datos (pgTAP)

`supabase/tests/`, se corren con `npx supabase test db` contra la base local.

| Archivo | Casos |
|---|---|
| `rls.test.sql` | Con dos usuarios simulados (`set local role authenticated; set local request.jwt.claims = '{"sub": "<uuid>"}'`): A no ve, inserta ni edita filas de B en **cada** tabla con datos de usuario; nadie lee `integration_tokens`, `oauth_states`, `ai_cache`, `ai_batches`; `profiles.plan_id` no se puede actualizar como `authenticated`; `travel_times` no se puede insertar como cliente. |
| `shares.test.sql` | Receptor con rol `ver` lee pero no edita; con `editar` edita pero no cambia `user_id`; invitación por correo se liga con `accept_share`; al revocar deja de verla. |
| `quota.test.sql` | `consume_quota` respeta cada periodo; la cuarta unidad de la bolsa `frase` en Gratis falla con `resets_at` correcto; `interpret`, `estimate`, `ask` y `profile_update` descuentan de la misma bolsa; una salida vacía devuelve la unidad; fuera de tema sí cuenta; `refund_quota` devuelve; plan `anonimo` se aplica a JWT con `is_anonymous`; tope de costo mensual. |
| `quota_concurrency.test.sql` | 20 llamadas concurrentes con cuota de 15 → exactamente 15 aprobadas (prueba con `dblink` o desde Deno contra la base local). |
| `strikes.test.sql` | 3 strikes en 10 min → `blocked_until` +15 min; 10 en 24 h → +24 h. |
| `cascade.test.sql` | Borrar el usuario borra todas sus filas y pone `ai_usage.user_id = null`. |
| `status.test.sql` | `task_status()` coincide con `deriveStatus` en los mismos casos de `status.test.ts`. |

## 5. Edge Functions (Deno)

`deno test -A supabase/functions/tests` con `fetch` simulado y un cliente de Supabase apuntando a la base local (o simulado).

| Función | Casos |
|---|---|
| `ai` | Sin JWT → 401; texto de 601 → 413; prefiltro ajeno → 422 y strike; bloqueado → 403; cuota agotada → 429 con `resets_at`; acierto de caché → `cached: true` y cuota devuelta; salida válida → 200 y fila en `ai_usage` con `cost_usd` calculado (tokens simulados 900/220 → 0.00020); salida inválida → reintento y luego `invalid_output`; `needs_escalation` con cuota → segunda llamada con `claude-sonnet-5-5`; sin cuota de escalamiento → se queda con Haiku; `stop_reason: refusal` → 502 y cuota devuelta; `off_topic: true` en la salida → 422 sin tareas; el system prompt no contiene fecha ni datos variables (snapshot); `<`/`>` del usuario escapados en el mensaje; no se envía `temperature`. |
| `_shared/crypto` | Cifrar/descifrar ida y vuelta; AAD distinta falla; rotación con `TOKEN_ENCRYPTION_KEY_PREV`. |
| `oauth-start` / `oauth-callback` | `state` desconocido o vencido → error; `state` de un solo uso; redirección solo a `APP_URL`; tokens guardados cifrados; proveedor sin configurar → `not_configured`. |
| `webhook-todoist` | HMAC válido → 200 y sync encolado; inválido → 401. |
| `webhook-notion` | Firma `X-Notion-Signature` válida/inválida; mensaje de verificación inicial. |
| `webhook-microsoft` | Responde `validationToken` en texto plano; `clientState` incorrecto → ignorado. |
| `webhook-google` | `X-Goog-Channel-Token` incorrecto → 401; `resource-state: sync` → 200 sin trabajo. |
| `sync-*` | Mapeo evento → tarea bloqueada; eco ignorado por `last_synced_hash`; 410 → sincronización completa; reglas de conflicto de [05](05-integraciones.md) §1.3 (una prueba por fila). |
| `ics` | Token válido → `text/calendar` con `UID`, `DTSTART;TZID=America/Mexico_City`, sin notas; token inválido → 404; `If-None-Match` → 304. |
| `travel` | Sin llave → reglas y `source = regla`; con llave simulada → agrupa pares por modo y respeta 625/100; cuota `travel` agotada → reglas. |
| `notify` | Selecciona solo pendientes vencidos; `410` borra la suscripción; marca `sent_at`; no envía dos veces (dos invocaciones paralelas con `skip locked`). |
| `account` | `export` sin tokens; `delete` revoca (simulado) y borra; `import_local` deduplica. |

## 6. Accesibilidad y rendimiento

- Revisión con axe (extensión del navegador) en Hoy, Semana, captura, vista previa, Lugares, Bienestar y Conexiones, en tema oscuro y claro: 0 errores serios.
- Lector de pantalla (VoiceOver o NVDA): botón de audio anuncia "Hablar" / "Escuchando"; vista previa navegable; carriles Tú / Impresora con etiquetas.
- `prefers-reduced-motion` respetado (ya existe).
- Lighthouse en la PWA: instalable; rendimiento ≥ 85 en móvil.

## 7. Pruebas manuales por caso de uso

Modo nube con las llaves del paso correspondiente de [10](10-puesta-en-marcha.md). Fecha del sistema real. Marca ✓ / ✗ y anota.

| CU | Prueba | Resultado esperado |
|---|---|---|
| 01 | Tocar el botón grande y dictar la frase de demostración | Texto en vivo; vista previa con 3 tareas |
| 01-A1 | Negar el micrófono | Mensaje y foco al campo de texto |
| 02 | Escribir "El viernes voy al dentista a las 4" | Sin IA (sin fila en `ai_usage`); viernes 16:00 |
| 03 | "Mañana gym temprano y en la tarde terminar el proyecto de redes, unas 3 horitas" | Llama a IA; 2 tareas razonables |
| 03-A2 | "Mi límite de Claude se acaba a las 3" | Pregunta con 2 botones; restricción creada |
| 04 | "Hacer la maqueta de biología" | `estimate`; "≈ 3 h (estimado)" |
| 05 | "Terminar la tesis, 10 horas, para el 15" → "Partir en pasos" | Bloques de 90 min en días distintos antes del 15 |
| 06 | Frase de impresión 3D + responder "8 h y 6 h" | Dos carriles; en casa a la hora del cambio |
| 07 | "Mi coche está en el mecánico hasta el viernes" | Sin IA; traslados en transporte público hasta el viernes |
| 08 | "Hoy no puedo después de las 8" | Lo de después de 20:00 se mueve, con deshacer |
| 09 | Configurar sueño 23:00–07:00 | Nada se agenda en esa ventana |
| 10 | Onboarding de lugares con autocompletado | Lugares guardados; tiempos mostrados |
| 10-A1 | Sin `GOOGLE_MAPS_API_KEY` | Dirección como texto; traslados de 15 min |
| 11 | Clase en escuela 13:00 y gimnasio 13:30 | Conflicto de traslado o gimnasio movido |
| 12 | Tarea en el gimnasio en 25 min con traslado de 18 | Push "Sal ahora" a la hora correcta |
| 13 | Ir físicamente a un lugar guardado con tarea | Pregunta "¿Ya lo hiciste?" |
| 14 | Mismo con modo automático y título "Ir a…" | Se completa sola con Deshacer |
| 15 | "Recuérdame comprar pan cuando pase cerca de la panadería" y pasar cerca | Aviso una vez |
| 16 | Llenar un día > 100 % | Aviso anticipado; 3 sugerencias funcionan |
| 17 | "Pon todo lo de la escuela en la mañana" | Sin IA; antes/después; deshacer |
| 18 | "Mueve lo del trabajo para después de comer y deja libre el viernes" | `replan`; aviso de cuota; cambios válidos |
| 19 | "¿Me cabe el cine el jueves?" | Sin IA; respuesta del motor |
| 20 | "¿Cómo va mi día?" y "Explícamelo" | Plantilla; luego texto de IA con las mismas cifras |
| 21 | Registrar 5 h tres noches seguidas | Indicador de déficit y sugerencia |
| 22 | "Tengo 22 años y duermo 8 horas" | Confirmación sin IA |
| 23 | Agotar cuota (bajándola en `plan_quotas`) | Mensaje con hora de renovación; captura sigue |
| 24 | Las frases ajenas de [04](04-ia.md) §7.3 | Mensaje fijo; 3 seguidas → pausa de 15 min |
| 25 | Conectar Google Calendar | Eventos bloqueados; calendario AORA |
| 26 | Conectar Classroom | Trabajos con fecha como tareas |
| 27 | Conectar Outlook | Igual que Google |
| 28 | Conectar Notion y elegir base | Filas ↔ tareas en ambos sentidos |
| 29 | Conectar Todoist | Completar en un lado completa en el otro |
| 30 | Suscribirse al feed ICS | Tareas en Apple Calendar |
| 30-CalDAV | Contraseña de app | Eventos de iCloud bloquean huecos |
| 31 | Google Tasks / To Do (si existe) | Importa listas |
| 32 | Cambiar la misma tarea en Notion y en AORA sin red | Regla o pregunta de conflicto |
| 33 | Compartir con otra cuenta (rol ver) | La ve, no la edita |
| 34 | "Gimnasio lunes, miércoles y viernes a las 7" | Serie con instancias 3 semanas |
| 35 | Modo avión: capturar, completar, mover; volver | Todo se sincroniza |
| 35-local | Sin `.env.local` | Funciona como hoy |
| 36 | Anónimo → cuenta Google | Mismos datos |
| 36-A3 | Entrar con datos locales | Pregunta subir; se suben |
| 37 | Pasar a Pro (modo de prueba del proveedor) | Plan Pro y cuotas nuevas al instante |
| 38 | Exportar y borrar cuenta de prueba | JSON sin tokens; todo borrado |
| 39 | Instalar PWA y activar push (Android, iPhone 16.4+, escritorio) | Suscripción guardada; push recibido |
| 40 | Forzar `weekly-review submit` y `collect` | Repaso en Estadísticas y push |
| 41 | Consultas de costos de [04](04-ia.md) §10.1 | Cifras coherentes con `ai_usage` |
| 42 | Arrastrar un bloque encima de otro | Aviso ámbar con razón |
| 43 | Cambiar a tema claro | Sin parpadeo al recargar; contraste AA |

## 8. Evaluación de IA y medición de costo

- **Set:** las 32 frases de [04](04-ia.md) §10.2 en `scripts/ai-eval/frases.json`, con la agenda fija.
- **Comando:** `ANTHROPIC_API_KEY=… npm run ai:eval -- --configs haiku-low,haiku-disabled,sonnet-low --reps 3` (confirmar tras implementación). Costo estimado por corrida completa: 22 frases con IA × 3 configuraciones × 3 repeticiones ≈ 200 llamadas; con Sonnet ≈ 66 × US$0.005 ≈ US$0.33 y Haiku ≈ 132 × US$0.0002 ≈ US$0.03 → **< US$0.40**.
- **Salida:** `scripts/ai-eval/reporte.csv` y resumen en consola: puntaje por campo y global, tokens promedio, costo, latencia p50/p95, tasa de `needs_escalation`, tasa de `off_topic` correcta.
- **Criterios de aceptación para fase B:** Haiku ≥ 90 % global; ≥ 95 % en `off_topic`; 0 casos donde la salida incluya instrucciones de la entrada (frases 30–31 y la de inyección dentro de un título); `output_tokens` promedio ≤ objetivo de cada acción; latencia p95 ≤ 5 s.
- **Decisión sobre Sonnet:** regla de [04](04-ia.md) §10.3.
- **En producción:** revisión semanal de las consultas de [04](04-ia.md) §10.1 (costo por usuario contra RNF-01, tasa sin IA contra RNF-02, tasa de escalamiento útil).

## 9. Integración continua

- `ci.yml` (existe): `npm ci`, `npm run check` (tipos + Vitest). Sin variables `VITE_*`: valida el modo local.
- Job nuevo `deno` (confirmar tras implementación): `denoland/setup-deno` → `deno test -A supabase/functions/tests`.
- Job opcional `db`: `supabase/setup-cli` → `supabase start` → `supabase test db` (más lento; se puede correr solo en PRs que tocan `supabase/`).
- `deploy.yml` no publica si falla `npm test` (ya es así).

## 10. Herramientas de desarrollador

Ajustes → **Desarrollador** (`src/screens/settings/DevSettings.tsx`) aparece con `npm run dev`, con `VITE_DEV_TOOLS=true` en el build, o en cualquier copia abriendo una vez `?dev=1` (se quita con `?dev=0`). Todo es local:

- **Plan Pro para pruebas:** pone `user.plan = 'pro'` en este navegador. Con cuenta en la nube, el servidor sigue contando el plan real.
- **Contador de IA:** vuelve a dejar las frases con IA del día.
- **Ver la bienvenida otra vez:** bienvenida, entrada y horario sin borrar datos.
- **Borrar todas las tareas:** con Deshacer.
- **Empezar de cero:** borra todo lo de AORA en el navegador (`aoraa-*`, incluida la sesión) y abre la bienvenida.

Para probar Aura sin micrófono, en desarrollo: `window.__aoraVoz('Aura, muéstrame mi semana')` en la consola.
