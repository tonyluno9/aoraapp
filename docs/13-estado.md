# 13 · Estado del trabajo (noche del 29 al 30 de noviembre de 2026)

Léelo primero. Resume qué quedó hecho, qué se probó, qué falta y qué decisiones te tocan.

## En una frase

La app quedó completa en **modo local** (funciona hoy, sin llaves) y con todo el **código del modo nube** listo: servidor, IA, conexiones y notificaciones. Falta que crees el proyecto de Supabase y pongas las llaves siguiendo [10-puesta-en-marcha.md](10-puesta-en-marcha.md); hasta entonces, nada de lo que usa servicios externos se ha probado contra el servicio real.

## Dónde está el trabajo

- **Rama local `noche-aoraa`**, en tu computadora. **No se subió nada a GitHub**, como pediste.
- Sale de `pruebas-y-correcciones` (el PR #1, todavía abierto en GitHub). Para publicarlo: primero unir el PR #1 a `main`, luego subir `noche-aoraa` y abrir otro PR.
- Para probarlo en tu computadora: `npm install` y `npm run dev`.

## Qué quedó hecho

### Documentación (`docs/`)

| Documento | Contenido |
|---|---|
| [00-decisiones](00-decisiones.md) | Tus requisitos y las decisiones de esta noche |
| [01-vision-y-requerimientos](01-vision-y-requerimientos.md) | Problema, personas, RF-01 a RF-58, RNF-01 a RNF-14 |
| [02-casos-de-uso](02-casos-de-uso.md) | 43 casos de uso con diagramas, y si usan IA o no |
| [03-arquitectura](03-arquitectura.md) | Componentes, despliegue, modelo de datos (27 tablas), secuencias, contratos |
| [04-ia](04-ia.md) | Enrutador "¿hace falta IA?", acciones, prompts, cuotas, antiabuso, costos, evaluación |
| [05-integraciones](05-integraciones.md) | Google, Microsoft, Notion, Todoist, Apple, Maps, Web Push |
| [06-ubicacion-y-traslados](06-ubicacion-y-traslados.md) | Lugares, traslados, transporte, llegada, recordatorios |
| [07-modelo-de-negocio](07-modelo-de-negocio.md) | Precios, límites, costo por usuario, equilibrio, pagos |
| [08-seguridad-y-privacidad](08-seguridad-y-privacidad.md) | Datos, cifrado, privacidad, amenazas, ley mexicana |
| [09-diseno](09-diseno.md) | Rediseño, tema claro, pantallas (§17: lo que se construyó) |
| [10-puesta-en-marcha](10-puesta-en-marcha.md) | **Tu lista de pasos para mañana** |
| [11-pruebas](11-pruebas.md) | Estrategia de pruebas |
| [12-hoja-de-ruta](12-hoja-de-ruta.md) | Fases A a D |
| [investigacion-apps](investigacion-apps.md) | 15 apps de tareas y calendario, con fuentes |

### La app (funciona hoy en modo local)

- **Inicio:** botón de audio grande, cuadro para escribir y tablero de la semana (anillo de la semana, 7 días, la frase más importante, lo que sigue).
- **Captura:** voz o texto, tarjetas editables (lugar, máquina, recurso, repetición), "Así queda tu semana" antes de guardar, deshacer.
- **Motor sin IA:**
  - Traslados entre lugares y transporte disponible ("el coche está en el taller hasta el miércoles").
  - Sueño protegido y recursos con horario.
  - **Tareas desatendidas**: una impresión 3D de 8 h te ocupa solo para arrancarla y recogerla.
  - Preferencias de horario, repeticiones reales, subtareas y estado derivado.
- **Enrutador de IA:** el intérprete local da un nivel de confianza. Si entiende, no llama a nadie; si no, en modo nube llama a Haiku y, solo si hace falta, a Sonnet. Las frases ajenas a la agenda se rechazan sin gastar.
- **Semana:** traslados, carril de máquina, franja de sueño, barra de 7 anillos en celular, reorganizar con reglas.
- **Ajustes (`/ajustes`):** perfil, sueño, horario, preferencias, lugares (con asistente), transporte, recursos, recordatorios por lugar, notificaciones, ubicación, plan y uso de IA, apariencia (tema claro y oscuro) y cuenta.
- **Ubicación (opcional):** completar al llegar (preguntar o automático) y recordatorios al pasar cerca, al estar o en ruta.
- **Notificaciones:** recordatorios y "sal ahora" con la app abierta, más Web Push en modo nube. Es instalable (PWA).
- **Conexiones, Planes, Repaso** y detalle de tarea, rediseñados.

### Servidor (`supabase/`, listo para desplegar)

- 7 migraciones: 27 tablas con seguridad por filas, cuotas, bloqueos por abuso, colas de sincronización y trabajos programados.
- 21 Edge Functions:
  - `ai`: Haiku primero, Sonnet solo si hace falta, con caché, cuotas, topes de gasto y prompts protegidos contra inyección.
  - Traslados y lugares: `travel`, `places`.
  - Conexiones: `oauth-start`/`oauth-callback`, sincronización y webhooks de Google, Classroom, Microsoft, Notion, Todoist y Apple, y `ics` para el calendario de Apple.
  - Avisos y resúmenes: `notify` (Web Push), `weekly-review` (por lotes, 50% más barato).
  - Cuentas y operación: `account`, `maintenance`, `billing-webhook` (Mercado Pago).

## Qué se verificó

- **368 pruebas automáticas pasan** (`npm run check`: tipos de TypeScript y pruebas de la app y del servidor). Al empezar la noche eran 30.
- **Compila** la app normal y la versión para GitHub Pages.
- **`deno check`** pasa en las 21 funciones del servidor.
- **SQL:**
  - Las 7 migraciones pasaron por el analizador real de Postgres.
  - Se ejecutaron en un Postgres simulado (PGlite) con 38 comprobaciones de cuotas, seguridad por filas, permisos y borrado de cuenta.
  - Así se encontró y corrigió un fallo real al aceptar tareas compartidas.
- **En el navegador**, modo local, escritorio y celular:
  - El inicio y la semana.
  - La captura de "mi coche está en el taller hasta el miércoles y el viernes tengo que imprimir el encargo de Juan, son 8 horas de impresión": entendió el coche y creó una tarea de trabajo de 8 h con arranque y recoger.
  - Frases fuera de tema, reorganizar con reglas y las conexiones.
- **Fallos encontrados al probar y ya corregidos:**
  - "son 8 horas" se separaba como otra tarea.
  - Avisos falsos de choque con las clases mientras la máquina trabaja sola.
  - En domingo, las tareas de ejemplo quedaban sin lugar.
  - Dos fallos de reorganizar y de recordatorios por lugar.

## Probado con las llaves reales (29 de noviembre de 2026, tarde)

Proyecto de Supabase **aora** (`bfwnbaxgqjncphawldsd`), con Anthropic y Google configurados:

| Qué | Resultado |
|---|---|
| Migraciones y planes | 32 tablas, todas con RLS; 3 planes y 29 cuotas |
| 21 Edge Functions | Publicadas y respondiendo |
| Tareas programadas (pg_cron) | 7 activas; `aoraa-sync-push` corre cada minuto |
| Sesión sin cuenta y entrar con Google | Funcionan |
| Frase sencilla | Sin IA, $0; se sincroniza con la base |
| Frase de impresión 3D con Haiku | 4 tareas encadenadas, recurso nuevo y una pregunta; **US$0.00044**, 3 s |
| Cuota de la sesión sin cuenta (2 al día) | Corta como debe y cae al intérprete local |
| Google Places y Routes | Buscador de direcciones y traslados reales (39 min en coche, Zócalo → CU) |
| Google Calendar | Trae los eventos (66) y manda las tareas de AORAA al calendario "AORAA" |

**Fallos que salieron al usar los servicios reales (todos corregidos y publicados):**

- La API rechazaba `interpret`: tenía 18 campos nullable y el límite es 16.
- Haiku gastaba todo su tope "pensando" y no respondía. Se apagó el thinking.
- Una frase con 4 tareas cortaba el JSON; el tope subió a 1,500 tokens y hay reintento.
- La IA volvía a preguntar después de contestarle.
- Elegir una dirección borraba el nombre del lugar.
- Al volver de Google se perdía el código de acceso y no se entraba.
- Las conexiones regresaban a la página publicada en lugar de a la app local.
- Los lugares por defecto nunca se subían, así que una tarea con lugar se descartaba y no llegaba a Google.
- Los títulos dictados guardaban la frase completa ("Ahora quiero que me agendes…").

**Pendiente visto en estas pruebas:**

- El medidor de IA de la sesión sin cuenta muestra los números de Gratis ("3 de 3") en lugar de 2.
- La tarea creada antes de la corrección de lugares se perdió: hay que volver a crearla.

## Qué NO se pudo verificar (necesita tus llaves)

- El servidor corriendo en un Supabase real (`supabase db reset`, pgTAP, despliegue). Docker no estaba disponible.
- Llamadas reales a Claude (Haiku y Sonnet), Google Maps, Google Calendar, Classroom, Microsoft, Notion, Todoist, iCloud, Mercado Pago y Web Push.
- Cuánto gasta de verdad cada frase. Las cifras de [07](07-modelo-de-negocio.md) y [04](04-ia.md) son estimaciones; [04 §10](04-ia.md) trae el set de 32 frases para medirlo y decidir si Sonnet hace falta.
- La llegada a un lugar con el teléfono real. En la web solo funciona con la app abierta; para que funcione en segundo plano hace falta la app nativa (fase C).

## Tus decisiones pendientes

1. **Precio:**
   - Pro a **$99 MXN/mes o $899/año**, Estudiante a $59/$539, con prueba de 14 días sin tarjeta.
   - Límites del plan Gratis: 3 frases con IA al día, 2 reorganizaciones con IA a la semana y 10 traslados de Maps al mes.
   - Detalle en [07](07-modelo-de-negocio.md).
2. **¿Calendarios conectados y voz gratis para todos?** La pantalla de Planes ya lo muestra así, siguiendo la regla de que lo que no usa IA es ilimitado.
3. **"Mi límite de Claude se acaba a las 3":** ¿significa "lo uso hasta las 3" o "no puedo hasta las 3"? Hoy la app lo toma como "hasta las 3" y, con IA, pregunta si hay duda.
4. **Guardar tiempos de Google Maps:** los términos de Google no dicen claro si se pueden guardar las duraciones. Quedó una caché corta y configurable (`TRAVEL_CACHE_TTL_HOURS`); conviene revisarlo antes de lanzar.
5. **¿El asistente de lugares cuenta contra la cuota de Maps?** Hoy se cuenta por par de lugares; 10 al mes no alcanza para la matriz inicial de 5 lugares.
6. **Categorías:** solo hay 5 (escuela, trabajo, salud, personal, deporte). ¿Agregamos categorías propias, como "impresión 3D"?
7. **Completar al llegar en modo automático:** hoy completa todas las tareas de ese lugar. La documentación proponía solo las que empiezan con "ir a…".
8. **Dominio propio:** Google exige un dominio verificado y una política de privacidad para los permisos de calendario. Con `github.io` es difícil, y en modo de prueba los permisos vencen cada 7 días.
9. **Menores de edad:** se propone 13 años o más, con permiso del tutor de 13 a 17. Conviene confirmarlo con un abogado (LFPDPPP 2025).
10. **Pagos:** Mercado Pago en la web. En las apps nativas, Apple y Google obligan a usar sus compras.

## Límites conocidos

- La lógica de agendar está unificada en `planTasks`. Solo `nextSlotFor` (pantalla de detalle) sigue por el camino viejo.
- Las tareas desatendidas modelan arranque y recoger, no pasos intermedios (cambiar filamento cada 4 h).
- Repeticiones: diaria, semanal por días y mensual por día. "Cada tercer jueves" requiere la IA.
- Borrar una instancia de una serie vuelve a aparecer al expandirla, porque aún no se guardan excepciones.
- Falta preguntar "¿dónde es 'Natación'?" durante la captura, y las acciones sobre un traslado que no cabe.
- `npm audit` sigue marcando vulnerabilidades de herramientas de desarrollo. Arreglarlas requiere subir Vite y React Router de versión mayor; queda para después.
- Notion fijado a la versión de API 2022-06-28. Detalles a confirmar de Todoist, iCloud y Microsoft Graph en [10](10-puesta-en-marcha.md).

## Siguiente paso

Sigue [10-puesta-en-marcha.md](10-puesta-en-marcha.md) en orden:

1. Crear el proyecto de Supabase.
2. Aplicar las migraciones.
3. Poner los secretos (Anthropic primero, porque con eso ya funciona la IA).
4. Desplegar las funciones.
5. Poner `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` en `.env.local`.
6. Probar la lista final.

Luego mide el gasto real con el set de evaluación de [04 §10](04-ia.md).
