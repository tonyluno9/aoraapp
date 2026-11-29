# 10 · Puesta en marcha

## Resumen para el dueño del producto

Esta es la lista para mañana. Sigue los pasos en orden y palomea cada uno. Al final tendrás: el servidor (Supabase) creado con sus tablas, las llaves de la IA y de los servicios guardadas en secreto, las funciones del servidor publicadas y la app (local y en GitHub Pages) conectada a todo. **No necesitas hacer todo de una vez**: con los pasos 1 a 6 y 13 a 17 ya funcionan las cuentas, la IA y las notificaciones; cada conexión (Google, Microsoft, Notion, Todoist) se puede activar después. Lo marcado con "(confirmar tras implementación)" puede cambiar de nombre cuando el equipo termine de programar; revisa la última versión de este documento antes de empezar.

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
- [ ] `npx supabase link --project-ref <PROJECT_REF>` (pide la contraseña de la base de datos).
- [ ] `npx supabase db push` → aplica todo lo de `supabase/migrations/`.
- [ ] Cargar los planes y cuotas iniciales: `npx supabase db push --include-seed` (o copiar `supabase/seed.sql` en el SQL Editor y ejecutarlo) (confirmar tras implementación).
- [ ] En el panel: **Database → Extensions** → verifica que `pg_cron` y `pg_net` estén activas (las activa la migración; si no, actívalas ahí).
- [ ] **Advisors → Security Advisor**: no debe haber tablas sin RLS.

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
- [ ] Modelos que usará: `claude-haiku-5-5` (por defecto) y `claude-sonnet-5-5` (solo escalamiento). Variables opcionales: `AI_MODEL_DEFAULT=claude-haiku-5-5`, `AI_MODEL_ESCALATION=claude-sonnet-5-5` (confirmar tras implementación).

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

- [ ] `openssl rand -base64 32` → `TOKEN_ENCRYPTION_KEY`
- [ ] `openssl rand -base64 32` → `OAUTH_STATE_SECRET`
- [ ] `openssl rand -hex 32` → `CRON_SECRET`
- [ ] `openssl rand -hex 24` → `GOOGLE_WEBHOOK_TOKEN`
- [ ] `openssl rand -hex 24` → `MICROSOFT_WEBHOOK_CLIENT_STATE`
- [ ] `npx web-push generate-vapid-keys --json` → `VAPID_PUBLIC_KEY` (también será `VITE_VAPID_PUBLIC_KEY`) y `VAPID_PRIVATE_KEY`
- [ ] `VAPID_SUBJECT=mailto:<correo de soporte>`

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

## 11. Proveedor de pago — puede ser después

- [ ] Según [07-modelo-de-negocio.md](07-modelo-de-negocio.md): crear cuenta, producto "AORAA Pro" en MXN, webhook a `https://<PROJECT_REF>.supabase.co/functions/v1/billing-webhook`; guardar `BILLING_SECRET_KEY` y `BILLING_WEBHOOK_SECRET` (confirmar tras implementación).

## 12. Archivo de secretos del servidor

- [ ] Copia `supabase/.env.example` a `supabase/.env.production` (este archivo **no** se sube a git; revisa que `.gitignore` lo excluya) y llena:

```dotenv
# IA
ANTHROPIC_API_KEY=
AI_MODEL_DEFAULT=claude-haiku-5-5
AI_MODEL_ESCALATION=claude-sonnet-5-5

# App
APP_URL=https://tonyluno9.github.io/aoraapp
ALLOWED_ORIGINS=https://tonyluno9.github.io,http://localhost:5173

# Seguridad interna
TOKEN_ENCRYPTION_KEY=
OAUTH_STATE_SECRET=
CRON_SECRET=

# Google
GOOGLE_OAUTH_CLIENT_ID=
GOOGLE_OAUTH_CLIENT_SECRET=
GOOGLE_WEBHOOK_TOKEN=
GOOGLE_MAPS_API_KEY=

# Microsoft
MICROSOFT_CLIENT_ID=
MICROSOFT_CLIENT_SECRET=
MICROSOFT_TENANT=common
MICROSOFT_WEBHOOK_CLIENT_STATE=

# Notion
NOTION_CLIENT_ID=
NOTION_CLIENT_SECRET=
NOTION_WEBHOOK_SECRET=

# Todoist
TODOIST_CLIENT_ID=
TODOIST_CLIENT_SECRET=

# Push
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:

# Pagos (ver 07; confirmar tras implementación)
BILLING_SECRET_KEY=
BILLING_WEBHOOK_SECRET=
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` **no** se ponen: Supabase los inyecta solos en las funciones.

Una variable vacía apaga esa capacidad sin romper nada (por ejemplo, sin `GOOGLE_MAPS_API_KEY` se usan las reglas de traslado).

## 13. Subir los secretos

- [ ] `npx supabase secrets set --env-file supabase/.env.production`
- [ ] Verifica: `npx supabase secrets list` (muestra nombres, no valores).

## 14. Desplegar las funciones

