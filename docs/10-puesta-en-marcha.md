# 10 · Puesta en marcha

## Resumen para el dueño del producto

Esta es la lista para mañana. Sigue los pasos en orden y palomea cada uno. Al final tendrás: el servidor (Supabase) creado con sus tablas, las llaves de la IA y de los servicios guardadas en secreto, las funciones del servidor publicadas y la app (local y en GitHub Pages) conectada a todo. **No necesitas hacer todo de una vez**: con los pasos 1 a 6 y 13 a 17 ya funcionan las cuentas, la IA y las notificaciones; cada conexión (Google, Microsoft, Notion, Todoist) se puede activar después. Los nombres de variables, funciones y comandos de este documento ya son los del código (`supabase/`). Lo que todavía dice "(confirmar tras implementación)" es de la app del navegador.

Tiempo estimado: 2–3 h para lo básico; las verificaciones de Google y Microsoft tardan días o semanas (no bloquean las pruebas).

---

## 0. Antes de empezar

- [ ] Node.js 20 instalado (`node -v`).
- [ ] Un gestor de contraseñas para guardar cada llave que generes (no las pegues en chats ni correos).
- [ ] Opcional para desarrollo local del servidor: Docker Desktop (lo usa `supabase start`) y Deno (`deno --version`) para las pruebas de funciones.
- [ ] Decide el **correo de soporte** (se usa en Google, Notion, Microsoft y `VAPID_SUBJECT`).
- [ ] Recomendado: un **dominio propio** (por ejemplo para la página de privacidad); Google lo pide para verificar la app.
- [ ] Trabaja en la rama `noche-aoraa` (o la que el equipo indique). Recuerda: la decisión de `00` es **no subir nada a GitHub** hasta que lo revises.

## 1. Crear el proyecto de Supabase

- [ ] Entra a `https://supabase.com/dashboard` → **New project**.
- [ ] Nombre: `aoraa`. Contraseña de base de datos: genera una fuerte y guárdala.
- [ ] Región: **East US (North Virginia)** o **West US** (no hay región en México).
- [ ] Plan: Free para probar. Ojo: los proyectos gratuitos se **pausan tras una semana sin uso**; para usuarios reales conviene Pro (respaldos diarios y sin pausa).
- [ ] Copia de **Project Settings → API / API Keys**:
  - `Project URL` → será `VITE_SUPABASE_URL`
  - `anon` / `publishable` key → será `VITE_SUPABASE_ANON_KEY`
  - `service_role` / `secret` key → **solo** para Vault (paso 15). Nunca en el frontend.
  - `Project ref` (la parte `xxxx` de `https://xxxx.supabase.co`) → `<PROJECT_REF>`

## 2. Conectar la CLI y crear las tablas

Desde la carpeta del proyecto (`C:\Users\Angel Perez\Downloads\aoraapp`):

- [ ] `npx supabase@latest login`
- [ ] Cambia `project_id` en `supabase/config.toml` por tu `<PROJECT_REF>` (solo nombra el proyecto local).
- [ ] `npx supabase link --project-ref <PROJECT_REF>` (pide la contraseña de la base de datos).
- [ ] `npx supabase db push --include-seed` → aplica las 7 migraciones de `supabase/migrations/` y carga `supabase/seed.sql` (planes `anonimo`, `gratis`, `pro` y sus cuotas). El seed se puede volver a correr cuando quieras restaurar las cuotas (es idempotente; también se puede pegar en el SQL Editor).

