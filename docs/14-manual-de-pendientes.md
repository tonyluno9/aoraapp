# 14 · Qué le falta a AORAA y manual para completarlo

Este documento tiene dos partes:

1. **La lista de todo lo que falta**, separada por quién lo hace: tú (cuentas, llaves, decisiones, temas legales) o el equipo (código).
2. **El manual paso a paso**, en el orden en que conviene hacerlo, con cómo saber que cada paso quedó bien.

Para los comandos y pantallas exactas de cada servicio, el manual te manda a la sección correspondiente de [10-puesta-en-marcha.md](10-puesta-en-marcha.md). Si algo de aquí contradice a ese documento, manda el 10, porque está escrito sobre el código final.

Las palabras "tú" y "el equipo" significan: **tú** = algo que solo puedes hacer con tus cuentas, tu tarjeta o tu decisión. **El equipo** = código que se puede pedir en una sesión de trabajo (por ejemplo, conmigo).

---

## Parte 1 · Lo que falta

### A. Lo que solo puedes hacer tú

| # | Qué | Por qué hace falta | Costo aproximado |
|---|---|---|---|
| A1 | Revisar la rama `noche-aoraa` y decidir si se sube | Nada de lo de anoche está en GitHub | — |
| A2 | Unir el PR #1 a `main` | La rama de anoche sale de él | — |
| A3 | Crear el proyecto de Supabase | Sin él no hay cuentas, IA, sincronización ni conexiones | Gratis para probar; plan Pro US$25 al mes para usuarios reales (el gratuito se pausa tras una semana sin uso) |
| A4 | Llave de Anthropic (Claude) | La IA de frases difíciles, resúmenes y reorganizar | Por uso; pon un límite de gasto en la consola |
| A5 | Proyecto de Google Cloud | Entrar con Google, Calendar, Classroom y Maps | Calendar y Classroom no cobran; Maps cobra por uso y pide tarjeta |
| A6 | App en Microsoft Entra | Outlook / Microsoft 365 | Gratis |
| A7 | Integración pública de Notion | Notion | Gratis |
| A8 | App de Todoist | Todoist | Gratis |
| A9 | Apple Developer Program | "Entrar con Apple" y, más adelante, la app de iPhone | US$99 al año |
| A10 | Cuenta de Mercado Pago con plan de suscripción | Cobrar Pro | Comisión por cobro (ver [07](07-modelo-de-negocio.md)) |
| A11 | **Dominio propio** | Google lo exige para verificar la app y quitar el límite de 7 días en los permisos de calendario | Unos cientos de pesos al año |
| A12 | **Aviso de privacidad y términos de uso** | Google, Notion, Microsoft y la ley mexicana los piden con URL pública | Revisión de un abogado |
| A13 | Correo de soporte y correo de envío (SMTP) | Consentimientos de Google y Notion, avisos push y enlaces de acceso | Gratis o barato |
| A14 | Verificación de Google y de Microsoft | Para abrir la app al público | Gratis; tarda días o semanas |
| A15 | Tomar las 10 decisiones pendientes | Precio, límites, categorías y más; lista en [13-estado.md](13-estado.md) | — |
| A16 | Cuenta de Google Play | Para la app de Android | US$25, un solo pago |

### B. Lo que falta construir (código)

**Para que funcione lo que ya existe:**

