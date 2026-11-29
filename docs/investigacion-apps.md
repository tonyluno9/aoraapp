# Investigación · Apps de tareas, calendario y agendado automático

Fecha de la investigación: 29 de noviembre de 2026. Fuente de verdad del producto: [`00-decisiones.md`](00-decisiones.md).

Este documento revisa 15 apps reconocidas para aprender **cómo funcionan** (sus patrones de interacción y de ingeniería) y decidir qué llevamos a AORAA. **No copiamos marcas, nombres ni apariencia de ninguna.** Cada dato lleva su fuente; cuando las fuentes no coinciden o no se pudo verificar, lo decimos.

---

## 1. Resumen en corto

- **Todas las apps buenas hacen fácil lo mismo: apuntar algo en segundos.** Una caja de texto que entiende "mañana a las 5" (Todoist, Things, TickTick, Fantastical) es lo básico. Lo nuevo de 2026 es **capturar con la voz y ver las tareas aparecer mientras hablas** (Todoist con su función de voz, Routine con comandos de voz).
- **Agendar solo es lo que la gente más paga, y lo que más reclama.** Las apps que acomodan el día por ti (Motion, Reclaim, Morgen, Sunsama) cobran de 10 a 34 dólares al mes. Las quejas se repiten: caras, rígidas cuando algo cambia de último momento y confusas.
- **El ritual diario funciona si es corto.** Sunsama guía a planear el día y a cerrarlo; a la gente le encanta, pero si no lo hace diario, deja de servir.
- **Nadie hace bien lo que AORAA quiere hacer:** entender una frase de la vida real ("tengo un encargo de impresión 3D para el viernes"), separar el tiempo de máquina del tiempo de la persona, sumar traslados entre lugares y avisar con un anillo cuándo ya no te cabe la semana.
- **El precio en México importa.** Casi todas cobran en dólares. Spotify cuesta 139 pesos al mes y ChatGPT Go 129 en México; un planificador en dólares sale en 120 a 670 pesos al mes.

## 2. Qué tomamos para AORAA (versión corta)

| Tomamos | Por qué |
| --- | --- |
| Captura en vivo por voz que muestra las tareas mientras hablas y acepta correcciones ("no, mejor el jueves") | Es la acción principal de AORAA y la que hoy sorprende más en el mercado |
| Contar el uso de IA solo cuando sirvió (si no salió ninguna tarea, no se cobra) | Es justo para el plan Gratis y evita enojos |
| Prioridades claras para el acomodo automático y un estado "no cupo" visible | El motor no debe esconder lo que no pudo acomodar |
| Bloques flexibles que se encogen o se mueven antes que los fijos | Así se reacomoda sin romper lo importante |
| Planear el día en 60 segundos y cerrar el día con un repaso | Ritual corto, opcional, con el anillo como centro |
| Recordatorios por lugar al llegar o salir, con radio ajustable | La gente ya los conoce y AORAA los necesita para "completar al llegar" |
| Traslado entre eventos y aviso de "sal ahora" | Pocas apps lo hacen bien; es diferenciador |
| Repaso semanal con números | Lo elogian en las apps que lo tienen |
| Bandeja de "por acomodar" | Lo que no tiene hueco no se pierde |

Lo que **evitamos**: precio en dólares sin opción local, prueba gratis que se convierte en cobro anual sorpresa, reacomodar todo sin avisar, tableros saturados, y depender solo de la IA para cosas que se resuelven con reglas.

---

## 3. Ficha por app

Formato: qué hace bien, cómo está hecha por dentro (lo que se sabe), qué elogian y qué critican, y su precio.

### 3.1 Todoist