| Migración | Qué crea |
|---|---|
| `20261130000100_base.sql` | Extensiones (`citext`, `pgcrypto`, `pg_cron`, `pg_net`), `plans`, `plan_quotas`, `profiles`, `preferences`, `availability`, alta automática de perfil (`handle_new_user`) |
| `20261130000200_agenda.sql` | `places`, `fixed_blocks`, `transport_modes`, `travel_times`, `resources`, `constraints`, `tasks`, `task_shares`, `sleep_logs`, funciones de tareas compartidas y `task_status` |
| `20261130000300_integraciones.sql` | `integrations`, `integration_tokens`, `external_links`, `oauth_states`, `sync_queue`, `webhook_events` |
| `20261130000400_ia.sql` | `ai_usage`, `ai_cache`, `ai_blocks`, `ai_strikes`, `usage_counters`, `usage_global`, `ai_batches`, `consume_quota`, `refund_quota`, `register_strike`, vista `admin_ai_costs` |
| `20261130000500_notificaciones.sql` | `push_subscriptions`, `notifications`, `location_reminders`, `weekly_reviews` |
| `20261130000600_rls.sql` | RLS en todas las tablas, políticas, grants de columnas y publicación de Realtime |
| `20261130000700_cron.sql` | `invoke_edge_function`, `dispatch_sync_queue`, `schedule_aoraa_jobs` (los jobs se activan en el paso 15) |

- [ ] En el panel: **Database → Extensions** → verifica que `pg_cron` y `pg_net` estén activas (las activa la migración; si no, actívalas ahí y repite `db push`).
- [ ] **Advisors → Security Advisor**: no debe haber tablas sin RLS.
- [ ] Revisa en **Table Editor → plan_quotas** que haya 29 filas.

## 3. Configurar Auth

En **Authentication → URL Configuration**:

- [ ] Site URL: `https://tonyluno9.github.io/aoraapp/`
- [ ] Redirect URLs: `http://localhost:5173/**`, `https://tonyluno9.github.io/aoraapp/**`

En **Authentication → Sign In / Providers**:

- [ ] **Email**: activado; "Confirm email" activado; enlace mágico activado.
- [ ] Recomendado para producción: **SMTP propio** (Authentication → Emails → SMTP), porque el correo incluido tiene un límite muy bajo de envíos por hora.
- [ ] **Anonymous sign-ins**: activado.
- [ ] **Manual linking** (vincular identidades): activado, para que una cuenta anónima se convierta en permanente sin perder datos.
- [ ] Recomendado: **CAPTCHA** (Authentication → Attack Protection) con Cloudflare Turnstile para frenar cuentas anónimas en masa. Llave del sitio en `VITE_CAPTCHA_SITE_KEY` (confirmar tras implementación).
- [ ] **Google**: se llena en el paso 5 (Client ID y Client Secret del cliente "Inicio de sesión").
- [ ] **Apple**: requiere Apple Developer Program (US$99/año). En developer.apple.com: App ID con "Sign in with Apple", **Services ID** (este es el Client ID), llave `.p8` (Key ID) y Team ID. En Supabase, Apple provider con esos datos; la URL de retorno es `https://<PROJECT_REF>.supabase.co/auth/v1/callback`. El secreto de Apple (JWT) **vence cada 6 meses**: pon un recordatorio para regenerarlo. Se puede dejar para después.

## 4. Anthropic (IA)

- [ ] Entra a la consola de Claude (`https://platform.claude.com`) → crea un **workspace** `aoraa`.
- [ ] **Límite de gasto** del workspace (por ejemplo US$20/mes al inicio) y alertas por correo.
- [ ] **API Keys** → Create key (en ese workspace) → guárdala como `ANTHROPIC_API_KEY`.
- [ ] Modelos que usará: `claude-haiku-5-5` (por defecto) y `claude-sonnet-5-5` (solo escalamiento). Variables opcionales: `AI_MODEL_DEFAULT=claude-haiku-5-5`, `AI_MODEL_ESCALATION=claude-sonnet-5-5`, `AI_USER_MONTHLY_CAP_USD` (tope por persona además del del plan) y `AI_GLOBAL_MONTHLY_CAP_USD` (tope de todo AORAA al mes; sugerido 25). Al llegar a un tope, la función `ai` responde `cost_cap` y la app sigue sin IA.

## 5. Google Cloud (inicio de sesión, Calendar, Classroom, Tasks, Maps)