| # | Qué | Detalle |
|---|---|---|
| B1 | Pasar las llaves a la página publicada | `.github/workflows/deploy.yml` no le pasa `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` ni `VITE_VAPID_PUBLIC_KEY` a la compilación. Sin eso, la página de GitHub Pages siempre queda en modo local aunque tengas todo configurado. Es un cambio de 4 líneas ([10 §17](10-puesta-en-marcha.md)). |
| B2 | Botón de pago que funcione | El servidor ya sabe **recibir** el aviso de Mercado Pago (`billing-webhook`) y cancelar (`account`), pero no existe la función que **crea** la suscripción y manda a la persona a pagar. Falta una función `billing-checkout` y conectar el botón de Planes. |
| B3 | Páginas de privacidad y términos dentro de la app | Rutas `/privacidad` y `/terminos` con el texto que te dé el abogado, enlazadas desde Ajustes, la pantalla de entrar y el pie de Planes. |
| B4 | CAPTCHA al entrar sin cuenta | El documento 10 lo recomienda contra cuentas anónimas en masa, pero la app todavía no lo tiene (`VITE_CAPTCHA_SITE_KEY`). |
| B5 | Agregar `VITE_BILLING_ENABLED` a `.env.example` | La app la usa para activar el botón de pago, pero no aparece en la plantilla. |

**Funciones que faltan o están a medias:**

| # | Qué | Detalle |
|---|---|---|
| B6 | Preguntar "¿dónde es 'Natación'?" al capturar | Cuando mencionas un lugar que no está guardado. |
| B7 | Acciones sobre un traslado que no cabe | "Mover la siguiente" y "Cambiar transporte". |
| B8 | Categorías propias | Por ejemplo "Impresión 3D". Depende de tu decisión. |
| B9 | Pasos intermedios en tareas desatendidas | Cambiar filamento cada 4 h, etc. |
| B10 | Excepciones en tareas que se repiten | Borrar una instancia hoy hace que vuelva a aparecer. |
| B11 | Ajuste "preguntarme antes de usar IA" y horas de silencio | Para las notificaciones. |
| B12 | Unificar `nextSlotFor` | La pantalla de detalle todavía usa el planeador viejo. |
| B13 | Medir el gasto real de la IA | Correr el set de 32 frases de [04 §10](04-ia.md) y decidir con datos si Sonnet hace falta y si conviene apagar el "thinking" en Haiku. |
| B14 | Panel de costos para ti | La vista `admin_ai_costs` ya existe en la base; falta una pantalla para verla sin abrir Supabase. |

**Para salir al público:**

| # | Qué | Detalle |
|---|---|---|
| B15 | App nativa (Capacitor) para iPhone y Android | Ubicación en segundo plano (completar al llegar, recordatorios por lugar con el teléfono en el bolsillo), calendario del iPhone sin contraseñas y compras dentro de la app. Es la fase C. |
| B16 | Actualizar dependencias | `npm audit` marca vulnerabilidades en herramientas de desarrollo. Requiere subir Vite y React Router de versión mayor y volver a probar todo. |
| B17 | Pruebas de punta a punta automáticas | Hoy son pruebas de lógica (368) más revisión manual; faltan pruebas que abran la app y hagan clic (por ejemplo con Playwright). |
| B18 | Página de presentación (landing) | Para explicar la app, el precio y llevar a descargarla. |
| B19 | Analítica de uso y monitoreo de errores | Saber qué pantallas se usan y enterarte cuando algo falla. Respetando la privacidad. |

### C. Lo que falta probar (necesita tus llaves)

| # | Qué |
|---|---|
| C1 | Que el servidor corra en un Supabase real: migraciones, seguridad por filas, cuotas |
| C2 | Llamadas reales a Claude Haiku y Sonnet, y cuánto cuestan |
| C3 | Google Maps: traslados y buscador de direcciones |
| C4 | Cada conexión: Google Calendar, Classroom, Outlook, Notion, Todoist y Apple |
| C5 | Notificaciones push en Android, en computadora y en iPhone (como app agregada a inicio) |
| C6 | Cobro de prueba con Mercado Pago |
| C7 | Llegada a un lugar con el teléfono real |

---

## Parte 2 · Manual paso a paso

Sigue las etapas en orden. Cada paso dice **quién**, **qué hacer**, **cómo saber que quedó** y, si aplica, **dónde está el detalle**. Marca la casilla al terminar.

### Etapa 0 · Preparar el código (30 min)