- **Captura:** "Quick Add" con lenguaje natural y filtros escritos en tus palabras en todos los planes ([precios de Todoist](https://www.todoist.com/pricing)).
- **Voz (función de captura por voz, lanzada en 2025–2026):** abres la captura, hablas y **las tareas aparecen en vista previa mientras hablas**, no al terminar. Puedes corregir de palabra ("en realidad quise decir…") o borrar ("quita eso"), y terminas diciendo que ya acabaste o tocando la palomita. Detecta fechas, prioridades y duraciones ([ayuda de Todoist](https://www.todoist.com/help/articles/dictate-to-add-tasks-with-ramble-P1Raq7vVF)).
- **Ingeniería:** según TechCrunch usa un modelo de audio en vivo de Google (Gemini 2.5 Flash Live vía Vertex AI), sin paso de transcripción separado ([TechCrunch, 21 ene 2026](https://techcrunch.com/2026/01/21/todoists-app-now-lets-you-add-tasks-to-your-to-do-list-by-speaking-to-its-ai/); [Product Talk](https://www.producttalk.org/building-todoist-ramble-how-doist-turned-voice-braindumps-into-real-time-task-capture/)). La empresa dice que no guarda el audio ni lo usa para entrenar.
- **Límite gratis de la voz:** 10 sesiones al mes; **una sesión solo cuenta si se encontró al menos una tarea** ([ayuda de Todoist](https://www.todoist.com/help/articles/dictate-to-add-tasks-with-ramble-P1Raq7vVF); [precios](https://www.todoist.com/pricing)).
- **Gratis:** 5 proyectos personales, 3 filtros, 1 calendario conectado, historial de 1 semana ([precios](https://www.todoist.com/pricing)).
- **Precio:** Pro 7 USD/mes o 60 USD/año; Business 10 USD/usuario/mes u 8 USD con pago anual ([ayuda de Todoist](https://www.todoist.com/help/articles/todoist-plans-pricing)).

### 3.2 TickTick

- **Captura:** lenguaje natural incluido en el plan gratis ([TickTick](https://ticktick.com/about/upgrade)).
- **Elogios:** temporizador Pomodoro con estadísticas de tus horas más productivas; seguimiento de hábitos básico pero suficiente; buen precio ([The Digital Project Manager](https://thedigitalprojectmanager.com/tools/ticktick-review/); [Capterra](https://www.capterra.com/p/170641/TickTick/reviews/)).
- **Críticas:** la interpretación de fechas dentro del título "no es perfecta" para algunos; pocas integraciones; colaboración limitada ([Capterra](https://www.capterra.com/p/170641/TickTick/reviews/)).
- **Gratis:** hasta 9 listas con 99 tareas cada una, recordatorios, sincronización ([TickTick](https://ticktick.com/about/upgrade)).
- **Precio:** Premium 49.99 USD/año ([TickTick](https://ticktick.com/about/upgrade)). Varios sitios aún muestran 35.99 USD; parece desactualizado. Un comentario reporta precios distintos por país (no verificado).

### 3.3 Things 3

- **Captura:** escribe "mañ…" o "en cuatro días" o "mié 8pm" y lo entiende mientras tecleas ([Cultured Code](https://culturedcode.com/things/features/)).
- **Patrones:** la vista **Hoy** muestra primero los eventos del calendario y luego tus pendientes; una sección **Esta noche** separa lo de más tarde; **Próximos** deja reprogramar arrastrando ([Cultured Code](https://culturedcode.com/things/features/)).
- **Críticas conocidas:** solo existe para Apple.
- **Precio:** pago único por plataforma, sin suscripción: iPhone 9.99, iPad 19.99 y Mac 49.99 USD ([Cultured Code](https://culturedcode.com/things/mac/store); [TechRadar](https://www.techradar.com/reviews/things-3)).

### 3.4 Structured

- **Patrones:** línea de tiempo visual del día con arrastrar y soltar; bandeja para capturar y ordenar después; widgets interactivos y actividades en vivo; accesibilidad seria (VoiceOver, control por voz, tipografía para dislexia) ([App Store](https://apps.apple.com/us/app/structured-daily-planner/id1499198946)).
- **Pro:** conectar calendarios, tareas repetidas, plan del día con IA y **"Replan", que reacomoda solo las tareas que se te pasaron** ([App Store](https://apps.apple.com/us/app/structured-daily-planner/id1499198946)).
- **Calificación:** 4.8 de 5 con 169 mil calificaciones en la tienda de EE. UU. ([App Store](https://apps.apple.com/us/app/structured-daily-planner/id1499198946)).
- **Críticas:** lo valioso (IA, calendario, repeticiones) está detrás del pago ([Saner.ai](https://blog.saner.ai/structured-review/), blog de un competidor).
- **Precio:** la ficha muestra Pro mensual, anual y de por vida (99.99 USD de por vida), pero los montos cambian por país y fecha; **no pudimos verificar un precio único**.

### 3.5 Sunsama

- **Patrón principal:** un **ritual guiado para planear el día** y otro para **cerrarlo** con reflexión ([Sunsama](https://www.sunsama.com/features/daily-planning-and-shutdown)). Su versión nueva "Autoplan" arma un borrador del día que puedes revisar, ajustar o deshacer ([ayuda de Sunsama](https://help.sunsama.com/docs/daily-planning)).
- **Elogios:** te obliga a ser realista con lo que cabe en el día; el cierre diario ([roadmap de Sunsama](https://roadmap.sunsama.com/improvements/p/customize-plan-your-day-steps-daily-planning-share-your-plan-prompts-template)).
- **Críticas:** el precio; no es un gestor de tareas completo; si no haces el ritual diario, no sirve ([Saner.ai](https://www.saner.ai/blogs/sunsama-reviews); [Capterra](https://www.capterra.com/p/145616/Sunsama/reviews/)).
- **Precio:** 22 USD/mes, o 17 USD/mes con pago anual (204 USD/año). Prueba de 14 días sin tarjeta. Sin plan gratis ([Sunsama](https://sunsama.com/pricing)).

### 3.6 Motion

- **Ingeniería del acomodo:** ordena por prioridad (lo urgente primero, luego alta, media y baja), luego por fecha límite y usa la duración estimada. **Si algo no cabe, lo marca como "no cupo"** en lugar de esconderlo ([ayuda de Motion](https://www.usemotion.com/help/time-management/auto-scheduling/reference-auto-scheduling/what-auto-scheduling-considers); [cómo funciona](https://www.usemotion.com/help/time-management/auto-scheduling/reference-auto-scheduling/how-auto-scheduling-works-behind-the-scenes)). Las páginas de ayuda no coinciden del todo sobre dónde entran las fechas límite estrictas.
- **Elogios:** reacomoda solo cuando algo cambia en vez de solo avisar del choque ([Capterra](https://www.capterra.com/p/214264/Motion/reviews/)).
- **Críticas:** precio alto que ha subido varias veces; rígido con cambios de último momento; tarda en reajustar; interfaz saturada; app móvil débil; una queja de una prueba que se volvió cobro anual ([Capterra](https://www.capterra.com/p/214264/Motion/reviews/); [Trustpilot](https://www.trustpilot.com/review/www.usemotion.com?page=10); [Saner.ai](https://blog.saner.ai/motion-reviews)).
- **Precio:** su página muestra Pro AI 19 USD/usuario/mes y Business AI 29 USD, con 7,500 y 15,000 créditos de IA al mes, sin decir si es pago mensual o anual ([Motion](https://www.usemotion.com/pricing)). Terceros reportan 49 USD mensual o 29 USD anual para individuos ([Morgen](https://morgen.so/blog-posts/motion-pricing)). **Las cifras no coinciden.** Sin plan gratis, solo prueba ([Dupple](https://dupple.com/pricing/motion)).

### 3.7 Reclaim.ai

- **Ingeniería:** "hábitos" con prioridad de crítica a baja. Los de mayor prioridad pueden desplazar a los de menor. **Nunca pisa eventos que no creó ella.** Cada bloque tiene un nivel de defensa: el más flexible se encoge si hace falta y el más defensivo aparta toda la ventana ([ayuda de Reclaim](https://help.reclaim.ai/en/articles/4129152); [blog de Reclaim](https://reclaim.ai/blog/block-time-automatically-habits-routines)).
- **Elogios:** los hábitos flexibles; el correo de repaso semanal ([G2](https://g2.com/products/reclaim-ai/reviews)).
- **Críticas:** no aporta mucho si tu calendario es ligero y predecible ([ClickUp](https://clickup.com/learn/topic/productivity/tools/reclaim/), competidor).
- **Precio:** Lite gratis (1 usuario, 1 semana de horizonte de agendado, 2 calendarios); Starter 10 USD/mes anual o 12 mensual; Business 15 u 18; Enterprise 22 solo anual ([Reclaim](https://reclaim.ai/pricing)).

### 3.8 Akiflow

- **Patrones:** **bandeja universal** que junta pendientes de varias apps; **barra de comandos** con lenguaje natural, todo con el teclado; bloques de tiempo arrastrando ([Capterra](https://www.capterra.com/p/232035/Akiflow/reviews/); [G2](https://www.g2.com/products/akiflow/reviews)).
- **Críticas:** app móvil lenta e incompleta; sin plan gratis y prueba de solo 7 días; algunas integraciones son de una sola vía ([Capterra](https://www.capterra.com/p/232035/Akiflow/reviews/); [Saner.ai](https://blog.saner.ai/akiflow-reviews)).
- **Precio:** 34 USD/mes o 19 USD/mes con pago anual (228 USD/año); 40% de descuento a estudiantes en el plan anual ([Ellie Planner](https://ellieplanner.com/productivity-copilot/akiflow-pricing); [UseCarly](https://www.usecarly.com/blog/akiflow-pricing/)). Una reseña dice que ajusta precios por país (paridad de poder de compra); no lo verificamos en su sitio.

### 3.9 Google Calendar

- **Patrones:** gratis; una tarea con fecha y hora aparece sola en el calendario; "Time Insights" muestra en qué se te va el tiempo; página de reservas ([Google Workspace](https://workspace.google.com/intl/en_ca/products/calendar)).
- **IA:** desde enero de 2026 sugiere horarios de reunión según la disponibilidad de todos ([Google Workspace Updates](https://workspaceupdates.googleblog.com/2026/01/improved-meeting-suggestions-gemini-calendar.html)).
- **"Hora de salir":** no encontramos una función propia confirmada en Google Calendar ([foro de Google](https://support.google.com/calendar/thread/242500740/i-can%E2%80%99t-set-travel-time-in-calendar?hl=en)).

### 3.10 Apple Recordatorios y Calendario

- **Recordatorios por lugar:** eliges un lugar, decides si te avisa **al llegar o al salir** y ajustas el radio. Necesita los servicios de ubicación. Siri acepta frases como "recuérdame llamar a mi esposa cuando llegue a casa" ([soporte de Apple](https://support.apple.com/102484)).
- **Calendario:** tiempo de traslado por evento y alerta de "hora de salir" calculada con Mapas. **El traslado no se actualiza solo si cambias el lugar** ([soporte de Apple](https://support.apple.com/guide/calendar/icl43600/mac)).
- **Precio:** incluidas con el sistema.

### 3.11 Fantastical

- **Patrones:** lenguaje natural ("comida con Sara mañana a la 1"); reenviar un correo para que la IA saque el evento; 14 widgets, de pantalla de bloqueo incluidos; "sets" de calendarios por contexto ([Flexibits](https://flexibits.com/fantastical)).
- **Precio:** su página no muestra montos. Terceros reportan 6.99 USD/mes o 56.99 USD/año ([Lifestack](https://lifestack.ai/blog/fantastical-pricing); [Morgen](https://morgen.so/blog-posts/fantastical-pricing)). No verificado en la fuente oficial.

### 3.12 Amie

- **Patrones:** calendario y pendientes juntos; arrastrar pendientes al calendario es lo más elogiado; diseño muy cuidado ([Product Hunt](https://www.producthunt.com/products/amie-2/reviews); [Ellie Planner](https://ellieplanner.com/comparisons/amie-calendar-review)).
- **Críticas:** solo iOS y macOS; cambió de rumbo varias veces ([ClickUp](https://clickup.com/blog/amie-calendar-review/); [efficient.app](https://efficient.app/apps/amie)).
- **Precio:** **no verificado.** Su página dice "empieza gratis" y que el anual ahorra 20%, sin montos ([Amie](https://amie.so/pricing)); terceros dan cifras que se contradicen.

### 3.13 Morgen

- **Patrón:** un planificador que acomoda tus tareas alrededor de tus juntas y **vuelve a planear cuando tu día cambia** ([Morgen](https://morgen.so/pricing)).
- **Precio:** Pro 15 USD/mes anual o 30 USD mensual; sin plan gratis; prueba de 14 días sin tarjeta; 25% de descuento a estudiantes; cobra a través de un revendedor (Paddle) que maneja impuestos ([Morgen](https://morgen.so/pricing)).

### 3.14 Routine

- **Patrones:** tablero para capturar tareas y notas; asistente de IA y **comandos de voz con IA en el plan gratis**; bloques de tiempo arrastrando desde el plan Personal ([Routine](https://www.routine.co/pricing)).
- **Precio:** Gratis con 250 créditos de IA; Personal 5 USD/mes (500 créditos); Professional 10 USD/mes (7,000 créditos); Business 15 USD/usuario ([Routine](https://www.routine.co/pricing)). La página muestra descuentos sin explicar si son por pago anual.

### 3.15 Otras referencias de precio en México

| Servicio | Precio en México | Fuente |
| --- | --- | --- |
| Spotify Premium Individual | 139 MXN/mes; 1,390 MXN/año | [SDP Noticias](https://www.sdpnoticias.com/tecnologia/cuanto-cuesta-spotify-en-mexico-precios-de-cada-plan-actualizados/) |
| ChatGPT Go | 129 MXN/mes en App Store (salió a 110) | [GEO Toolbox](https://geotoolbox.ai/es/blog/precio-chatgpt); [TechRadar México](https://global.techradar.com/es-mx/ai-platforms-assistants/chatgpt/chatgpt-go-podria-merecer-la-pena-el-cambio-a-un-plan-inferior-el-nuevo-plan-economico-de-openai-cuesta-un-60-por-ciento-menos-que-el-plus) |
| ChatGPT Plus | 399 MXN/mes | [TechRadar México](https://global.techradar.com/es-mx/ai-platforms-assistants/chatgpt/chatgpt-go-podria-merecer-la-pena-el-cambio-a-un-plan-inferior-el-nuevo-plan-economico-de-openai-cuesta-un-60-por-ciento-menos-que-el-plus) |
| Todoist | Solo en USD en su ayuda; no encontramos precio en MXN | [Todoist](https://www.todoist.com/help/articles/todoist-plans-pricing) |

Tipo de cambio usado en todos los documentos: **19.66 MXN por dólar** (FIX de Banxico del 27/11/2026, [Banxico](https://www.banxico.org.mx/tipcamb/tipCamMIAction.do?idioma=sp)).

---

## 4. Tabla comparativa

Precios en USD tal como los publica cada app o, si se indica, según terceros. "—" = no tiene o no se confirmó.

| App | Captura en lenguaje natural | Voz | Bandeja | Agenda sola | Arrastrar para mover | Ritual diario | Lugar / traslado | Gratis | Pago (mensual / anual) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Todoist | Sí | Sí, en vivo | Sí | — | Sí (calendario en Pro) | — | — | Sí, voz 10/mes | 7 / 60 al año |
| TickTick | Sí | No confirmado | Sí | — | Sí | — | — | Sí, 9 listas | — / 49.99 al año |
| Things 3 | Sí | Vía Siri | Sí | — | Sí | Hoy / Esta noche | — | No | Pago único 9.99 a 49.99 |
| Structured | Beta | Vía Siri | Sí | Plan del día con IA y Replan (Pro) | Sí | Línea de tiempo | — | Sí | No verificado |
| Sunsama | — | — | Sí | Borrador del día | Sí | Sí, planear y cerrar | — | No | 22 / 17 al mes |
| Motion | — | — | Sí | Sí, completo | Sí | — | — | No | Cifras en conflicto (19–49) |
| Reclaim | — | — | — | Sí, hábitos y prioridades | Sí | Repaso semanal | — | Sí, Lite | 12 / 10 al mes |
| Akiflow | Sí, barra de comandos | — | Universal | — | Sí | Sí | — | No | 34 / 19 al mes |
| Google Calendar | Parcial | Asistente | — | Sugiere horarios de juntas | Sí | — | No confirmado | Sí | Incluido |
| Apple Recordatorios y Calendario | Sí | Siri | — | — | Sí | — | Sí: lugar al llegar o salir y hora de salir | Sí | Incluido |
| Fantastical | Sí, su sello | — | — | — | Sí | — | — | Prueba | 6.99 / 56.99 al año (terceros) |
| Amie | Sí | — | Pendientes | — | Sí, su sello | — | — | Parece que sí | No verificado |
| Morgen | — | — | Sí | Sí, vuelve a planear | Sí | — | — | No | 30 / 15 al mes |
| Routine | Sí | Sí, comandos | Sí | Con IA | Sí (Personal en adelante) | Tablero | — | Sí, 250 créditos | 5–15 al mes |
| **AORAA (meta)** | **Sí** | **Sí, eje del producto** | **Sí** | **Sí, por reglas; IA solo si hace falta** | **Sí** | **Sí, de 60 s** | **Sí, con transporte y "sal ahora"** | **Sí, con IA limitada** | **Ver `07-modelo-de-negocio.md`** |

---

## 5. Qué tomamos para AORAA (detalle)

Cada punto dice el patrón, de dónde lo aprendimos y cómo lo hacemos a nuestra manera.

### 5.1 Captura

1. **La voz muestra lo que entendió mientras hablas.** Inspirado en la captura de voz en vivo de Todoist. En AORAA: el navegador transcribe (sin costo para nosotros), el intérprete local va armando tarjetas de borrador en vivo y solo al terminar, si alguna frase quedó con baja confianza, se manda a la IA. Así la mayoría de las frases nunca gasta tokens.
2. **Correcciones de palabra.** "No, mejor el jueves", "quita la última". El intérprete local puede reconocer estas órdenes con reglas; no hace falta IA.
3. **Solo cuenta lo que sirvió.** Del límite gratis de Todoist: una sesión cuenta solo si salió una tarea. En AORAA, una frase con IA cuenta contra tu cuota **solo si la IA devolvió al menos una tarea o una respuesta útil**. Las frases que entendió el intérprete local nunca cuentan.
4. **Lenguaje natural también en el texto,** con vista previa mientras escribes (Things, TickTick, Fantastical). AORAA ya lo hace al confirmar; lo llevamos a "mientras escribes".
5. **Bandeja de "por acomodar".** Structured, Akiflow y Things tienen una bandeja. AORAA ya tiene Pendientes; lo reforzamos como el lugar donde cae lo que no cupo, con un botón para acomodarlo.

### 5.2 Agendado

6. **Orden de prioridad explícito y visible:** fijo > urgente > fecha límite más cercana > prioridad > lo demás (Motion). Lo que no cabe se marca "no cupo" y va a la bandeja con el motivo. Nada se esconde.
7. **Bloques con nivel de flexibilidad** (Reclaim): fijo (no se mueve), protegido (se mueve, no se encoge; por ejemplo el sueño) y flexible (se mueve y puede encogerse hasta un mínimo). El motor mueve primero lo flexible.
8. **Nunca pisar lo que no creó AORAA.** Los eventos de calendarios conectados son fijos por defecto (Reclaim).
9. **Reacomodar es una propuesta, no una sorpresa.** Contra la queja de Motion ("rígido", "no sé qué cambió"): AORAA siempre muestra el antes y el después y deja **deshacer** (Sunsama deja deshacer su borrador del día).
10. **Reacomodar lo que se pasó** (Replan de Structured): al día siguiente, las tareas no hechas se proponen en tus huecos con un solo toque, por reglas y sin IA.

### 5.3 Ritual y repaso

11. **Planear el día en 60 segundos** (idea de Sunsama, más corta): en la mañana, el anillo de hoy, 3 decisiones como máximo y listo. Opcional, nunca obligatorio.
12. **Cierre del día y repaso semanal con números** (Sunsama, Reclaim): horas planeadas contra hechas, sueño, lo que se movió. Los números los calcula la app; la IA solo los explica, y solo en Pro o si quedan frases en tu cuota.

### 5.4 Lugar y traslado

13. **Recordatorios al llegar o al salir con radio ajustable** (Apple Recordatorios). En AORAA, además, "completar al llegar" con pregunta o en automático según tus ajustes.
14. **Hora de salir** (Apple Calendario), pero **que sí se actualice cuando cambian el lugar o el transporte**, que es justo la falla documentada de Apple. Si el coche está en el mecánico, el traslado se recalcula en transporte público.

### 5.5 Superficies fuera de la app

15. **Widgets y pantalla de bloqueo** (Structured, Fantastical): en la app nativa, un widget con el anillo de hoy y un botón de micrófono. En la PWA, notificaciones con acciones ("Ya salí", "Posponer 10 min").

### 5.6 Precio y confianza

16. **Prueba sin tarjeta** (Sunsama, Morgen) y **descuento a estudiantes** (Akiflow 40%, Morgen 25%).
17. **Precio en pesos** y pagos locales; nada de cobro anual sorpresa (la queja de Motion).

## 6. Qué evitamos

- **Precios altos en dólares** (Motion, Akiflow, Sunsama): en México se sienten caros frente a Spotify o ChatGPT Go.
- **Tableros saturados** (queja de Motion): la pantalla principal de AORAA tiene dos cosas, el botón de captura y la semana.
- **Reacomodar sin explicar:** cada movimiento trae su razón, como ya hace el motor de AORAA.
- **App móvil de segunda** (Motion, Akiflow): AORAA es primero móvil.
- **Depender de la IA para todo:** los competidores con créditos de IA (Motion, Routine) muestran que la IA cuesta; AORAA resuelve con reglas todo lo que se puede (ver `00-decisiones.md`).
- **Copiar la apariencia de cualquiera:** conservamos la identidad oscura, el morado y el anillo de carga.

---

## 7. Notas de ingeniería (para el equipo)

- **Voz en vivo sin gastar tokens en cada palabra:** usar el reconocimiento de voz del navegador (o el del sistema en la app nativa) para el texto, pasar cada frase terminada por el intérprete determinista (`src/lib/parser.ts`) y solo enviar a la IA la frase completa cuando la confianza esté baja. Todoist usa un modelo de audio en vivo (según TechCrunch), lo que implica pagar por audio; nosotros no.
- **Estado "no cupo":** agregar al motor un resultado explícito `noCupo` con motivo (`sin hueco antes de la fecha límite`, `choca con fijo`, `traslado no cabe`), en lugar de dejar la tarea sin agendar en silencio.
- **Niveles de flexibilidad:** campo `flex: 'fijo' | 'protegido' | 'flexible'` y `minDurationMin` para los flexibles que se pueden encoger.
- **Deshacer:** guardar el plan anterior al aplicar una reorganización; un toque restaura.
- **Traslados con Google Maps:** según la página de políticas de la Routes API, **solo se permite guardar latitud y longitud hasta 30 días y los place ID sin límite; no encontramos permiso explícito para guardar duraciones o distancias**, y no se permite crear contenido derivado como convertir tiempos de manejo en voz ([políticas de Routes API](https://developers.google.com/maps/documentation/routes/policies)). Esto afecta el plan de "caché" de `00-decisiones.md`: la caché debe limitarse a lo permitido y conviene que alguien revise los términos antes de lanzar. Además hay que mostrar la atribución "Google Maps" junto a los tiempos calculados.

## 8. Notas de verificación

- Los precios de Motion, Structured, Amie y Fantastical **no coinciden entre fuentes o no se pudieron ver en la página oficial**; están marcados arriba.
- La mayoría de las opiniones vienen de Capterra, G2, Trustpilot y blogs. Varios blogs son de competidores (ClickUp, Saner.ai, Morgen, Lifestack), así que sus opiniones se toman como señal, no como verdad.
- No encontramos hilos de Reddit en los resultados de búsqueda, así que no citamos Reddit.
- No encontramos tasas de conversión específicas de apps de productividad; las tasas generales están en `07-modelo-de-negocio.md`.