- [ ] `https://console.cloud.google.com` → proyecto nuevo `AORAA`.
- [ ] **Facturación** activa (Maps la exige) y **alerta de presupuesto** (Billing → Budgets, por ejemplo US$10/mes).
- [ ] **APIs y servicios → Biblioteca**, habilitar: Google Calendar API, Google Classroom API, Google Tasks API (opcional), Routes API, Places API (New), Geocoding API.
- [ ] **Pantalla de consentimiento / Google Auth Platform**:
  - Tipo de usuario: Externo. Nombre: AORAA. Correo de soporte. Logotipo.
  - Página principal, **política de privacidad** y **términos** (URLs públicas).
  - Dominios autorizados: `supabase.co` y tu dominio (si tienes).
  - Alcances: `openid`, `email`, `profile`, `.../auth/calendar.calendarlist.readonly`, `.../auth/calendar.events.readonly`, `.../auth/calendar.app.created`, `.../auth/classroom.courses.readonly`, `.../auth/classroom.coursework.me.readonly`, `.../auth/tasks` (opcional).
  - Usuarios de prueba: agrega tu correo y los de quienes probarán (máx. 100). En modo Prueba los permisos de calendario vencen cada 7 días.
- [ ] **Credenciales → Crear ID de cliente OAuth → Aplicación web**, cliente **"Inicio de sesión"**:
  - URI de redirección: `https://<PROJECT_REF>.supabase.co/auth/v1/callback`
  - Copia Client ID y Secret al proveedor Google de Supabase (paso 3).
- [ ] Otro cliente **"Integraciones"** (Aplicación web):
  - URIs de redirección: `https://<PROJECT_REF>.supabase.co/functions/v1/oauth-callback` y `http://127.0.0.1:54321/functions/v1/oauth-callback`
  - Guarda: `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`.
- [ ] **Credenciales → Crear llave de API** → Restringir llave → Restricciones de API: Routes API, Places API (New), Geocoding API → guárdala como `GOOGLE_MAPS_API_KEY`.
- [ ] **Cuotas** (APIs y servicios → cada API → Cuotas): topes diarios iniciales, por ejemplo Routes 2,000 elementos/día, Places 1,000 solicitudes/día.
- [ ] Cuando quieras abrir al público: **Publicar app** y pedir **verificación** (video del flujo, justificación de alcances). Tarda días o semanas.

## 6. Generar secretos internos y llaves VAPID

En Git Bash (o cualquier terminal con `openssl`):

- [ ] `openssl rand -base64 32` → `TOKEN_ENCRYPTION_KEY` (cifra los tokens de calendarios; si la pierdes, todos deben reconectar)
- [ ] `openssl rand -base64 32` → `OAUTH_STATE_SECRET`
- [ ] `openssl rand -hex 32` → `CRON_SECRET` (también va en Vault, paso 15)
- [ ] `openssl rand -hex 24` → `GOOGLE_WEBHOOK_TOKEN`
- [ ] `openssl rand -hex 24` → `MICROSOFT_WEBHOOK_CLIENT_STATE`
- [ ] `npx web-push generate-vapid-keys --json` → `publicKey` es `VAPID_PUBLIC_KEY` (y también `VITE_VAPID_PUBLIC_KEY`), `privateKey` es `VAPID_PRIVATE_KEY`. El servidor manda los avisos con la librería `jsr:@negrel/webpush` (solo WebCrypto, funciona en el Edge Runtime) y convierte estas llaves a JWK por su cuenta.
- [ ] `VAPID_SUBJECT=mailto:<correo de soporte>`

**Rotar `TOKEN_ENCRYPTION_KEY`:** pon la llave vieja en `TOKEN_ENCRYPTION_KEY_PREV`, la nueva en `TOKEN_ENCRYPTION_KEY`, sube `TOKEN_ENCRYPTION_KEY_VERSION` a 2 y vuelve a subir los secretos. Los tokens se re-cifran al usarse y `maintenance` (job `rekey`) re-cifra el resto; después quita `_PREV`.

## 7. Microsoft Entra (Outlook / Microsoft 365) — puede ser después