- [ ] **0.1 · Tú · Probar la app en modo local.**
  - En la carpeta del proyecto: `npm install` y luego `npm run dev`.
  - Abre la dirección que aparece (normalmente `http://localhost:5173`), salta la introducción y entra con "Continuar con Google" (en modo local es simulado).
  - **Quedó si:** ves Inicio con el botón de audio y el tablero de tu semana.
- [ ] **0.2 · Tú · Revisar los cambios.** Mira los commits de la rama `noche-aoraa` (`git log --oneline main..noche-aoraa`) y [13-estado.md](13-estado.md).
- [ ] **0.3 · Tú · Unir el PR #1** (pruebas y correcciones) a `main` en GitHub. **Quedó si:** el PR aparece como "Merged" y la revisión automática pasó.
- [ ] **0.4 · Tú (o el equipo) · Subir la rama de anoche.**
  - Comando: `git push -u origin noche-aoraa`.
  - Luego abre un PR hacia `main` en GitHub.
  - **Quedó si:** la revisión automática (`ci.yml`) pasa en el PR.
  - **No lo unas todavía** si quieres que la página publicada siga como está.
- [ ] **0.5 · El equipo · Arreglar B1 y B5** (llaves en `deploy.yml` y `VITE_BILLING_ENABLED` en `.env.example`). Son cambios pequeños; conviene hacerlos antes de configurar llaves.

### Etapa 1 · Servidor y cuentas (1 h)

- [ ] **1.1 · Tú · Crear el proyecto de Supabase** ([10 §1](10-puesta-en-marcha.md)).
  - Nombre `aoraa`, región East US.
  - Guarda en tu gestor de contraseñas: la URL del proyecto, la llave `anon`/`publishable`, la contraseña de la base y el `PROJECT_REF`.
- [ ] **1.2 · Tú · Crear las tablas** ([10 §2](10-puesta-en-marcha.md)).
  - Comandos: `npx supabase@latest login`, luego `npx supabase link --project-ref <PROJECT_REF>`, luego `npx supabase db push --include-seed`.
  - **Quedó si:** en Table Editor → `plan_quotas` hay 29 filas, y en Advisors → Security no hay tablas sin RLS.
- [ ] **1.3 · Tú · Configurar el acceso** ([10 §3](10-puesta-en-marcha.md)).
  - URL del sitio y de retorno.
  - Activar correo, entrar sin cuenta (anónimo) y vincular identidades.
  - Google y Apple se completan en las etapas 3 y 7.
- [ ] **1.4 · Tú · Generar los secretos internos y las llaves de notificaciones** ([10 §6](10-puesta-en-marcha.md)).
  - Con `openssl rand …`: `TOKEN_ENCRYPTION_KEY`, `OAUTH_STATE_SECRET`, `CRON_SECRET`, `GOOGLE_WEBHOOK_TOKEN` y `MICROSOFT_WEBHOOK_CLIENT_STATE`.
  - Con `npx web-push generate-vapid-keys --json`: las llaves VAPID.
  - **Si pierdes `TOKEN_ENCRYPTION_KEY`,** todas las personas tendrán que reconectar sus calendarios.

### Etapa 2 · La IA (20 min)

- [ ] **2.1 · Tú · Crear la llave de Anthropic** ([10 §4](10-puesta-en-marcha.md)).
  - Workspace `aoraa`, **límite de gasto** (por ejemplo US$20 al mes) y alertas por correo.
  - Guárdala como `ANTHROPIC_API_KEY`.
- [ ] **2.2 · Tú · Preparar el archivo de secretos** ([10 §12](10-puesta-en-marcha.md)).
  - Copia `supabase/.env.example` a `supabase/.env.production`.
  - Llena por ahora: `ANTHROPIC_API_KEY`, `APP_URL`, `ALLOWED_ORIGINS`, los secretos de 1.4, `VAPID_*` y `AI_GLOBAL_MONTHLY_CAP_USD=25`.
  - Deja vacío lo demás: una variable vacía apaga esa función sin romper nada.
