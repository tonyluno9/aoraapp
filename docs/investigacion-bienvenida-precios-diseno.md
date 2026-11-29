# Investigación · Bienvenida, precio de la IA y dirección visual

Fecha: 29 de noviembre de 2026. Fuente de verdad: [`00-decisiones.md`](00-decisiones.md). Se apoya en [`investigacion-apps.md`](investigacion-apps.md) (15 apps ya revisadas: no se repite), [`07-modelo-de-negocio.md`](07-modelo-de-negocio.md) y [`09-diseno.md`](09-diseno.md).

**Reglas de este documento:** cada dato externo lleva su fuente. Lo que no pudimos verificar dice **(no verificado)**. Lo que es estimación nuestra dice **Supuesto**. No inventamos estadísticas: cuando una app no publica algo, lo decimos. Dólares a pesos a **19.66 MXN por dólar**, como en `07`.

---

## 0. Resumen para el dueño

**1. La bienvenida (primer uso).** Hoy la app abre con 3 tarjetas que explican qué hace y luego pide entrar. La investigación dice que esas tarjetas casi no ayudan ([NN/g](https://www.nngroup.com/articles/mobile-tutorials/)) y que conviene dejar que la persona logre algo antes de pedirle cuenta ([Apple](https://developer.apple.com/design/human-interface-guidelines/launching); [Duolingo, vía Appcues](https://goodux.appcues.com/blog/duolingo-user-onboarding)). Proponemos **9 pantallas cortas, unos 85 segundos**:

1. Bienvenida: eliges tema (sistema, oscuro, claro) y aceptas Términos y Aviso de privacidad.
2. ¿Quién eres y a qué te dedicas? (botones, no texto largo).
3. Tu horario (ya viene llenado según tu ocupación; solo corriges).
4. Tu sueño (hora de dormir, de despertar y cuántas horas quieres).
5. Dónde vives, a dónde vas seguido y cómo te mueves (opcional).
6. Trae tu Google Calendar (opcional).
7. **"Dime tu semana en una frase"**: hablas o escribes.
8. **"Armando tu semana…"** y ves tu semana ya acomodada, con los anillos.
9. Guarda tu semana: creas cuenta (o sigues sin cuenta) y te pregunta si te avisa cuándo salir.

Todo se puede saltar. "Personalizar más tarde" te lleva directo al paso 7, porque ver tu semana armada es lo que convence.

**2. La IA, gratis para el uso normal.** Lo que te gustó de Muse (de Meta) es real: sus planes se separan **por cuánto usas, no por funciones**; el gratis tiene un límite semanal y los de pago dan más ([Tech Insider](https://tech-insider.org/meta-muse-personal-ai-agent-launch-2026/)). Proponemos lo mismo para AORAA:

- **Gratis:** 30 frases con IA a la semana (máximo 10 en un día), 3 reorganizaciones con IA a la semana y la primera semana armada en la bienvenida sin costo. El medidor **solo aparece cuando ya usaste más de la mitad**: quien usa la app normal nunca lo ve. Lo que la app entiende sola sigue ilimitado.
- **Costo:** una persona promedio de Gratis cuesta unos **3.6 centavos de dólar al mes (0.70 pesos)**; la que usa todo, unos 15 centavos (3 pesos). **Supuesto** de uso, hay que medirlo.
- **Pro, $99 al mes o $899 al año** (como en `07`), y **Estudiante a $59**. Pro no "desbloquea la app": agrega cosas nuevas. Las 6 que proponemos: (1) **tu día se reacomoda solo cuando se rompe**, (2) IA sin medidor, (3) **modo negocio** para encargos, clientes y máquinas, (4) traslados con **tráfico en vivo** y "sal ahora" que se ajusta, (5) **coach semanal con IA** e historial completo, (6) soporte prioritario.
- **Más adelante:** plan **Familia a $179 al mes** para hasta 5 personas, cuando exista planear en conjunto. **No** recomendamos un plan "Plus" intermedio al lanzar.

**3. El diseño.** Lo que hace que una app se sienta "premium" hoy no es meter más cosas: es **un color de fondo con carácter** (no negro puro), **números grandes y bien dibujados**, **movimiento suave que explica lo que pasa**, y **uno o dos momentos que dan gusto** (por ejemplo, ver tu semana llenarse). Te damos 3 direcciones:

| Dirección | En una frase | Te recomendamos |
| --- | --- | --- |
| **Aurora** | Noche profunda, morado que brilla, anillo con degradado morado a turquesa | **Sí, como base** |
| **Cuaderno** | Papel y tinta, cálido, letras con serifa en los números | No por ahora: se aleja de tu identidad oscura |
| **Pulso** | Colorido, cada categoría con su color, rebotes y festejos | Tomar solo dos ideas: el anillo por colores y el festejo de "tu semana cabe" |

---

## 1. Bienvenida y personalización

### 1.1 Qué hacen las mejores apps

**Lo que ya revisamos en [`investigacion-apps.md`](investigacion-apps.md)** (Todoist, TickTick, Things, Structured, Sunsama, Motion, Reclaim, Akiflow, Fantastical, Amie, Morgen…) es sobre captura, agendado y precio. Aquí miramos **solo cómo reciben a la persona nueva**.

| App | Cuántos pasos | Tipo de pregunta | Cuándo pide cuenta | Lo que se lleva AORAA | Fuente |
| --- | --- | --- | --- | --- | --- |
| **Duolingo** | Corto, con elección de idioma y meta | Botones | **Después** de terminar una lección; y aun así es opcional | Dar valor antes de pedir cuenta. Mover el registro unos pasos atrás dio **cerca de 20% más usuarios diarios**, según su exjefe de crecimiento en una entrevista citada por Appcues (cifra de segunda mano) | [Appcues](https://goodux.appcues.com/blog/duolingo-user-onboarding); [Taplytics](https://taplytics.com/blog/duolingo-ab-test-onboarding) |
| **Noom** | Muy largo: un análisis habla de **113 pasos** (no verificado; otras fuentes dan cifras distintas) | Cuestionario con barra de avance, pantallas de "procesando" | Antes del pago | Explicar por qué preguntas cada cosa; barra de avance; variar el tipo de pregunta | [RevenueCat](https://www.revenuecat.com/blog/growth/web-to-app-onboarding-funnel); [RevenueCat (tácticas de Noom)](https://revenuecat.com/blog/growth/why-your-onboarding-experience-might-be-too-short) |
| **Fabulous** | Unas **42 pantallas** (no verificado) con un "contrato" que firmas | Metas con botones, compromiso | El cobro llega después de personalizar y firmar | Un momento de compromiso. Su caso con Firebase dice que con la bienvenida nueva **la gente regresó el doble** (dato del proveedor, sin método publicado) | [ScreensDesign](https://screensdesign.com/showcase/fabulous-daily-habit-tracker); [Firebase](https://firebase.google.cn/downloads/Firebase_Fabulous_Case_Study.pdf?hl=it) |
| **Calm** | Primera pantalla: "respira hondo"; luego metas | Varias metas a la vez | Después de elegir metas; luego oferta de 7 días | Un primer segundo que ya se siente como la app | [Appcues](https://goodux.appcues.com/blog/calm-app-new-user-experience); [Business Insider](https://businessinsider.in/miscellaneous/how-to-use-calm-the-award-winning-meditation-app-thats-now-valued-at-250-million/slidelist/63474333.cms) |
| **Headspace** | Cuestionario corto | "¿Por qué vienes?" | — | Un experimento con un cuestionario corto **duplicó los inicios de curso (31% a 63%)**, pero **no** aumentó los días de meditación. Personalizar ayuda a empezar, no garantiza el hábito | [Irrational Labs](https://irrationallabs.com/case-studies/headspace-doubled-course-starts/) |
| **Rise** (sueño) | Cuestionario de sueño que se hace una vez | Preguntas sobre tu sueño; usa datos del teléfono si los hay | Antes del cuestionario, según una reseña de 2022 | Calcula **cuánto necesitas dormir** y luego lo ajusta con tus datos; se puede corregir a mano con + y − | [Ayuda de Rise](https://help.risescience.com/hc/en-us/articles/40557426345239-How-to-take-the-RISE-sleep-quiz); [Ayuda de Rise](https://help.risescience.com/hc/en-us/articles/40621897428631-How-is-my-sleep-need-estimated); [Sleepopolis](https://sleepopolis.com/sleep-accessories/rise-sleep-and-energy-app-review/) |
| **Finch** | Eliges color y nombre de tu mascota; luego preguntas | Conversación con la mascota | — | Al final te da **un plan inicial con hábitos sugeridos**. Crítica: después de la mascota vienen demasiadas preguntas | [Android Authority](https://androidauthority.com/finch-habit-tracker-app-hands-on-3537434); [Pratt](https://ixd.prattsi.org/2026/02/design-critique-finch-self-care-pet-ios-app/) |
| **Structured** | Abre directo en tu línea del día | Sin cuestionario | — | Pone dos anclas ya hechas, **"despertar" y "dormir"**, y te pide ajustarlas. Las reseñas piden horas distintas por día | [Ayuda de Structured](https://help.structured.app/en/articles/380546); [App Store](https://apps.apple.com/app/structured-daily-planner/id1499198946) |
| **Motion** | 3 preguntas rápidas, luego calendarios, horario laboral y primeras tareas | Botones y formularios | Al inicio (se entra antes) | Si te sales a medias, **regresas donde te quedaste** | [Ayuda de Motion](https://help.usemotion.com/motion-overview/whats-motion/onboarding-to-motion); [Ayuda de Motion](https://www.usemotion.com/help/motions-onboarding-process) |
| **Amie** | Entras con Google o Apple, eliges calendarios, tus eventos aparecen, luego horario y videollamadas | Elegir de una lista | **Primero** (porque la cuenta trae el calendario) | Ver tus eventos reales de inmediato | [Amie](https://amie.so/documentation/getting-started/quick-start) |
| **Superhuman** | Llamada 1 a 1 de 30 minutos con una persona | Conversación | Antes de usar | Funciona, pero no escala. **Sunsama** lo dejó por una bienvenida sin persona y, según su fundador, convirtió mejor y bajó la cancelación | [Superhuman](https://blog.superhuman.com/the-fastest-way-to-inbox-zero-a-single-coaching-session/); [The Baton](https://thebaton.substack.com/p/traps-of-superhuman-onboarding-) |
| **Linear** | Bienvenida, **eliges tema**, nombre del equipo, atajos | Botones | Al inicio | Elegir el tema temprano marca el tono de la app | [Candu](https://www.candu.ai/blog/linear-onboarding-teardown); [Growth Dives](https://growth-dives.kit.com/posts/growth-dives-inside-linear-s-onboarding-3-things-i-didn-t-expect) |
| **Arc** | Tutorial con mucho color; eliges el color del navegador al instalarlo | Elegir color | — | Personalizar el aspecto se siente como "es mío" | [Input](https://www.inverse.com/input/design/the-browser-company-arc-design-interview); [Wikiwand](https://www.wikiwand.com/en/Arc_(web_browser)) |
| **Todoist** | No encontramos una descripción confiable de su bienvenida actual | — | — | Ofrece plantillas por uso (por ejemplo, de estudiante) | [Todoist](https://www.todoist.com/help/todoist/get-started/get-started-with-todoist-OgNNJR) |

**No encontramos** descripciones confiables de la bienvenida de Reclaim, Akiflow, Notion Calendar, TickTick ni Sunsama hoy; no las inventamos.

### 1.2 Lo que dice la evidencia en general

| Tema | Lo que se sabe | Fuente |
| --- | --- | --- |
| Tutoriales de tarjetas | En una prueba de NN/g, quien **se saltó** el tutorial tuvo un poco más de éxito (94% contra 91%) y calificó la app como más fácil. NN/g recomienda evitarlos y solo pedir datos cuando la app los necesita para arrancar | [NN/g](https://www.nngroup.com/articles/mobile-tutorials/); [NN/g](https://www.nngroup.com/articles/mobile-app-onboarding/) |
| Lograr algo primero | Apple: ayuda a que la persona logre algo en cuanto empieza, antes de pedirle más información; la bienvenida debe ser rápida, divertida y opcional | [Apple, inicio](https://developer.apple.com/design/human-interface-guidelines/launching); [Apple, bienvenida](https://developer.apple.com/design/human-interface-guidelines/onboarding) |
| Permisos | Apple: pide permiso solo cuando la función lo necesita; en la bienvenida solo si la app no funciona sin él, explicando el beneficio. En iPhone el aviso de notificaciones **solo sale una vez**: si dicen que no, no se puede volver a mostrar | [Apple, privacidad](https://developer.apple.com/design/human-interface-guidelines/privacy); [Batch](https://doc.batch.com/guides-and-best-practices/orchestration/how-to-improve-the-push-opt-in-rate) |
| Aviso previo al permiso | Muchas apps muestran su propia tarjeta antes del aviso del sistema. **No encontramos un estudio independiente** que mida cuánto sube la aceptación. En iPhone, el promedio de aceptación de notificaciones ronda 44% según un proveedor (dato de proveedor) | [MobiLoud](https://www.mobiloud.com/blog/push-notification-opt-in-rate); [OneSignal](https://onesignal.com/mobile-app-benchmarks-2024) |
| Largo de la bienvenida | En 1,460 bienvenidas de 986 apps de iPhone el promedio es de **25 pantallas** (el mismo artículo da 29 en otra tabla); 23% personaliza; en Productividad, 32.6% personaliza; 22% muestra cobro durante la bienvenida. Mide cómo son, no cuál funciona mejor | [Mobbin](https://mobbin.com/blog/the-long-onboarding-a-study-of-1-460-flows) |
| ¿Más largo convierte más? | Depende y hay que probarlo: Lose It! subió dos dígitos sus pruebas iniciadas agregando preguntas; en otra prueba de RevenueCat, una bienvenida más corta subió quién termina pero no la conversión | [RevenueCat](https://revenuecat.com/blog/growth/why-your-onboarding-experience-might-be-too-short); [RevenueCat](https://www.revenuecat.com/blog/growth/everlove-onboarding-experiment) |
| Pantalla de "armando tu plan" | Mostrar el trabajo que se hace por ti sube el valor percibido ("ilusión del trabajo"), en 5 experimentos publicados | [Buell y Norton, Management Science 2011](https://pubsonline.informs.org/doi/fpi/10.1287/mnsc.1110.1376) |
| Avance regalado | Darle a alguien un avance inicial hacia una meta (una tarjeta con sellos ya puestos) hace que la complete más. No verificamos las cifras exactas | [Nunes y Drèze 2006](https://msbfile03.usc.edu/digitalmeasures/jnunes/intellcont/Endowed%20Progress%20Effect-1.pdf) |
| Los primeros días | En datos de Android de 2015, la app promedio pierde **77% de sus usuarios diarios en 3 días** | [Andrew Chen](https://andrewchen.com/new-data-shows-why-losing-80-of-your-mobile-users-is-normal/) |
| Prueba gratis el primer día | Las pruebas se inician casi todas el día de la descarga; el día 0 concentra **55.4% de las cancelaciones** de pruebas de 3 días | [RevenueCat 2026](https://www.revenuecat.com/blog/growth/subscription-app-trends-benchmarks-2026) |

**Conclusión para AORAA:** a diferencia de un juego, AORAA **sí necesita datos para arrancar** (horario, sueño, lugares): sin ellos el primer plan sale mal. Así que preguntamos, pero poco, con valores ya puestos, y cerramos con el plan armado. Nada de tarjetas que expliquen.

### 1.3 Lo que hay hoy en AORAA

- `/bienvenida` (`src/screens/WelcomeScreen.tsx`): 3 tarjetas explicativas y "Saltar la introducción", luego `/entrar` y después `/configurar-horario`.
- El modelo de datos ya tiene casi todo lo que la bienvenida necesita: perfil con ocupación, meta de sueño, hora de dormir y de despertar (`ProfileRow`); disponibilidad por días y horas; bloques fijos de tipo `fijo`, `dormir` o `turno`; lugares; transportes; recursos (máquinas); tema (`sistema`, `claro`, `oscuro`); categorías `escuela`, `trabajo`, `salud`, `personal`, `deporte`.

Conclusión: **no hacen falta datos nuevos**, solo pantallas nuevas que llenen los que ya existen.

### 1.4 Propuesta: bienvenida de AORAA

**Meta:** de abrir la app a ver tu semana armada en **menos de 90 segundos**, y en unos 15 si lo saltas todo. Tiempos por pantalla: **Supuesto**; hay que medirlos.

```mermaid
flowchart LR
  P0[0 Bienvenida · tema · términos] --> P1[1 Quién eres]
  P0 -- Personalizar más tarde --> P6
  P1 --> P2[2 Tu horario] --> P3[3 Tu sueño] --> P4[4 Lugares y transporte] --> P5[5 Tu calendario] --> P6[6 Tu semana en una frase]
  P1 & P2 & P3 & P4 & P5 -- Saltar el resto --> P6
  P6 --> P7[7 Armando tu semana · revelación] --> P8[8 Guardar · cuenta · avisos] --> Inicio
```

| # | Pantalla | Qué pregunta | Cómo se contesta | ¿Opcional? | Qué se configura solo | Tiempo |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | **Bienvenida** | "Dime qué tienes y yo acomodo tu semana" | Tema: **Sistema · Oscuro · Claro**, con la pantalla cambiando en vivo. Casilla: "Leí y acepto los Términos y el Aviso de privacidad" (enlaces a texto de ejemplo). Botones: **Empezar** y **Personalizar más tarde** | El tema sí (por defecto Sistema). Los términos **no**: hay que aceptarlos antes de que algo salga del teléfono | `theme`; fecha y versión de los términos aceptados | 4 s |
| 1 | **¿Quién eres?** | "¿Cómo te llamo?" y "¿A qué te dedicas?" | Nombre en texto (opcional). Ocupación con **botones**, hasta 2: Estudiante · Trabajo de oficina · Independiente · Negocio con máquinas (impresión 3D, taller, horno) · Turnos · Entreno o doy clases · Casa y familia · Otro (texto) | Sí | Nombre del saludo; **paquete de la ocupación** (tabla 1.5) | 8 s |
| 2 | **Tu horario** | Cambia según la ocupación: "¿Cuándo tienes clases?", "¿Cuál es tu horario?", "¿Cómo son tus turnos?", "¿A qué hora prefieres trabajar?" | **Ya viene lleno** (por ejemplo, L a V de 9 a 18). Botones de días y un rango de horas. En turnos: botones de patrón (diurno, nocturno, 12 × 24, 24 × 48, rota) y "Lo pongo después" | Sí | Disponibilidad; bloques `fijo` o `turno`; ventanas preferidas | 10 s |
| 3 | **Tu sueño** | "¿A qué hora te duermes y te levantas?" y "¿Cuánto quieres dormir?" | Dos horas ya puestas (23:00 y 7:00, o según el turno) y botones de meta: 6 · 7 · 7.5 · **8** · 9 h. Una línea muestra: "Protejo de 23:00 a 7:00 todas las noches" | Sí | Bloque `dormir` protegido, meta de sueño, horas de silencio de avisos | 7 s |
| 4 | **Dónde y cómo te mueves** | "¿Dónde vives?" y los lugares que sugiere tu ocupación ("¿Dónde está tu escuela?", "¿Vas al gimnasio?") y "¿Cómo te mueves?" | Buscador de dirección (o solo un nombre: "Casa"). Gimnasio con botones de días. Transporte con botones, varios a la vez: Coche · Moto · Transporte público · Bici · A pie. **No** pide permiso de ubicación | Sí | Lugares; traslados entre ellos (Google Maps si hay llave; si no, regla de 15 a 20 min); bloque del gimnasio con su traslado; medios de transporte | 15 s |
| 5 | **Tu calendario** | "¿Traemos tus eventos de Google Calendar?" | **Conectar** (el permiso de Google también crea tu cuenta) o **Ahora no** | Sí | Eventos como bloques fijos; cuenta creada | 8 s |
| 6 | **Tu semana en una frase** | "Dime qué tienes esta semana" | Micrófono grande y caja de texto. Debajo, **una frase de ejemplo según tu ocupación** que puedes tocar para probar | Sí ("Probar con el ejemplo") | Tareas | 15 s |
| 7 | **Armando tu semana** | — | 2 a 3 segundos con lo que la app está haciendo **de verdad**, línea por línea: "Protegiendo tu sueño de 23:00 a 7:00", "Apartando tus clases de L a V", "Calculando Casa → Escuela en camión: 35 min", "Acomodando 3 pendientes". Luego la **revelación**: los 7 anillos se llenan uno tras otro, aparece la frase del tablero ("Vas al 64%. El jueves es tu día más cargado") y dos botones: **Se ve bien** y **Ajustar** | — | Plan guardado | 10 s |
| 8 | **Guarda tu semana** | "¿Dónde guardo tu semana?" y "¿Te aviso cuándo salir?" | Cuenta con Google, Apple o correo, o **Seguir sin cuenta (solo en este teléfono)**. Luego una tarjeta propia antes del aviso del sistema: "Te aviso 5 minutos antes de salir. Nada más." **Sí, avísame** o **Ahora no** | Sí | Cuenta; permiso de notificaciones; prueba de Pro de 14 días (ver 2.6) | 8 s |
| | **Total** | | | | | **≈ 85 s** |

**Reglas de la bienvenida:**

- **Saltar:** cada pantalla de la 1 a la 5 tiene "Omitir" arriba a la derecha (salta esa) y "Personalizar más tarde" abajo (salta el resto y va a la 6). Nadie se queda sin ver su semana armada.
- **Valores por defecto si saltas todo:** L a V de 9 a 18, sueño de 23:00 a 7:00 con meta de 8 h, sin lugares (regla de 15 a 20 min entre lugares distintos), tema del sistema.
- **Barra de avance** arriba con 6 segmentos (pantallas 1 a 6). Noom y otras la usan para que la persona sepa cuánto falta ([RevenueCat](https://revenuecat.com/blog/growth/why-your-onboarding-experience-might-be-too-short)).
- **Por qué cada pregunta:** una línea gris debajo: "Para no ponerte nada a la hora de dormir", "Para dejar tiempo de traslado". Es una de las tácticas de Noom que recomienda RevenueCat (misma fuente).
- **Regresa donde te quedaste** si cierras la app a medias, como Motion ([Motion](https://www.usemotion.com/help/motions-onboarding-process)).
- **Después:** en Inicio aparece una tarjeta "Tu perfil: 3 de 5 listos" con lo que saltaste (avance regalado: ya cuentan los pasos que sí hiciste). Se quita sola al completarlo o al cerrarla dos veces.
- **El micrófono** pide permiso hasta que lo tocas en la pantalla 6, con la línea "Tu navegador te va a pedir el micrófono".
- **Ubicación** se pide hasta que enciendes "avisar al llegar", como ya dice `09-diseno.md` §10.
- **El primer plan no gasta cuota de IA** (ver 2.6).

**Frases de ejemplo de la pantalla 6 (por ocupación):**

| Ocupación | Ejemplo |
| --- | --- |
| Estudiante | "El martes entrego el ensayo de Historia, el jueves tengo examen de Cálculo y quiero ir al gym lunes y miércoles" |
| Oficina | "El miércoles presento el reporte a las 10 y el viernes voy al dentista a las 5" |
| Independiente | "Entrego el logo de Ana el jueves y la página de Luis el lunes; necesito 6 horas para cada uno" |
| Negocio con máquinas | "Tengo un encargo de impresión 3D para Juan que entrego el viernes y otro para Ana el lunes" |
| Turnos | "Esta semana tengo turno de noche martes y miércoles y el sábado comida con mi familia" |
| Entreno o doy clases | "Doy clase a Sofía lunes y jueves a las 7 en su casa y a Pedro martes a las 6 en el gimnasio" |
| Casa y familia | "Llevo a los niños a la escuela a las 7:30, el jueves junta de padres a las 6 y el súper el sábado" |

### 1.5 Qué se configura con cada ocupación

Son valores de arranque: todo se corrige en la pantalla 2 o en Ajustes. Usan las categorías y tipos de bloque que **ya existen**.

| Ocupación | Categorías al frente | Bloques y horario de arranque | Lugares que sugiere | Extra |
| --- | --- | --- | --- | --- |
| Estudiante | escuela, personal, deporte | Clases L a V de 8 a 14; estudio preferido en la tarde | Casa, Escuela | Sugerencia de conectar Google Classroom después |
| Trabajo de oficina | trabajo, personal, salud | Trabajo L a V de 9 a 18; comida de 14 a 15 | Casa, Trabajo | Traslado de ida y vuelta en hora pico |
| Independiente | trabajo, personal | Sin horario fijo; bloque de trabajo concentrado en la mañana | Casa (y coworking si quieres) | Las tareas de trabajo piden "cliente" y "fecha de entrega" |
| Negocio con máquinas | trabajo, personal | Horario del taller L a S | Casa o Taller | Crea el recurso "Impresora 3D" (o el que elijas) con **tiempo de máquina** |
| Turnos | trabajo, salud | Bloque `turno` según el patrón; el sueño se mueve con el turno | Casa, Hospital o lugar de trabajo | Meta de sueño en primer plano en el tablero |
| Entreno o doy clases | deporte, trabajo | Bloques por cliente; sin horario fijo | Casa, Gimnasio(s) | Traslados entre clientes al frente |
| Casa y familia | personal, salud | Llevar y recoger de la escuela (7:30 y 14:00) | Casa, Escuela de los niños, Súper | Recordatorios por lugar sugeridos (panadería, súper) |

Si eligen dos ocupaciones (por ejemplo, Estudiante y Turnos), se suman las categorías y se pregunta el horario de las dos en la misma pantalla 2.

### 1.6 Términos, privacidad y cuenta

- **Términos y Aviso de privacidad:** texto de ejemplo por ahora, marcado "Texto de ejemplo, no tiene validez legal". La casilla va en la pantalla 0 porque desde la 6 la frase puede viajar a la IA.
- **Ley en México:** la nueva Ley Federal de Protección de Datos Personales en Posesión de los Particulares se publicó el 20 de marzo de 2025; pide dar el aviso de privacidad **desde que se recaban los datos**, y el aviso debe señalar cuáles son sensibles ([Garrigues](https://www.garrigues.com/es_ES/noticia/mexico-nueva-ley-federal-proteccion-datos-personales-posesion-particulares-introduce); [IDC Online](https://idconline.mx/corporativo/2025/03/31/ajustes-en-el-aviso-de-privacidad-con-la-ley-de-proteccion-de-datos); [texto oficial](https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf)). **No verificamos** si las horas de sueño cuentan como dato de salud (sensible). **Revísalo con un abogado antes de lanzar.**
- **Cuenta después del valor:** se pide en la pantalla 8, como Duolingo. Excepción: si conectas Google Calendar en la 5, esa misma entrada crea la cuenta.
- **Decisión pendiente del dueño:** `07-modelo-de-negocio.md` §9 dice que la IA solo se activa con correo verificado. Para que el primer plan funcione antes de crear cuenta, proponemos permitir **una sola llamada a la IA sin cuenta por dispositivo** (con la sesión anónima de Supabase y el límite por minuto que ya existe). Si no lo apruebas, la pantalla 6 usa solo el intérprete local y, si no entiende algo, lo manda a Pendientes.

### 1.7 Qué medir

1. Cuántos llegan a la revelación (pantalla 7) de cada 100 que abren la app. **Es la métrica principal de la bienvenida.**
2. En qué pantalla se salen.
3. Tiempo total (meta: mediana menor a 90 s).
4. Cuántos usan "Personalizar más tarde" y si luego completan el perfil.
5. Cuántos regresan al día 1 y al día 7, comparando quien personalizó contra quien saltó.
6. Cuántos aceptan notificaciones con la tarjeta previa (para tener nuestro propio dato, que no encontramos publicado).

---

## 2. Cobrar la IA sin castigar al usuario normal

### 2.1 Qué hacen otras apps con la IA

| App | Gratis | De pago | Qué separa los planes | Fuente |
| --- | --- | --- | --- | --- |
| **Muse (Meta)**, lanzado el 8 de septiembre de 2026 | Uso limitado; Meta no publica cuánto. Zuckerberg habló de 100 millones de tokens a la semana gratis (citado por eesel; no verificado en fuente de Meta) | Power 20 USD/mes (500 millones de tokens a la semana); Maximum 100 USD/mes (3 mil millones a la semana) | **Solo cuánto usas**, por semana. Al llegar al límite esperas o subes de plan | [Tech Insider](https://tech-insider.org/meta-muse-personal-ai-agent-launch-2026/); [eesel](https://www.eesel.ai/blog/meta-muse-agent-pricing) |
| **Claude** | Límite por sesión que se renueva cada 5 horas | Pro: al menos 5 veces más por sesión; Max: 5 o 20 veces más que Pro; los de pago además tienen límite semanal | Cuánto usas | [Anthropic](https://support.claude.com/en/articles/8602283-about-free-claude-usage); [Anthropic](https://support.claude.com/en/articles/11647753-usage-and-length-limits); [Anthropic](https://support.anthropic.com/en/articles/11014257-about-claude-s-max-plan-usage) |
| **ChatGPT** | Según su ayuda, chats de texto **ilimitados** con protección contra abuso; subir archivos, imágenes, voz e investigación tienen límite aparte | Más límites y modelos | Funciones costosas y modelos | [OpenAI](https://help.openai.com/en/articles/9275245-chatgpt-free-tier-faq); [Engadget](https://engadget.com/2234173/chatgpt-free-features-2026) |
| **Grammarly** | **100 instrucciones de IA al mes** | Pro: 2,000 al mes; se renuevan cada mes | Cuánto usas, más funciones | [Ayuda de Grammarly](https://support.grammarly.com/hc/en-us/articles/17776038294285); [Grammarly](https://www.grammarly.com/plans) |
| **Notion** | IA solo como "prueba limitada" | Business 20 USD por persona al mes con 1,500 créditos | El plan; ya no se vende la IA suelta desde mayo de 2025 | [Notion](https://www.notion.com/pricing); [Engadget](https://www.engadget.com/ai/notion-ai-can-transcribe-conversations-and-write-reports-but-itll-cost-you-130018464.html) |
| **Todoist** | Algunas funciones de IA gratis; las avanzadas con "uso mensual limitado"; voz: 10 sesiones al mes, y solo cuenta si encontró una tarea | Pro: completo | Cuánto usas | [Todoist](https://www.todoist.com/ai-tools); ver `investigacion-apps.md` §3.1 |
| **TickTick** | No confirmamos IA en el plan gratis | Premium con asistente, voz y resúmenes con una cuota mensual compartida (no verificado en su sitio) | Plan | [Usecarly](https://www.usecarly.com/blog/best-ai-assistants-for-ticktick/) |
| **Reclaim** | Lite gratis: 1 persona, **1 semana** de horizonte de agendado | Starter 12 USD (8 semanas), Business (12 semanas) | **Hasta dónde planea** | [Reclaim](https://reclaim.ai/pricing) |
| **Motion** | Sin plan gratis | Créditos de IA al mes según plan | Créditos | ver `investigacion-apps.md` §3.6 |
| **Superhuman** | Sin plan gratis | Starter ~25 USD, Business ~33 USD (anual); las funciones de IA más fuertes en Business | Funciones | [Superhuman](https://superhuman.com/plans/mail); [Dupple](https://dupple.com/learn/superhuman-pricing) |
| **Duolingo Max** | — | Lanzado a 29.99 USD/mes; según varias fuentes, "Explica mi respuesta" pasó a ser gratis en enero de 2026 y Max se quedó con la videollamada (no verificado en fuente de Duolingo) | Funciones de IA | [TechCrunch](https://techcrunch.com/2023/03/14/duolingo-launches-new-subscription-tier-with-access-to-ai-tutor-powered-by-gpt-4); [StoryLearning](https://storylearning.com/duolingo-max-review) |

**Lo que se repite:** las apps de IA general (Muse, Claude, ChatGPT, Grammarly) **dan IA gratis y cobran por más uso**. Las de productividad (Notion, Superhuman, Motion) la meten en planes caros. Duolingo parece ir hacia regalar la IA que explica y cobrar la que conversa. Para AORAA, donde la IA es barata y la mayoría de frases no la necesitan, **el modelo de Muse encaja**.

### 2.2 Principios para poner límites

| Principio | De dónde sale |
| --- | --- |
| **Cobra por algo que crece con el valor.** Un tope que no tiene que ver con el valor termina topando a todos y se siente como extorsión | [Rework, citando a Growth Unhinged](https://resources.rework.com/libraries/growth-frameworks/freemium-to-paid-conversion) |
| **Pocos usan casi todo.** "70 a 80% del consumo de tokens viene de solo 10% de los usuarios" | [Kyle Poyar, Growth Unhinged, sep 2025](https://kylepoyar.substack.com/p/ai-credit-pricing) |
| **Revisa si el gratis es muy generoso o muy duro:** muchos usuarios activos que no pagan en 6 meses = muy generoso; poco uso del gratis = muy duro; mucho uso y poca conversión = el de pago es muy caro | [a16z](https://a16z.com/how-to-optimize-your-free-tier-freemium/) |
| **Lo que lleva al "ajá" va en gratis**, aunque sea limitado | [a16z](https://a16z.com/how-to-optimize-your-free-tier-freemium/) |
| **Si cambias límites**, avisa con tiempo (a16z sugiere al menos 3 meses) y explica por qué | [a16z](https://a16z.com/how-to-optimize-your-free-tier-freemium/) |
| **Cuenta solo lo útil** (Todoist: la sesión de voz solo cuenta si salió una tarea) | [Todoist](https://www.todoist.com/help/articles/dictate-to-add-tasks-with-ramble-P1Raq7vVF) |
| **Prueba inversa:** empiezas con el plan de pago por unos días y luego bajas a gratis sin perder nada | [Amplitude (Elena Verna)](https://amplitude.com/blog/reverse-trial) |
| **Gratis convierte poco, pero no retiene peor:** a 35 días, mediana de 2.1% de prueba a pago con gratis contra 10.7% con muro de pago; la retención al año de quien paga anual es casi igual (28% contra 27%) | [RevenueCat 2026](https://www.revenuecat.com/blog/growth/subscription-app-trends-benchmarks-2026) |

**No encontramos** un estudio que diga qué porcentaje de usuarios gratis debe topar con el límite. El "90 a 95% nunca lo toca" es la meta que pides; abajo explicamos cómo calibrarla con datos propios.

### 2.3 Cómo elegir límites que el 90 a 95% nunca toque

Sin usuarios reales todavía, estimamos con perfiles (**Supuesto**: 85% de las frases las entiende la app sola, la meta de `07` §11):

| Perfil | Capturas al día | Frases con IA a la semana | % de usuarios Gratis (Supuesto) |
| --- | --- | --- | --- |
| Ligero | 1 a 2 | 1 a 2 | 60% |
| Normal | 3 a 5 | 3 a 5 | 30% |
| Intenso | 10 | unas 10 | 8% |
| Muy intenso o abuso | 20 o más | 20 o más | 2% |

Con **30 a la semana**, ni el intenso llega. Aunque el intérprete local entendiera solo 70% (el doble de IA), el intenso usaría unas 21. **Supuesto:** más de 95% no llega al límite.

**Cómo calibrar en cuanto haya datos:**

1. Durante el primer mes, registra cuántas frases con IA usa cada usuario activo de Gratis por semana (sin tope duro: con el tope propuesto).
2. Calcula el percentil 95 (el número que 95 de cada 100 no rebasan).
3. Pon el límite en **el mayor entre ese percentil 95 y 20**. Revísalo cada mes.
4. Meta de salud: **de 3 a 8%** de usuarios activos de Gratis llegan al límite en una semana. Si son más de 10%, súbelo. Si casi nadie llega y nadie paga, revisa si Pro ofrece lo suficiente (a16z, arriba).

### 2.4 Límites propuestos

Costos por llamada: **US$0.00044** por interpretar con Haiku (medido por ti); reorganizar con Haiku **US$0.0012** (presupuesto de `07` §4.2 con 20% de sobrecosto); escalar a Sonnet **US$0.02 a 0.04** (tomamos 0.04 en el peor caso).

| Qué | Gratis (hoy en `07`) | **Gratis (propuesto)** | **Pro (sin cambios de `07`)** |
| --- | --- | --- | --- |
| Frases con IA | 3 al día | **30 a la semana, máximo 10 en un día** | Uso justo: 60 al día |
| Reorganizar la semana con IA | 2 a la semana | **3 a la semana** | Uso justo: 10 al día |
| Escalar a Sonnet | 2 al mes | **2 al mes** (al pasarlo, se queda en Haiku) | 3 al día, 30 al mes |
| Primer plan de la bienvenida | — | **No cuenta** | — |
| Colchón | — | **Una vez al mes, si se te acaban: "te presto 5 más"** | — |
| Todo lo que la app hace sin IA | Ilimitado | Ilimitado | Ilimitado |
| Medidor visible | Siempre en Inicio | **Solo cuando usaste más de la mitad** | Solo arriba de 80% |
| Se renueva | Medianoche / lunes | **Lunes a las 00:00 de la Ciudad de México** | Igual |

**Por qué semanal y no diario:** la gente planea en ráfagas (el domingo dicta toda la semana). Muse y Claude miden por semana o por sesión, no por día ([Tech Insider](https://tech-insider.org/meta-muse-personal-ai-agent-launch-2026/); [Anthropic](https://support.claude.com/en/articles/11647753-usage-and-length-limits)). El máximo de 10 en un día solo frena el abuso.

**Por qué esconder el medidor:** si la IA se siente escasa, la gente la evita. Esto **cambia** lo que dice `09-diseno.md` §4.1 (medidor siempre en Inicio para Gratis): proponemos mostrarlo solo arriba de 50% y dejar el detalle completo en Ajustes → Plan. **Decisión del dueño.**

**Costo al mes (Gratis):**

| Perfil | Frases con IA al mes | Reorganizaciones al mes | Costo (USD) | Costo (MXN) |
| --- | --- | --- | --- | --- |
| Ligero | 10 | 1 | $0.015 | $0.29 |
| Normal | 25 | 3 | $0.039 | $0.76 |
| Al tope (30 a la semana y 3 a la semana, con sus 2 escalamientos) | 130 | 13 | **$0.153** | **$3.01** |
| **Promedio (60 / 30 / 10)** | | | **$0.036** | **$0.70** |

Fórmulas: ligero y normal = frases × (0.00044 + 2% × 0.03) + reorganizaciones × (0.0012 + 10% × 0.03), con las tasas de escalamiento de `07` §4.2 y 0.03 como costo medio de Sonnet. Al tope = 130 × 0.00044 + 13 × 0.0012 + 2 × 0.04. El colchón de 5 frases suma $0.0022.

**Ojo:** el peor caso (0.153 USD) pasa la meta de `07` §4.3 (menos de 0.10 USD). Dos salidas: aceptar 0.15 USD (3 pesos al mes, solo para unos pocos) o bajar los escalamientos a Sonnet en Gratis a **1 al mes**, con lo que el peor caso queda en **0.113 USD**. Recomendamos aceptar 0.15: el promedio sigue debajo de 0.05 USD.

### 2.5 Lo que paga Pro (sin quitarle nada a Gratis)

Regla: **nada de lo que hoy es gratis pasa a Pro**. Voz, intérprete local, acomodo automático, anillo, sueño, lugares, calendarios conectados y tareas compartidas siguen gratis, como propone `07` §3.1.

**Evaluación de cada idea:**

| Idea | ¿Va a Pro? | Por qué | Costo variable |
| --- | --- | --- | --- |
| Reorganizar con IA sin límite | **Sí** (uso justo) | Es el "más uso" del modelo Muse | Bajo: Haiku |
| **Se reacomoda solo cuando se rompe tu día** | **Sí, la estrella** | Lo que más se paga en Motion es que reacomode solo; Structured cobra su "Replan" (ver `investigacion-apps.md` §3.4 y §3.6). En Gratis sigue el botón manual de reorganizar por reglas, ilimitado | Casi nada: son reglas; la IA solo si el cambio es complejo |
| Planear en conjunto (pareja, familia, equipo chico) | **Plan aparte: Familia** (más adelante) | Compartir una tarea sigue gratis; ver huecos en común y acomodar para varios es otra cosa | Bajo |
| Traslados con tráfico en vivo | **Sí** | Es lo único que cuesta caro por uso: Google cobra 10 USD por mil llamadas con tráfico después de 5,000 gratis al mes (`07` §4.1) | Medio |
| Coach semanal con IA | **Sí** | En Gratis el repaso semanal sigue con números de la app; Pro agrega la explicación y sugerencias | Bajo: 1 llamada a la semana |
| **Modo negocio** para independientes y oficios | **Sí** | Nadie lo hace (ver `investigacion-apps.md` §1): clientes, fechas prometidas, varias máquinas a la vez, "¿me cabe este encargo antes del viernes?", horas por cliente. Es lo que Diego (impresión 3D) pagaría | Bajo |
| Soporte prioritario | **Sí, como extra** | Cuesta poco y se nota | Tiempo tuyo |
| Más integraciones | **No** | Conectar calendarios no gasta IA y mejora el plan (`07` §3.1) | — |
| Historial y estadísticas | **Parcial** | Gratis: repaso de las últimas 4 semanas. Pro: todo el historial y exportar. Es la táctica de Slack (limitar el historial, no el uso) que cita a16z | Casi nada |

**Las 6 funciones de Pro que proponemos anunciar:**

1. **Tu día se arregla solo.** Si llegas tarde, una tarea se alarga o se cancela algo, AORAA reacomoda lo que sigue y te avisa con "Deshacer".
2. **IA sin medidor.** Dicta y reorganiza cuanto quieras (con un uso justo que casi nadie alcanza).
3. **Modo negocio.** Encargos con cliente y fecha prometida, varias máquinas, "¿me cabe?", y cuántas horas le diste a cada cliente.
4. **Sal a tiempo, con tráfico real.** El "sal ahora" se mueve si hay tráfico.
5. **Tu coach del domingo.** Un repaso semanal que te explica cómo te fue y qué cambiar, con todo tu historial.
6. **Te atendemos primero.** Soporte prioritario.

### 2.6 Planes y precios

| Plan | Precio (IVA incluido) | Para quién | Incluye |
| --- | --- | --- | --- |
| **Gratis** | $0 | Todos | Todo lo que no es IA, ilimitado; IA según 2.4 |
| **Pro** | **$99 al mes o $899 al año** | Quien planea mucho o trabaja por su cuenta | Las 6 de 2.5 |
| **Pro Estudiante** | **$59 al mes o $539 al año** | Con credencial o correo escolar | Igual que Pro |
| **Familia** (fase 2) | **$179 al mes o $1,599 al año**, hasta 5 personas | Parejas, familias | Pro para cada quien y planear en conjunto |

**Prueba:** al terminar la bienvenida, **14 días de Pro sin tarjeta** (como en `07`), que al acabar regresan a Gratis sin perder nada (prueba inversa, [Amplitude](https://amplitude.com/blog/reverse-trial)). El día 12 un aviso dice qué vas a dejar de tener. **No** hay pantalla de cobro dentro de la bienvenida.

**Referencias de precio en México:** Spotify Individual $139, Estudiantes $74, Duo $189 y Familiar $239 al mes para 6 cuentas ([Spotify México](https://www.spotify.com/mx/premium/)). El descuento de estudiante de Spotify es de 47%; el nuestro, de 40% (como el de Akiflow, ver `07` §3.3). El plan Familia a $179 queda debajo del Familiar de Spotify.

**Margen del plan Familia (Supuesto: las 5 personas usan como un Pro promedio):** neto con Mercado Pago 179 / 1.16 − 179 × 0.0319 × 1.16 = **$147.7**; costo 5 × $9.87 = $49.35 (`07` §4.5); margen **≈ $98 al mes**.

**Lo que evaluamos y no recomendamos al lanzar:**

- **Plan "Plus" a ~$49** con el triple de IA: con un Gratis tan amplio, casi nadie lo necesitaría, y partiría en dos una base de pago pequeña. **Revísalo a los 3 meses:** si muchos topan el límite pero no pasan a $99, ahí tiene sentido.
- **Recargas sueltas de IA** (por ejemplo, $19 por 100 frases): más complejas de cobrar en las tiendas de apps y fáciles de olvidar. El colchón gratis de 5 frases cubre el caso ocasional.

### 2.7 Qué cambia en el código cuando se implemente (para quien lo haga)

`plan_quotas` de `07` §12.2: `ai_phrases_per_day` pasa a `ai_phrases_per_week = 30` con `ai_phrases_per_day_max = 10`; `ai_replans_per_week = 3`; nuevo `ai_grace_per_month = 5`; nueva bandera `onboarding_plan_free = true` (una vez por cuenta y por dispositivo). Reinicio semanal el lunes a las 00:00 `America/Mexico_City`.

---

## 3. Dirección visual

### 3.1 Qué hace que una app se sienta premium en 2025 y 2026

| Patrón | Qué es | Ejemplo y fuente |
| --- | --- | --- |
| **Profundidad con vidrio** | Superficies translúcidas que reflejan lo que tienen detrás | Apple lo hizo el lenguaje de todos sus sistemas en junio de 2025 ("Liquid Glass") ([Apple](https://www.apple.com/newsroom/2025/06/apple-introduces-a-delightful-and-elegant-new-software-design/)). **Pero:** hubo quejas de que se lee mal, y en iOS 26.1 Apple agregó una opción "Tintado" más opaca ([MacRumors](https://www.macrumors.com/2025/09/17/ios-26-liquid-glass-critiques/); [9to5Mac](https://9to5mac.com/2025/10/21/ios-26-1s-new-liquid-glass-setting-is-a-win-for-apple-and-users-alike/)). Lección: vidrio solo en barras y hojas, nunca debajo de texto largo |
| **Expresivo pero con propósito** | Formas, tamaños y color que guían la vista a lo importante | Google probó Material 3 Expressive en 46 estudios con más de 18,000 personas: encontraban el botón clave **hasta 4 veces más rápido**; también hubo una minoría que prefirió versiones más calmadas ([Google Design](https://design.google/library/expressive-material-design-google-research)). Dato de Google, sin réplica independiente |
| **Color generado, no elegido a ojo** | Un sistema que saca todos los tonos de pocos valores | Linear genera sus temas con 3 valores (base, acento y contraste) en un espacio de color parecido al ojo humano (LCH), y así sale también un tema de alto contraste ([Linear](https://linear.app/now/behind-the-latest-design-refresh)) |
| **Oscuro con carácter, no negro puro** | Gris muy oscuro, teñido con el color de la marca | Material recomendaba `#121212` y teñir con 8% del color principal; los fondos grandes y brillantes cansan ([Material](https://m2.material.io/design/color/dark-theme)) |
| **Números grandes y bien dibujados** | Tipografía con tamaño óptico: más fina en grande, más abierta en chico | Inter 4 incluye "Inter Display" para tamaños grandes, en la misma familia ([rsms](https://rsms.me/inter/)). Notion Calendar crea jerarquía casi solo con tipografía y espacio (fuente secundaria: [Blake Crosley](https://blakecrosley.com/guides/design/notion-calendar)) |
| **Una gráfica propia** | Un dibujo de datos que nadie más tiene | Rise: una curva de energía del día con pico y bajón ([Ayuda de Rise](https://help.risescience.com/hc/en-us/articles/6654243671191-Getting-to-Know-Your-Daily-Energy)). Opal: un "Focus Score" y fondos e íconos que eliges según tu ánimo ([App Store](https://apps.apple.com/app/id1497465230)). **Para AORAA, el anillo** |
| **Movimiento que explica** | Las cosas entran escalonadas y salen por donde entraron | Amie: entradas de 0.3 s con 0.05 s entre elementos (fuente secundaria: [Blake Crosley](https://blakecrosley.com/guides/design/amie)). Raycast resume sus principios en "rápido, simple y agradable" ([Raycast](https://www.raycast.com/blog/a-fresh-look-and-feel)) |
| **Un detalle que da gusto** | Un control que sorprende una vez y luego se vuelve costumbre | Things 3: el botón "+" que arrastras para insertar donde quieras; ganó el Apple Design Award 2017 ([9to5Mac](https://9to5mac.com/2017/05/19/friday-5-things-3-video-top-features/); [MacRumors](https://www.macrumors.com/2017/06/07/2017-apple-design-award-winners-announced/)). Structured fue finalista de "Delight and Fun" en 2026 ([Apple](https://www.apple.com/newsroom/2026/06/apple-reveals-winners-of-the-2026-apple-design-awards/)) |
| **Vibración con medida** | Corta, ligada a un evento, siempre igual para lo mismo, y poca | [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/playing-haptics). **En la web de iPhone no hay vibración** (Safari no la implementa); solo en Android o en la app nativa ([Can I use](https://caniuse.com/vibration); [W3C](https://w3c.github.io/vibration/reports/implementation.html)) |
| **Menos movimiento si lo piden** | Respetar "reducir movimiento"; reducir no es quitar todo | [W3C, criterio 2.3.3](https://w3.org/WAI/WCAG21/Understanding/animation-from-interactions); [NHS](https://nhsuk.github.io/accessibility-checklist/pages/2.3.3-animation-respects-reduce-motion-settings) |

**Por qué hoy AORAA se siente "normal":** el fondo es negro neutro (`#0B0B0B`), hay un solo acento, Inter en dos pesos sin tamaño óptico, poco movimiento y el anillo es plano. Es correcto y accesible (`09` §14), pero no tiene **atmósfera** ni **un momento de gusto**.

### 3.2 Tres direcciones

Las tres conservan **el anillo como firma**, los mismos nombres de tokens de `09` §14 (se agregan pocos) y contraste AA. Los contrastes de abajo los calculamos con la fórmula de WCAG 2.x.

---

#### A · Aurora (recomendada)

**Ánimo:** la noche antes de una buena semana. Calmado, profundo, con un brillo que se nota cuando algo pasa. Fondo oscuro teñido de morado; el anillo es un degradado de morado a turquesa que "enciende" la semana.

**Paleta**

| Token | Oscuro | Claro | Uso |
| --- | --- | --- | --- |
| `ink` | `#0C0B14` | `#F6F5FB` | Fondo |
| `surface` | `#15141F` | `#FFFFFF` | Tarjetas |
| `elevated` | `#1E1C2C` | `#EEEDF6` | Campos, chips |
| `line` | `#2A283C` | `#DEDCEA` | Separadores, pista del anillo |
| `lineStrong` | `#6E6B88` | `#85829E` | Bordes de controles |
| `text` | `#F4F3FA` | `#16152B` | Texto |
| `muted` | `#9C99B5` | `#5D5A78` | Texto secundario |
| `accent` | `#8B82F0` (se queda) | `#5B50D6` (se queda) | Botón principal, anillo |
| `accent2` **(nuevo)** | `#5FD4C4` | `#0E7C70` | Final del degradado del anillo, "hecho" |
| `accentDim` | `#26233A` | `#E8E5FC` | Selección |
| `warn` | `#F0A93B` | `#9A5800` | Sobrecarga |
| `danger` | `#E07A7A` | `#B0383B` | Borrar |
| `glow` **(nuevo)** | `#8B82F0` al 35%, desenfoque 24 px | `#5B50D6` al 18% | Halo del anillo y del micrófono |

Contraste medido (oscuro / claro): `text` sobre `ink` 17.74 / 16.47; `muted` sobre `ink` 7.11 / 6.06; `accent` sobre `ink` 6.10 / 5.44; `accent2` sobre `surface` 10.16 / 5.08; `lineStrong` sobre `surface` 3.58 / 3.69; `accent` contra la pista `line` 4.46 / 4.36. Todos pasan.

**Tipografía:** **Inter** para todo el texto e **Inter Display** (la misma familia, tamaño óptico grande) para el saludo, el porcentaje del anillo y los títulos ([rsms](https://rsms.me/inter/)). Pesos 400, 500 y 600; números tabulares en anillos y horas. **Costo: casi cero**, no se agrega otra familia.

**Componentes firma:**
- **Anillo aurora:** trazo con degradado de `accent` a `accent2` siguiendo la vuelta; punta redondeada; halo `glow` solo mientras se llena o cuando dictas. Arriba de 100%, el excedente da una segunda vuelta en `warn` con "!".
- **Micrófono con respiración:** halo que crece y baja en un ciclo lento mientras escucha.
- **Barra inferior y hojas en vidrio tintado** (opaco al 85%, nunca debajo de texto largo), siguiendo la lección de iOS 26.1.
- **Semana como cielo:** los 7 anillos chicos del tablero sobre un degradado muy suave de `ink` a `surface`; el día de hoy con un punto de luz.
- **Estados vacíos:** ilustración mínima de líneas (un anillo vacío con estrellas), un solo color.

**Movimiento:** salida suave (curva tipo `0.16, 1, 0.3, 1`, que ya usa `WelcomeScreen`), 200 a 320 ms en la interfaz; **600 ms** para llenar un anillo en la revelación, con 60 ms entre día y día. Con "reducir movimiento": el anillo aparece lleno con un cambio de opacidad, el halo queda fijo.

**Vibración (solo Android o app nativa):** un toque corto al confirmar la semana y al completar una tarea. Nada más.

**Momento de gusto:** la revelación de la bienvenida (los 7 anillos encendiéndose uno tras otro) y, cada domingo, si tu semana cabe, el anillo de la semana hace un destello único.

**Inspiración:** Rise (noche, gráfica propia), Linear (temas generados, oscuro teñido), Raycast (rápido y agradable), Opal (atmósfera) y Liquid Glass (con medida). **Sin copiar** su apariencia.

**Riesgo:** que el degradado se use en todos lados y pierda fuerza. Regla: degradado **solo** en anillos y en el micrófono.

---

#### B · Cuaderno

**Ánimo:** tu agenda de papel favorita. Cálido, tranquilo, humano. Primero claro; el oscuro es "tinta de noche".

**Paleta**

| Token | Claro | Oscuro |
| --- | --- | --- |
| `ink` | `#F5F1E8` | `#14120E` |
| `surface` | `#FFFDF8` | `#1C1A15` |
| `elevated` | `#ECE6D8` | `#25221C` |
| `line` | `#DED6C4` | `#332F27` |
| `lineStrong` | `#8A8270` | `#7A7363` |
| `text` | `#1E1B16` | `#F2EDE2` |
| `muted` | `#665F51` | `#A69F8F` |
| `accent` (tinta violeta) | `#4F45C2` | `#A39CF5` |
| `accent2` (salvia, "hecho") | `#3D7356` | `#7DBF98` |
| `warn` | `#995200` | `#E8A54A` |
| `danger` | `#A8382F` | `#E08A80` |

Contraste medido (claro / oscuro): `text` sobre `ink` 15.23 / 16.02; `muted` sobre `ink` 5.61 / 7.11; `accent` sobre `ink` 6.29 / 7.69; `lineStrong` sobre `surface` 3.75 / 3.69. Todos pasan.

**Tipografía:** **Fraunces** (con serifa, de tamaño óptico y "suavidad" ajustables) para títulos y números del anillo, e **Inter** para la interfaz ([Google Fonts](https://fonts.google.com/specimen/Fraunces/about)).

**Componentes firma:** anillo de **trazo fino como de pluma**, con marcas de hora; el excedente se dibuja como una segunda vuelta en `warn`. La semana parece una hoja de agenda con renglones. Tarjetas sin sombra, separadas por líneas.

**Movimiento:** mínimo, 150 a 200 ms, sin rebote. En la revelación, el anillo **se dibuja** como si alguien lo trazara.

**Inspiración:** Things 3 (espacio en blanco y detalle), Notion Calendar (jerarquía por tipografía), Sunsama (calma), Amie (minimalismo cálido).

**Riesgo:** se aleja de la identidad actual (oscuro y morado) que `00-decisiones.md` pide conservar; agrega una familia de letra; en oscuro pierde parte de su encanto.

---

#### C · Pulso

**Ánimo:** tu semana como algo vivo y alegre. Colores por categoría, formas redondas grandes, rebotes y festejos.

**Paleta** (neutros y categorías; `accent` y `warn` como en A)

| Token | Oscuro | Claro |
| --- | --- | --- |
| `ink` | `#0F0F12` | `#F7F7F9` |
| `surface` | `#18181D` | `#FFFFFF` |
| `elevated` | `#222228` | `#EFEFF3` |
| `line` | `#2E2E36` | `#E0E0E7` |
| `lineStrong` | `#6F6F7C` | `#83838F` |
| `text` | `#F7F7FA` | `#15151B` |
| `muted` | `#A0A0AE` | `#5C5C69` |
| `cat-escuela` | `#6E9BFF` | `#2F5FD0` |
| `cat-trabajo` | `#8B82F0` | `#5B50D6` |
| `cat-salud` | `#4FD1A5` | `#0F7F5E` |
| `cat-personal` | `#FF8FB8` | `#B8336A` |
| `cat-deporte` | `#FF9A62` | `#A84A12` |
| `warn` | `#FFB547` | `#9A5800` |

Contraste medido (oscuro / claro, sobre `surface`): escuela 6.57 / 5.72; trabajo 5.52 / 5.89; salud 9.26 / 4.98; personal 8.32 / 5.65; deporte 8.47 / 5.75; `lineStrong` 3.57 / 3.74. Todos pasan. Ojo: `warn` y `cat-deporte` son cálidos; la sobrecarga **siempre** lleva "!" y texto, no solo color.

**Tipografía:** **Bricolage Grotesque** (de tamaño óptico y ancho ajustables) para títulos y números, e **Inter** para el texto ([Google Fonts](https://fonts.google.com/variablefonts)).

**Componentes firma:** **anillo por segmentos de color**: cada categoría ocupa su parte de la vuelta, con pequeños espacios, así ves de un vistazo de qué está hecho tu día. Bloques de la semana con el color de su categoría. Íconos grandes por tarea.

**Movimiento:** resortes (rebote corto), 40 a 60 ms entre elementos; festejo breve cuando completas el día o tu semana cabe. Con "reducir movimiento", sin rebotes ni festejo.

**Inspiración:** Structured (color y línea del día), Amie (alegría), Material 3 Expressive (formas grandes que guían), Duolingo y Finch (festejos).

**Riesgo:** con muchas categorías se vuelve ruidoso; los colores de categoría compiten con `warn`; más trabajo para mantener contraste en dos temas.

---

### 3.3 Recomendación

**Aurora como base**, con dos ideas de Pulso:

1. **El anillo por segmentos de categoría** como vista opcional del anillo del día (al tocarlo, pasa de degradado a segmentos). Así el anillo dice "cuánto" y también "de qué".
2. **Un festejo breve y único** el domingo si tu semana cupo.

**Por qué Aurora:**
- **Conserva la identidad** que pide `00-decisiones.md` (oscuro, morado, anillo) y le da lo que le falta: atmósfera, números con carácter y un momento de gusto.
- **Es la más barata de hacer:** los mismos tokens de `09` §14 con valores nuevos, dos tokens más (`accent2`, `glow`) y la misma familia de letra.
- **Encaja con el producto:** sueño, noche y "tu semana se enciende" cuentan la historia de AORAA mejor que el papel o el confeti.
- **Cuida la lectura:** vidrio solo donde no hay texto largo, como enseñó el caso de iOS 26.

**Orden para probarla:** primero la revelación de la bienvenida y el anillo aurora (es lo que se ve en los primeros 90 segundos), luego el fondo teñido y Inter Display, luego la barra en vidrio. Antes de cambiar todo, haz una pantalla de prueba con las tres direcciones lado a lado en `DesignSystemScreen.tsx` (que ya existe sin ruta, `09` §17.4) y enséñasela a 5 personas de tus personas objetivo.

---

## 4. Notas de verificación

- Muse: los precios y límites vienen de medios que citan la página de ayuda de Meta; no leímos la página de Meta directamente. La cifra de 100 millones de tokens gratis a la semana no está confirmada por Meta.
- Noom (113 pasos) y Fabulous (42 pantallas) vienen de análisis de terceros y no coinciden entre fuentes.
- El 20% más de usuarios diarios de Duolingo llega de segunda mano, por un blog de proveedor.
- El caso de Fabulous (doble de regreso) es material de Firebase, sin método publicado.
- Las cifras de aceptación de notificaciones son de proveedores de notificaciones.
- Los datos de diseño de Amie y Notion Calendar vienen de un sitio de análisis de diseño de terceros, no de las empresas.
- TickTick y Duolingo Max: lo que cambió en 2026 no lo confirmamos en sus sitios.
- Todos los perfiles de uso y tiempos por pantalla de este documento son **Supuestos** hasta tener datos propios.
- La parte legal (términos, aviso de privacidad, si el sueño es dato sensible) necesita revisión de un abogado.