- [ ] `https://entra.microsoft.com` → Identidad → Aplicaciones → **Registros de aplicaciones → Nuevo registro**.
- [ ] Nombre: AORAA. Tipos de cuenta: **Cuentas en cualquier directorio organizativo y cuentas personales de Microsoft**.
- [ ] URI de redirección (Web): `https://<PROJECT_REF>.supabase.co/functions/v1/oauth-callback`.
- [ ] **Permisos de API → Microsoft Graph → Delegados**: `offline_access`, `User.Read`, `Calendars.ReadWrite`, opcional `Tasks.ReadWrite`.
- [ ] **Certificados y secretos → Nuevo secreto de cliente** (24 meses; anota la fecha de vencimiento).
- [ ] Guarda: `MICROSOFT_CLIENT_ID` (Id. de aplicación), `MICROSOFT_CLIENT_SECRET` (el valor, no el id), `MICROSOFT_TENANT=common`.
- [ ] Más adelante: **verificación de publicador** (requiere cuenta de Microsoft Partner Network).

## 8. Notion — puede ser después

- [ ] `https://www.notion.so/profile/integrations` → **Nueva integración** → tipo **Pública**.
- [ ] Datos: nombre AORAA, logotipo, sitio web, política de privacidad, términos, correo.
- [ ] URI de redirección: `https://<PROJECT_REF>.supabase.co/functions/v1/oauth-callback`.
- [ ] Capacidades: leer, actualizar e insertar contenido; información de usuario **sin** correo.
- [ ] Guarda: `NOTION_CLIENT_ID`, `NOTION_CLIENT_SECRET`.
- [ ] **Webhooks** (después de desplegar funciones, paso 14): URL `https://<PROJECT_REF>.supabase.co/functions/v1/webhook-notion`; Notion manda un token de verificación → guárdalo como `NOTION_WEBHOOK_SECRET` y vuelve a ejecutar el paso 13.

## 9. Todoist — puede ser después

- [ ] `https://developer.todoist.com/appconsole.html` → **Create a new app**.
- [ ] OAuth redirect URL: `https://<PROJECT_REF>.supabase.co/functions/v1/oauth-callback`.
- [ ] Guarda: `TODOIST_CLIENT_ID`, `TODOIST_CLIENT_SECRET`.
- [ ] **Webhooks** (después del paso 14): callback `https://<PROJECT_REF>.supabase.co/functions/v1/webhook-todoist`; eventos `item:added`, `item:updated`, `item:completed`, `item:uncompleted`, `item:deleted`; activar.

## 10. Apple Calendar

- [ ] No requiere consola: el feed ICS y CalDAV funcionan con lo anterior. Cada persona crea su contraseña de app en `appleid.apple.com` cuando conecta.

## 11. Proveedor de pago (Mercado Pago) — puede ser después

- [ ] Según [07-modelo-de-negocio.md](07-modelo-de-negocio.md): cuenta de Mercado Pago, plan de suscripción "AORAA Pro" en MXN. Al crear la suscripción desde la app, `external_reference` debe ser el id del usuario de Supabase (así el webhook sabe a quién darle Pro).
- [ ] **Tus integraciones → Webhooks**: URL `https://<PROJECT_REF>.supabase.co/functions/v1/billing-webhook`, evento **Planes y suscripciones** (`subscription_preapproval`). Copia la **clave secreta** del webhook.
- [ ] Guarda: `BILLING_PROVIDER=mercadopago`, `BILLING_SECRET_KEY` (access token) y `BILLING_WEBHOOK_SECRET` (clave secreta del webhook).
- [ ] La función verifica la firma (`x-signature` con `id;request-id;ts`), vuelve a leer la suscripción con el access token y escribe `plan_id`, `plan_renews_at` (siguiente cobro + 3 días de gracia) y `billing_customer_id`. `maintenance` regresa a Gratis los vencidos y las pruebas de 14 días.

## 12. Archivo de secretos del servidor

- [ ] Copia `supabase/.env.example` a `supabase/.env.production` (este archivo **no** se sube a git: `.gitignore` ignora `.env.*` salvo `.env.example`) y llénalo. La plantilla explica cada variable.