- [ ] **2.3 · Tú · Subir secretos y publicar las funciones** ([10 §13–14](10-puesta-en-marcha.md)).
  - Comandos: `npx supabase secrets set --env-file supabase/.env.production`, luego `npx supabase functions deploy`.
  - **Quedó si:** en el panel, Edge Functions muestra las 21 funciones.
- [ ] **2.4 · Tú · Activar las tareas programadas** ([10 §15](10-puesta-en-marcha.md)).
  - En el SQL Editor, guarda en Vault `project_url` y `cron_secret`, y ejecuta `select * from public.schedule_aoraa_jobs();`.
  - **Quedó si:** `select jobname from cron.job;` muestra 7 tareas.
- [ ] **2.5 · Tú · Conectar la app al servidor** ([10 §16](10-puesta-en-marcha.md)).
  - Crea `.env.local` con `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` y `VITE_VAPID_PUBLIC_KEY`, y vuelve a correr `npm run dev`.
  - **Quedó si:** la pantalla de entrar ofrece "Mándame el enlace" y "Probar sin cuenta" en lugar del acceso simulado.
- [ ] **2.6 · Tú · Probar la IA** ([10 §18](10-puesta-en-marcha.md), "IA y cuotas").
  - "El viernes voy al dentista a las 4" **no** debe gastar.
  - "Tengo un encargo de impresión 3D para Juan, lo entrego el viernes" **sí** debe gastar: aparece una fila en `ai_usage` con `claude-haiku-5-5`.
  - "Escríbeme un poema" debe rechazarse.
  - Revisa el costo con `select * from admin_ai_costs;`.

**En este punto ya funcionan:** cuentas, sincronización entre dispositivos, IA con cuotas y notificaciones. Todo lo que sigue se puede hacer por partes.

### Etapa 3 · Google: entrar con Google, Calendar, Classroom y Maps (1–2 h, más días de verificación)

- [ ] **3.1 · Tú · Proyecto de Google Cloud** ([10 §5](10-puesta-en-marcha.md)): facturación, **alerta de presupuesto** y habilitar Calendar, Classroom, Routes, Places (New) y Geocoding.
- [ ] **3.2 · Tú · Pantalla de consentimiento.**
  - Pide URL de **privacidad** y **términos**: si aún no las tienes, haz primero la etapa 5.
  - Agrega tu correo como usuario de prueba.
- [ ] **3.3 · Tú · Cliente "Inicio de sesión".** Pon su ID y secreto en Supabase → Authentication → Google.
- [ ] **3.4 · Tú · Cliente "Integraciones".** Guarda `GOOGLE_OAUTH_CLIENT_ID` y `GOOGLE_OAUTH_CLIENT_SECRET`.
- [ ] **3.5 · Tú · Llave de Maps** restringida a Routes, Places y Geocoding. Guarda `GOOGLE_MAPS_API_KEY` y pon **topes diarios** a cada API.
- [ ] **3.6 · Tú · Subir los secretos nuevos** (repite 2.3, solo el `secrets set`).
- [ ] **3.7 · Tú · Probar:**
  - Entrar con Google.
  - En Ajustes → Lugares, buscar tu casa y tu gimnasio y calcular traslados.
  - En Conexiones, conectar Google Calendar: tus eventos deben aparecer bloqueados en la semana, y debe aparecer un calendario "AORAA" en Google.
  - Conectar Classroom.
- [ ] **3.8 · Tú · Pedir la verificación** (cuando quieras abrir al público). Necesita dominio propio y video del flujo. Mientras tanto, la app funciona para hasta 100 usuarios de prueba, con permisos que vencen cada 7 días.

### Etapa 4 · Outlook, Notion y Todoist (30 min cada uno)