- [ ] `npx supabase functions deploy` (despliega todas las de `supabase/functions/`). Las públicas (`oauth-callback`, `webhook-google`, `webhook-microsoft`, `webhook-notion`, `webhook-todoist`, `ics`, `billing-webhook`) deben quedar sin verificación de JWT: lo configura `supabase/config.toml` con `verify_jwt = false` por función; si no, despliégalas una por una con `npx supabase functions deploy <nombre> --no-verify-jwt` (confirmar tras implementación).
- [ ] En el panel, **Edge Functions**: deben aparecer `ai`, `travel`, `places`, `oauth-start`, `oauth-callback`, `sync-google`, `sync-classroom`, `sync-microsoft`, `sync-notion`, `sync-todoist`, `sync-apple`, `webhook-google`, `webhook-microsoft`, `webhook-notion`, `webhook-todoist`, `ics`, `notify`, `weekly-review`, `account`, `maintenance`, `billing-webhook` (confirmar tras implementación).

## 15. Vault y tareas programadas (pg_cron)

En **SQL Editor**:

- [ ] Guardar en Vault la URL del proyecto y el secreto de cron:

```sql
select vault.create_secret('https://<PROJECT_REF>.supabase.co', 'project_url');
select vault.create_secret('<CRON_SECRET>', 'cron_secret');
```

- [ ] Ejecutar `supabase/sql/cron.sql` (o la migración de cron si el equipo la dejó activa) (confirmar tras implementación). Cada job se ve así:

```sql
select cron.schedule('aoraa-notify', '* * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json',
               'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body    := '{}'::jsonb
  );
$$);
```

- [ ] Verifica: `select jobname, schedule from cron.job;` → `aoraa-notify`, `aoraa-sync-poll`, `aoraa-classroom-poll`, `aoraa-maintenance`, `aoraa-weekly-submit`, `aoraa-weekly-collect`.
- [ ] Después de unos minutos: `select status, return_message from cron.job_run_details order by start_time desc limit 10;` sin errores.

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
- [ ] "Probar sin cuenta" entra como anónimo; crear una tarea; "Guardar mi cuenta" con Google conserva la tarea.
- [ ] Entrar con correo (enlace mágico) en otro navegador muestra las mismas tareas.
- [ ] Con datos locales previos, al entrar pregunta si subirlos y los sube.

**IA y cuotas**
- [ ] "El viernes voy al dentista a las 4" → sin IA (en Supabase, `ai_usage` no agrega fila).
- [ ] "Tengo un encargo de impresión 3D para Juan, lo entrego el viernes" → llama a IA, aparece fila en `ai_usage` con `model = claude-haiku-5-5` y `cost_usd` > 0.
- [ ] "Mi coche está en el mecánico hasta el viernes" → sin IA; transporte actualizado.
- [ ] "Escríbeme un poema" → mensaje de solo agenda; sin fila de IA con costo.
- [ ] Bajar temporalmente la cuota (`update plan_quotas set limit_count = 1 where plan_id = 'gratis' and action = 'frase' and period = 'dia';`), hacer 2 capturas con IA → la segunda muestra "ya usaste tus frases con IA de hoy"; regresar el valor (3).
- [ ] Vaciar `ANTHROPIC_API_KEY` (paso 13) → la captura sigue con el intérprete; restaurar.

**Lugares y traslados**
- [ ] Onboarding: buscar casa y gimnasio con autocompletado; ver "De casa al gimnasio: N min".
- [ ] Filas nuevas en `travel_times` con `source = google`.
- [ ] Dos tareas seguidas en lugares distintos dejan bloque de traslado.

**Notificaciones**
- [ ] Activar notificaciones; aparece fila en `push_subscriptions`.
- [ ] Crear tarea con recordatorio en 3 min → llega el push.
- [ ] En iPhone: probar con la PWA agregada a inicio (iOS 16.4+).

**Conexiones** (cada una cuando tenga llaves)
- [ ] Google Calendar: conectar, ver eventos bloqueados, ver calendario "AORAA" con tus tareas; cambiar un evento en Google → se refleja en ≤ 1 min.
- [ ] Classroom: trabajos con fecha aparecen como tareas.
- [ ] Outlook, Notion, Todoist: conectar y probar un cambio en cada sentido.
- [ ] Apple: suscribirse al feed ICS en Calendario de Mac o iPhone.

**Privacidad**
- [ ] Descargar mis datos → JSON sin tokens.
- [ ] Borrar una cuenta de prueba → desaparece de Authentication y de las tablas.

## 19. Desarrollo local del servidor (opcional)

- [ ] `npx supabase start` (requiere Docker) → imprime URL local y llaves.
- [ ] `npx supabase db reset` → aplica migraciones y `seed.sql` en local.
- [ ] Copia `supabase/.env.example` a `supabase/.env.local` y llena lo que quieras probar.
- [ ] `npx supabase functions serve --env-file supabase/.env.local`
- [ ] `.env.local` del frontend apuntando a `http://127.0.0.1:54321` y la anon key local.
- [ ] Pruebas: `npm test` (Vitest), `npx supabase test db` (pgTAP), `deno test -A supabase/functions/tests` (confirmar tras implementación).