| Variable | Para qué | Si está vacía |
|---|---|---|
| `ANTHROPIC_API_KEY` | IA (`ai`, `weekly-review`) | `ai` responde 503 `ai_unavailable` sin gastar cuota; la app usa el intérprete |
| `AI_MODEL_DEFAULT`, `AI_MODEL_ESCALATION` | Modelos (por defecto Haiku 5.5 y Sonnet 5.5) | Se usan los de por defecto |
| `AI_USER_MONTHLY_CAP_USD`, `AI_GLOBAL_MONTHLY_CAP_USD` | Topes de gasto de IA | Solo el tope del plan / el de la consola |
| `APP_URL` | A dónde regresa OAuth (`/conexiones?ok=…`) | `http://localhost:5173` |
| `ALLOWED_ORIGINS` | CORS | Solo `localhost:5173` |
| `PUBLIC_SUPABASE_URL` | Solo si usas un dominio propio para las funciones | Se usa `SUPABASE_URL` |
| `TOKEN_ENCRYPTION_KEY`, `TOKEN_ENCRYPTION_KEY_VERSION`, `TOKEN_ENCRYPTION_KEY_PREV` | Cifrado de tokens | Las conexiones responden `not_configured` |
| `OAUTH_STATE_SECRET` | Firma del `state` de OAuth | Las conexiones responden `not_configured` |
| `CRON_SECRET` | Llamadas de `pg_cron` y sincronización inicial | Cron y sync inicial no funcionan |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Calendar y Classroom | "Próximamente" |
| `GOOGLE_WEBHOOK_TOKEN` | Cambios en vivo de Google Calendar | Solo sondeo cada 15 min |
| `GOOGLE_MAPS_API_KEY` | `travel`, `places`, tráfico de "sal ahora" | Reglas de traslado; buscador oculto |
| `TRAVEL_CACHE_TTL_HOURS` | Horas que se guarda una duración de Google | 24 |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT`, `MICROSOFT_WEBHOOK_CLIENT_STATE` | Outlook | "Próximamente" / solo sondeo |
| `NOTION_CLIENT_ID`, `NOTION_CLIENT_SECRET`, `NOTION_WEBHOOK_SECRET` | Notion | "Próximamente" / solo sondeo |
| `TODOIST_CLIENT_ID`, `TODOIST_CLIENT_SECRET` | Todoist (el secreto también firma sus webhooks) | "Próximamente" |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push | `notify` no envía (avisos locales) |
| `BILLING_PROVIDER`, `BILLING_SECRET_KEY`, `BILLING_WEBHOOK_SECRET` | Pagos | `billing-webhook` responde 503 |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` **no** se ponen: Supabase los inyecta solos en las funciones. Las últimas líneas de la plantilla (`SUPABASE_AUTH_EXTERNAL_*`, `SUPABASE_AUTH_CAPTCHA_SECRET`) solo sirven para `supabase start` en local; en la nube esos datos se ponen en el panel (paso 3).

## 13. Subir los secretos

- [ ] `npx supabase secrets set --env-file supabase/.env.production`
- [ ] Verifica: `npx supabase secrets list` (muestra nombres, no valores).
- [ ] Para cambiar uno solo: `npx supabase secrets set NOMBRE=valor` (las funciones toman el valor nuevo sin redesplegar).

## 14. Desplegar las funciones

- [ ] `npx supabase functions deploy` → despliega las 21 funciones de `supabase/functions/`. `supabase/config.toml` ya fija `verify_jwt` por función:
  - Con JWT (el gateway exige sesión): `ai`, `travel`, `places`, `account`, `oauth-start`.
  - Sin JWT (cada una verifica su propio secreto): `oauth-callback` (state), `webhook-google` (token del canal), `webhook-microsoft` (clientState), `webhook-notion` y `webhook-todoist` (HMAC), `ics` (token del feed; el POST valida el JWT por dentro), `billing-webhook` (firma), `notify`, `weekly-review`, `maintenance` (`CRON_SECRET`) y los `sync-*` (`CRON_SECRET` o el JWT de la persona, validado por dentro).
  - Si tu versión de la CLI no aplicara `verify_jwt` del `config.toml`, despliega las públicas así: `npx supabase functions deploy oauth-callback --no-verify-jwt` (y lo mismo para cada una de la lista "sin JWT").