- [ ] **4.1 · Tú · Microsoft Entra** ([10 §7](10-puesta-en-marcha.md)). Registro de app, permisos `Calendars.ReadWrite` y `offline_access`, y secreto de cliente (anota cuándo vence). Guarda `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` y `MICROSOFT_TENANT=common`.
- [ ] **4.2 · Tú · Notion** ([10 §8](10-puesta-en-marcha.md)).
  - Integración **pública**; guarda `NOTION_CLIENT_ID` y `NOTION_CLIENT_SECRET`.
  - Después de publicar las funciones, configura el webhook y copia el token de verificación de los logs de `webhook-notion` a `NOTION_WEBHOOK_SECRET`.
- [ ] **4.3 · Tú · Todoist** ([10 §9](10-puesta-en-marcha.md)). App nueva y webhook con los 5 eventos. Guarda `TODOIST_CLIENT_ID` y `TODOIST_CLIENT_SECRET`.
- [ ] **4.4 · Tú · Subir secretos y probar cada conexión en los dos sentidos.** Un cambio en AORAA debe aparecer allá, y uno allá debe aparecer en AORAA.
- [ ] **4.5 · Tú · Apple Calendar.** No necesita consola. En Conexiones → Apple, suscríbete al calendario de AORAA desde tu iPhone o Mac, o conecta con una contraseña de app de iCloud.

### Etapa 5 · Legal y dominio (depende del abogado)

- [ ] **5.1 · Tú · Comprar un dominio** (por ejemplo `aoraa.app` o `aoraa.mx`, el que esté libre).
- [ ] **5.2 · Tú · Pedir al abogado:**
  - El **aviso de privacidad** según la LFPDPPP. Debe cubrir ubicación, datos de calendario, uso de IA y la política para menores, que se propone para 13 años o más con permiso del tutor de 13 a 17.
  - Los **términos de uso**, incluido el uso justo de Pro.
  - El borrador técnico de qué datos se guardan está en [08-seguridad-y-privacidad.md](08-seguridad-y-privacidad.md).
- [ ] **5.3 · El equipo · Hacer B3:** páginas `/privacidad` y `/terminos` con ese texto.
- [ ] **5.4 · Tú · Apuntar el dominio a la app.** En GitHub Pages: Settings → Pages → Custom domain, más el registro DNS que indique GitHub. Después actualiza `APP_URL`, `ALLOWED_ORIGINS`, la URL del sitio en Supabase y las URLs de retorno en Google.
- [ ] **5.5 · Tú · Correo propio para enviar** (SMTP en Supabase → Authentication → Emails), porque el correo incluido manda muy pocos por hora.

### Etapa 6 · Cobros (1–2 h, más el código de B2)

- [ ] **6.1 · Tú · Decidir el precio final.** La propuesta es Pro a $99 al mes o $899 al año, y Estudiante a $59 ([07](07-modelo-de-negocio.md)).
- [ ] **6.2 · Tú · Mercado Pago** ([10 §11](10-puesta-en-marcha.md)).
  - Crea los planes de suscripción en pesos y el webhook a `billing-webhook`.
  - Guarda `BILLING_SECRET_KEY` y `BILLING_WEBHOOK_SECRET`.
- [ ] **6.3 · El equipo · Hacer B2:** función `billing-checkout`, que crea la suscripción con `external_reference` = id de la persona y regresa el enlace de pago. Conectar el botón de Planes.
- [ ] **6.4 · Tú · Activar el botón** con `VITE_BILLING_ENABLED=true` en `.env.local` y en los secretos de GitHub.
- [ ] **6.5 · Tú · Hacer un cobro de prueba.** El perfil debe pasar a `pro`. Al cancelar, debe volver a `gratis`.

### Etapa 7 · Entrar con Apple (30 min, requiere Apple Developer)

- [ ] **7.1 · Tú · Inscribirte en Apple Developer Program** (US$99 al año).
- [ ] **7.2 · Tú · Configurar "Sign in with Apple"** ([10 §3](10-puesta-en-marcha.md)): App ID, Services ID, llave `.p8` y Team ID; luego los datos en Supabase.
- [ ] **7.3 · Tú · Poner un recordatorio:** el secreto de Apple **vence cada 6 meses** y hay que regenerarlo.