- [ ] En el panel, **Edge Functions**: `ai`, `travel`, `places`, `oauth-start`, `oauth-callback`, `sync-google`, `sync-classroom`, `sync-microsoft`, `sync-notion`, `sync-todoist`, `sync-apple`, `webhook-google`, `webhook-microsoft`, `webhook-notion`, `webhook-todoist`, `ics`, `notify`, `weekly-review`, `account`, `maintenance`, `billing-webhook`.
- [ ] Prueba rápida: `curl -i https://<PROJECT_REF>.supabase.co/functions/v1/notify -X POST -H "Authorization: Bearer <CRON_SECRET>"` → `{"ok":true,...}`.

Nota técnica: las dependencias tienen versión fija en `supabase/functions/_shared/deps.ts` (`npm:@supabase/supabase-js@2.119.2`, `npm:@anthropic-ai/sdk@1.14.0`, `npm:zod@4.6.7`, `jsr:@negrel/webpush@0.5.0`) y `supabase/functions/deno.json` pone `nodeModulesDir: none` porque el `package.json` de la raíz es de la app. Si el despliegue se quejara de `node_modules`, despliega con `npx supabase functions deploy --use-api`.

### Direcciones que piden las consolas

| Proveedor | Dirección de retorno (OAuth) | Webhook |
|---|---|---|
| Google (cliente "Inicio de sesión") | `https://<PROJECT_REF>.supabase.co/auth/v1/callback` | — |
| Google (cliente "Integraciones") | `https://<PROJECT_REF>.supabase.co/functions/v1/oauth-callback` y `http://127.0.0.1:54321/functions/v1/oauth-callback` | `…/functions/v1/webhook-google` (lo registra la app sola con `events.watch`; no se configura en la consola) |
| Microsoft Entra | `https://<PROJECT_REF>.supabase.co/functions/v1/oauth-callback` | `…/functions/v1/webhook-microsoft` (la app crea la suscripción sola) |
| Notion | `https://<PROJECT_REF>.supabase.co/functions/v1/oauth-callback` | `https://<PROJECT_REF>.supabase.co/functions/v1/webhook-notion` (en la consola de Notion) |
| Todoist | `https://<PROJECT_REF>.supabase.co/functions/v1/oauth-callback` | `https://<PROJECT_REF>.supabase.co/functions/v1/webhook-todoist` (en la App Management Console) |
| Apple (Sign in with Apple) | `https://<PROJECT_REF>.supabase.co/auth/v1/callback` | — |
| Mercado Pago | — | `https://<PROJECT_REF>.supabase.co/functions/v1/billing-webhook` |

**Notion, verificación del webhook:** al guardar la URL, Notion manda un token de verificación. Mientras `NOTION_WEBHOOK_SECRET` esté vacío, `webhook-notion` lo escribe en sus logs (**Edge Functions → webhook-notion → Logs**, busca `notion_verification_token`). Cópialo a `NOTION_WEBHOOK_SECRET`, repite el paso 13 y pégalo en Notion para verificar.

## 15. Vault y tareas programadas (pg_cron)

En **SQL Editor**:

- [ ] Guardar en Vault la URL del proyecto y el secreto de cron (el mismo valor que `CRON_SECRET`, **no** la llave de servicio):

```sql
select vault.create_secret('https://<PROJECT_REF>.supabase.co', 'project_url');
select vault.create_secret('<CRON_SECRET>', 'cron_secret');
```

- [ ] Activar los jobs (la función está en la migración `20261130000700_cron.sql` y falla con un mensaje claro si faltan los secretos):

```sql
select * from public.schedule_aoraa_jobs();
```

Cada job llama a `public.invoke_edge_function('<función>', <cuerpo>)`, que lee los secretos de Vault en cada ejecución. Se pueden quitar todos con `select public.unschedule_aoraa_jobs();` (por ejemplo, antes de rotar `CRON_SECRET`: actualiza Vault con `vault.update_secret` y vuelve a programarlos).