### Etapa 8 · Publicar la versión web (15 min)

- [ ] **8.1 · Tú · Agregar en GitHub** (Settings → Secrets and variables → Actions) los secretos `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` y `VITE_VAPID_PUBLIC_KEY`. Funciona solo si B1 ya se hizo.
- [ ] **8.2 · Tú · Unir el PR de la rama de anoche a `main`.** Se publica solo.
- [ ] **8.3 · Tú · Revisar la página publicada:**
  - Ofrece entrar de verdad.
  - Se puede instalar como app desde el navegador del celular.
  - Llegan las notificaciones.

### Etapa 9 · Medir y ajustar la IA (1 tarde, ~US$0.40 por corrida)

- [ ] **9.1 · El equipo · Hacer B13:** correr el set de 32 frases de [04 §10](04-ia.md) contra Haiku, con y sin "thinking", y contra Sonnet.
- [ ] **9.2 · Tú · Decidir con los números:**
  - Si Sonnet aporta lo suficiente para dejarlo en el escalamiento.
  - Si los límites del plan Gratis (3 frases al día, 2 reorganizaciones a la semana) dejan el costo por usuario donde lo quieres.
  - Los límites se cambian sin programar: `update plan_quotas …` (ver [04 §8](04-ia.md)).
- [ ] **9.3 · Tú · Revisar cada semana** `admin_ai_costs` y el gasto en la consola de Anthropic. El equipo puede hacer B14 para verlo en la app.

### Etapa 10 · App para el teléfono (fase C, semanas)

- [ ] **10.1 · El equipo · Hacer B15:** proyecto Capacitor con iOS y Android, ubicación en segundo plano y geocercas, calendario del iPhone (EventKit) y compras dentro de la app. El plan está en [06 §11](06-ubicacion-y-traslados.md).
- [ ] **10.2 · Tú · Cuentas de tienda.** Apple ya está desde la etapa 7. Google Play cuesta US$25 una vez. Pide el **Small Business Program** de Apple para pagar 15% de comisión en vez de 30%.
- [ ] **10.3 · Tú · Compilar para iPhone.** Requiere una Mac con Xcode, o un servicio de compilación en la nube. Android se puede compilar en Windows con Android Studio.
- [ ] **10.4 · Tú · Probar** llegar a un lugar y los recordatorios por lugar con el teléfono bloqueado.

### Etapa 11 · Calidad antes del lanzamiento

- [ ] **11.1 · El equipo · Hacer B16:** actualizar dependencias y volver a correr todo.
- [ ] **11.2 · El equipo · Hacer B17:** pruebas automáticas de punta a punta para capturar, guardar, mover en la semana, conectar y pagar.
- [ ] **11.3 · El equipo · Hacer B19:** monitoreo de errores y analítica respetuosa de la privacidad (sin texto de las tareas).
- [ ] **11.4 · El equipo · Completar las funciones B6 a B12** según las prioridades que decidas.
- [ ] **11.5 · Tú · Prueba con 5 a 10 personas reales.** Por ejemplo: un estudiante, alguien con un negocio como impresión 3D y alguien con turnos. Recoge qué frases no entendió la app y agrégalas a las pruebas.
- [ ] **11.6 · El equipo · Hacer B18:** página de presentación.

---

## Orden recomendado si tienes poco tiempo

1. Etapas **0, 1 y 2**, más **B1**: con eso tienes la app real con cuentas e IA.
2. Etapa **3**: Google y Maps son lo que más se nota.
3. Etapa **5**: legal y dominio, porque bloquea abrir al público.
4. Etapa **9**: medir costos antes de anunciar precios.
5. Etapas **6 y 8**: cobrar y publicar.
6. Lo demás conforme crezca.