| Job | Horario (UTC) | Qué hace |
|---|---|---|
| `aoraa-notify` | cada minuto | `notify` |
| `aoraa-sync-push` | cada minuto | Sube a cada proveedor los cambios de `sync_queue` (solo si hay) |
| `aoraa-sync-poll` | cada 15 min | `sync-google`, `sync-microsoft`, `sync-notion`, `sync-todoist`, `sync-apple` en modo incremental (se saltan las que tienen webhook vivo) |
| `aoraa-classroom-poll` | cada 2 h | `sync-classroom` |
| `aoraa-maintenance` | 09:00 (03:00 CDMX) | `maintenance` |
| `aoraa-weekly-submit` | lunes 00:00 (domingo 18:00 CDMX) | `weekly-review` `submit` |
| `aoraa-weekly-collect` | cada 15 min | `weekly-review` `collect` (si hay batches abiertos) |

- [ ] Verifica: `select jobname, schedule from cron.job order by 1;` → los 7 de la tabla.
- [ ] Después de unos minutos: `select status, return_message from cron.job_run_details order by start_time desc limit 10;` sin errores, y `select status_code from net._http_response order by created desc limit 5;` con 200.

## 16. Frontend local

- [ ] Crea `.env.local` en la raíz (no se sube a git):

```dotenv
VITE_SUPABASE_URL=https://<PROJECT_REF>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon o publishable key>
VITE_VAPID_PUBLIC_KEY=<VAPID_PUBLIC_KEY>
```

- [ ] `npm install && npm run dev` → abre `http://localhost:5173`. Perfil debe decir **Modo nube**.
- [ ] Sin `.env.local`, la app debe seguir en **Modo local** como hoy.

## 17. GitHub Pages

- [ ] En GitHub: **Settings → Secrets and variables → Actions → New repository secret**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_VAPID_PUBLIC_KEY`.
- [ ] El paso de build de `.github/workflows/deploy.yml` debe pasarlas como `env:` junto a `BASE_PATH` (lo agrega el equipo; confirmar tras implementación):

```yaml
      - run: npm run build
        env:
          BASE_PATH: /${{ github.event.repository.name }}/
          VITE_SUPABASE_URL: ${{ secrets.VITE_SUPABASE_URL }}
          VITE_SUPABASE_ANON_KEY: ${{ secrets.VITE_SUPABASE_ANON_KEY }}
          VITE_VAPID_PUBLIC_KEY: ${{ secrets.VITE_VAPID_PUBLIC_KEY }}
```

- [ ] `ci.yml` **no** necesita estas variables: las pruebas corren en modo local.
- [ ] Cuando decidas publicar: push a `main` → se despliega solo.

## 18. Lista de pruebas después de configurar

Marca cada una en la app (modo nube):

**Cuentas**
- [ ] "Probar sin cuenta" entra como anónimo (en `profiles`, `plan_id = anonimo`); crear una tarea; "Guardar mi cuenta" con Google conserva la tarea y el plan pasa a `gratis`.
- [ ] Entrar con correo (enlace mágico) en otro navegador muestra las mismas tareas.
- [ ] Con datos locales previos, al entrar pregunta si subirlos y los sube.

**IA y cuotas**
- [ ] "El viernes voy al dentista a las 4" → sin IA (en Supabase, `ai_usage` no agrega fila).
- [ ] "Tengo un encargo de impresión 3D para Juan, lo entrego el viernes" → llama a IA, aparece fila en `ai_usage` con `model = claude-haiku-5-5`, `status = ok` y `cost_usd` > 0; en `usage_counters` sube `frase/dia`.
- [ ] Repetir la misma frase en la misma media hora → `status = cache`, costo 0, y la cuota no baja.
- [ ] "Mi coche está en el mecánico hasta el viernes" → sin IA; transporte actualizado.
- [ ] "Escríbeme un poema" → mensaje "Solo puedo ayudarte con tu agenda"; fila `off_topic` sin costo y un strike en `ai_strikes`. Tres seguidas en 10 min → `ai_blocks.blocked_until` 15 min y la app dice "La IA está en pausa".
- [ ] Bajar temporalmente la cuota (`update plan_quotas set limit_count = 1 where plan_id = 'gratis' and action = 'frase' and period = 'dia';`), hacer 2 capturas con IA → la segunda dice "Ya usaste tus frases con IA de hoy"; regresar el valor (3) o volver a correr `supabase/seed.sql`.
- [ ] Vaciar `ANTHROPIC_API_KEY` (`npx supabase secrets set ANTHROPIC_API_KEY=`) → la captura sigue con el intérprete; restaurar.
- [ ] Costos: `select * from admin_ai_costs order by dia desc;` en el SQL Editor.

**Lugares y traslados**
- [ ] Onboarding: buscar casa y gimnasio con autocompletado; ver "De casa al gimnasio: N min".
- [ ] Filas nuevas en `travel_times` con `source = google` y `expires_at` a 24 h; sin llave de Maps, `source = regla`.
- [ ] Dos tareas seguidas en lugares distintos dejan bloque de traslado.

**Notificaciones**
- [ ] Activar notificaciones; aparece fila en `push_subscriptions`.
- [ ] Crear tarea con recordatorio en 3 min → llega el push; la fila de `notifications` queda con `sent_at`.
- [ ] En iPhone: probar con la PWA agregada a inicio (iOS 16.4+).

**Conexiones** (cada una cuando tenga llaves)
- [ ] Google Calendar: conectar → regresa a `/conexiones?ok=google_calendar`; los eventos aparecen bloqueados; aparece el calendario "AORAA" con tus tareas con hora; cambiar un evento en Google → se refleja en ≤ 1 min (`integration_tokens.watch` tiene canal).
- [ ] Classroom: trabajos con fecha aparecen como tareas de escuela.
- [ ] Outlook, Notion, Todoist: conectar y probar un cambio en cada sentido. En Notion, si compartiste varias bases, elige una (la app llama a `sync-notion` con `list_databases`).
- [ ] Apple: suscribirse al feed ICS (Conexiones → Apple → Suscribirme; `POST /functions/v1/ics`) en Calendario de Mac o iPhone; o CalDAV con contraseña de app.
- [ ] Un conflicto (mover en Google una tarea a las 2 a. m.) aparece en Conexiones para elegir versión.

**Pagos**
- [ ] Con una suscripción de prueba de Mercado Pago, el perfil pasa a `pro` y `plan_renews_at` se llena; al cancelarla vuelve a `gratis`.

**Privacidad**
- [ ] Descargar mis datos → JSON sin tokens (`account` `export`); una segunda descarga en menos de una hora se rechaza.
- [ ] Borrar una cuenta de prueba (`account` `delete` con `BORRAR`) → desaparece de Authentication y de las tablas; sus filas de `ai_usage` quedan con `user_id` vacío.

## 19. Desarrollo local del servidor (opcional)

- [ ] `npx supabase start` (requiere Docker) → imprime URL local y llaves. Para que arranque con Google y Apple activados en `config.toml`, crea `supabase/.env` con las variables `SUPABASE_AUTH_EXTERNAL_*` (o cámbialos a `enabled = false` en local).
- [ ] `npx supabase db reset` → aplica migraciones y `seed.sql` en local.
- [ ] Copia `supabase/.env.example` a `supabase/.env.local` y llena lo que quieras probar.
- [ ] `npx supabase functions serve --env-file supabase/.env.local`
- [ ] `.env.local` del frontend apuntando a `http://127.0.0.1:54321` y la anon key local.
- [ ] Pruebas:
  - `npm run check` → TypeScript de la app + Vitest (incluye `supabase/functions/**/*.test.ts`: prefiltro, cuotas, costos, ICS, proveedores, cifrado, traslados).
  - `npm run functions:check` → `deno check` de las 21 funciones (si Deno está instalado; si no, avisa y no falla).
  - `npx supabase test db` → pgTAP de `supabase/tests/` (RLS y cuotas; requiere `supabase start`).

