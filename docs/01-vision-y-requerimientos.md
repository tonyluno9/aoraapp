# 01 · Visión y requerimientos

## Resumen para el dueño del producto

AORAA existe para que nadie tenga que acomodar su horario a mano. Dices o escribes lo que tienes que hacer ("el viernes entrego el reporte, el martes tengo dentista a las 4") y la app lo acomoda en tu semana, deja tiempo para trasladarte, protege tus horas de sueño y te avisa si un día ya no te cabe. La IA solo entra cuando la frase es difícil; todo lo demás lo resuelven reglas que no cuestan nada. Este documento dice **para quién** es la app, **qué** tiene que hacer (requerimientos numerados RF) y **qué tan bien** (requerimientos RNF: costo, rapidez, privacidad, accesibilidad, seguridad). También dice qué queda fuera.

---

## 1. El problema

Escribir y reacomodar un horario a mano es tedioso: cambiar horas, mover bloques, recalcular el día, acordarse de cuánto se tarda uno en llegar de un lugar a otro. Las apps de tareas guardan listas pero no deciden cuándo hacer cada cosa; las de calendario exigen poner hora a todo. El resultado: días sobrecargados que se descubren tarde, traslados que no caben y sueño sacrificado.

## 2. La visión

> **Tú dilo, AORAA lo acomoda.**

- La acción principal es **capturar**: un botón grande para hablar y un campo para escribir, al centro de la pantalla principal, junto al tablero de la semana.
- La app **decide cuándo**: busca huecos reales respetando horario, bloques fijos, sueño, traslados, transporte disponible, máquinas que trabajan solas y preferencias.
- La app **avisa a tiempo**: "este jueves ya no te cabe", "sal ahora para llegar al gimnasio", "estás cerca de la panadería".
- **La IA solo cuando hace falta** y lo más barata posible (ver [04-ia.md](04-ia.md)).
- **Funciona sin llaves:** sin servidor configurado, la app sigue funcionando como hoy (modo local).

## 3. Personas

| Persona | Quién es | Qué necesita de AORAA | Qué lo hace distinto |
|---|---|---|---|
| **Sofía, estudiante** (20 años, UNAM) | Clases fijas, tareas con fecha de entrega, gimnasio 3 veces por semana, vive con sus papás y se mueve en transporte público. | Capturar entregas en una frase, ver si la semana le cabe, que Classroom le traiga las tareas solas, recordatorios "sal ahora". | Tareas de escuela por la mañana; duerme poco en exámenes. |
| **Marcos, negocio de impresión 3D** (31 años) | Imprime encargos en casa. La impresora trabaja sola horas; él solo arranca, cambia filamento y entrega. | Que la app separe **tiempo de máquina** de **tiempo suyo**, encadene impresiones ("estar en casa a las 17:00 para lanzar la siguiente") y planee las entregas antes de la fecha. | Una tarea ocupa un recurso (la impresora) más tiempo que a la persona. |
| **Lupita, trabajo por turnos** (27 años, enfermera) | Turnos rotativos (mañana, tarde, noche) que cambia cada semana; duerme de día cuando hace noche. | Ventana de sueño que se mueve con el turno, tareas personales en los huecos, avisos si no duerme lo suficiente. | El "día" no es de 7 a 22; el sueño protegido cambia de lugar. |
| **Diego, va al gimnasio** (24 años, oficina) | Trabaja de 9 a 18, entrena en un gimnasio específico, tiene coche (a veces en el taller). | Entrenamientos acomodados con traslado real casa → gimnasio → oficina; que si el coche está en el mecánico la app use transporte público. | Traslados y transporte cambiante. |
| **Ana, usa Claude para trabajar** (29 años, freelance) | Programa con ayuda de Claude; su límite de uso se acaba a cierta hora. | Decir "mi límite de Claude se acaba a las 3" y que la app ponga el trabajo que lo necesita antes. | Una herramienta externa con ventana de disponibilidad. |
| **Administrador de AORAA** | El equipo que opera la app. | Ver costo de IA por usuario y acción, detectar abuso, ajustar cuotas sin desplegar. | No es usuario final. |

## 4. Alcance

**Dentro del alcance (este ciclo, fases A a D de [12-hoja-de-ruta.md](12-hoja-de-ruta.md)):** cuentas reales con sincronización entre dispositivos, enrutador de IA con cuotas y antiabuso, PWA con notificaciones, perfil y sueño, lugares y traslados, transporte, tareas desatendidas con recursos, recurrencia real, subtareas, tareas compartidas, conexiones (Google Calendar, Classroom, Outlook / Microsoft 365, Notion, Todoist, Apple Calendar; Google Tasks y Microsoft To Do si sale fácil), ubicación en primer plano, tema claro, estadísticas y repaso semanal, app nativa con Capacitor preparada.

**Se conserva todo lo que ya existe** (principio 6 de `00`): captura por texto y voz, intérprete determinista, agendado automático con explicación, anillo de carga, sugerencias de sobrecarga, aviso anticipado, vista semanal con arrastre y teclado, paleta de comandos y atajos, accesibilidad actual, datos de ejemplo, migración de datos guardados.

## 5. Requerimientos funcionales

Prioridad: **M** = obligatorio en este ciclo, **D** = deseable, **F** = futuro (preparado, no construido).

### 5.1 Captura e interpretación

| ID | Requerimiento | Prioridad |
|---|---|---|
| RF-01 | La pantalla principal muestra un **botón grande de audio** y un **campo de texto** al centro, y debajo el tablero de la semana. | M |
| RF-02 | Captura por voz con la Web Speech API (`es-MX`). Si no hay soporte o permiso, se ofrece escribir o la frase de demostración (como hoy, `src/lib/speech.ts`). En la app nativa, reconocimiento del sistema (F). | M |
| RF-03 | El texto pasa primero por el **intérprete determinista** (`src/lib/parser.ts`), que devuelve tareas y un **nivel de confianza 0 a 1 con razones**. | M |
| RF-04 | Si la confianza es ≥ 0.8 y no hay restricciones desconocidas, **no se llama a la IA**. | M |
| RF-05 | Reglas deterministas detectan frases de perfil y restricciones comunes ("mi coche está en el mecánico", "no puedo después de las 8", "duermo 8 horas", "tengo 22 años") sin IA. | M |
| RF-06 | Si el intérprete no basta, se llama a la acción `interpret` (Haiku) y, solo si Haiku lo pide y la cuota lo permite, a Sonnet. | M |
| RF-07 | Antes de guardar, la persona ve una **vista previa** editable de las tareas interpretadas (título, día, hora, duración, lugar, categoría, prioridad) con la explicación de dónde se acomodaron. | M |
| RF-08 | Tareas sin duración conocida reciben una **estimación** (tabla determinista; si no hay coincidencia y la tarea es de un oficio no conocido, acción `estimate`). La estimación se marca como tal y se puede corregir. | M |
| RF-09 | Tareas grandes (> 3 h o con fecha lejana) se pueden **partir en pasos** (subtareas con `parent_id`) repartidos en varios días. | M |
| RF-10 | El texto de entrada tiene un **tope de 600 caracteres**. | M |

### 5.2 Agendado y carga

| ID | Requerimiento | Prioridad |
|---|---|---|
| RF-11 | Un **solo motor de agendado** (`scheduler.ts`) coloca tareas en el primer hueco válido antes de su fecha límite, en bloques de 15 min, con holgura entre tareas (hoy 10 min). Toda lógica de agendar pasa por él (deuda técnica de `00`). | M |
| RF-12 | El motor respeta: disponibilidad, bloques fijos, eventos de calendarios conectados (bloqueados), **ventana de sueño protegida**, restricciones temporales ("no después de las 20:00 hoy"), ventanas preferidas por categoría y bloques de concentración. | M |
| RF-13 | El motor inserta **bloques de traslado** entre tareas consecutivas en lugares distintos, con el mejor medio de transporte disponible (ver [06](06-ubicacion-y-traslados.md)). Si no cabe, avisa y deja ajustar. | M |
| RF-14 | **Tareas desatendidas:** con `attendance = desatendida`, el motor ocupa a la persona solo en `setupMin` al inicio y `teardownMin` al final, ocupa el **recurso** toda la duración y planea que la persona esté en el lugar del recurso en esos momentos. Un recurso corre un trabajo a la vez. | M |
| RF-15 | El **estado de la tarea se deriva** (no se guarda): `completada`, `vencida`, `programada`, `pendiente` (ver máquina de estados en [03](03-arquitectura.md)). | M |
| RF-16 | El anillo de carga diario y los estados holgado / equilibrado / apretado / sobrecargado se conservan (`capacity.ts`), y ahora cuentan traslados y tiempo de presencia de tareas desatendidas. | M |
| RF-17 | Sugerencias de sobrecarga (mover, recortar, eliminar) se conservan y además consideran traslados y sueño. | M |
| RF-18 | Indicador **"sobresaturado"** semanal: se enciende si 2 o más días de los próximos 7 están sobrecargados, si la carga semanal supera 90 %, o si el déficit de sueño promedio de 7 noches supera 60 min. | M |
| RF-19 | **Reorganizar la semana** con una preferencia ("todo lo de la escuela en la mañana"): primero transformaciones deterministas; si no se reconoce, Haiku; si Haiku lo pide, Sonnet. Siempre con vista previa y deshacer. | M |
| RF-20 | **Preguntas** ("¿me cabe el cine el jueves?"): el motor responde; la IA solo redacta o interpreta la pregunta, nunca inventa disponibilidad. | M |
| RF-21 | **Resumen del día:** los números los calcula la app; la IA (opcional) solo los explica en lenguaje natural. Sin IA, plantilla determinista. | M |
| RF-22 | **Recurrencia real:** diaria, semanal en días elegidos, mensual (día del mes), con intervalo y fecha de fin; genera instancias concretas en un horizonte de 21 días. Editar "solo esta" o "esta y las siguientes". | M |
| RF-23 | Arrastre en la vista semanal (y con teclado `Alt` + flechas) se conserva; los bloques fijos y eventos externos no se mueven. | M |

### 5.3 Perfil, sueño y bienestar

| ID | Requerimiento | Prioridad |
|---|---|---|
| RF-24 | Perfil: nombre, edad, zona horaria (por defecto `America/Mexico_City`), ocupación opcional. | M |
| RF-25 | Meta de sueño (minutos, por defecto 480) y ventana de sueño (hora de dormir y despertar); el motor nunca agenda dentro de ella. Ventanas por día de la semana para trabajo por turnos. | M |
| RF-26 | Registro de sueño (manual, por frase "dormí 6 horas" o por pregunta matutina) y vista de "duermes bien / mal" con promedio de 7 días contra la meta. | M |
| RF-27 | Preferencias: ventanas favoritas por categoría, duración de bloques de concentración, descansos (cada cuánto y cuánto), holgura entre tareas, traslado por defecto. | M |
| RF-28 | Las frases de perfil ("tengo 22 años", "duermo 8 horas", "trabajo de noche esta semana") actualizan el perfil tras confirmación. | M |

### 5.4 Lugares, traslados y transporte

| ID | Requerimiento | Prioridad |
|---|---|---|
| RF-29 | La persona guarda **lugares** (casa, escuela, trabajo, gimnasio, tienda, otro) con dirección, coordenadas y radio. | M |
| RF-30 | **Onboarding de lugares** conversacional: "¿Dónde vives?", "¿En qué gimnasio entrenas?", "¿Dónde estudias?"; búsqueda con autocompletado (proxy de Google Places) o marcando en el mapa. | M |
| RF-31 | Se calcula la **matriz de traslados** entre todos los lugares por medio de transporte (Google Routes `computeRouteMatrix` con caché en `travel_times`); sin llave de Maps, reglas: 15 min por defecto entre lugares distintos (configurable 15–20) o estimación por distancia en línea recta. | M |
| RF-32 | **Medios de transporte** por persona: coche, moto, transporte público, bici, a pie; cada uno disponible o no, con fecha "hasta" opcional. "El coche está en el mecánico hasta el viernes" lo desactiva hasta esa fecha. | M |
| RF-33 | **"Sal ahora":** notificación a la hora de salida (inicio − traslado − 5 min de colchón) y un aviso previo 5 min antes. | M |

### 5.5 Ubicación en tiempo real

| ID | Requerimiento | Prioridad |
|---|---|---|
| RF-34 | **Completar al llegar:** al detectar llegada al lugar de una tarea, preguntar "¿Ya lo hiciste?"; ajuste `autoCompleteOnArrival` = `preguntar` (por defecto) o `automatico`. | M |
| RF-35 | **Recordatorios por lugar:** al pasar cerca (`cerca`), al estar en (`al_llegar`), al salir (`al_salir`) o en ruta hacia un lugar (`en_ruta`). | M |
| RF-36 | En la web funciona solo con la app abierta (Geolocation en primer plano, opt-in). En segundo plano, con la app nativa Capacitor (F, preparado). | M / F |
| RF-37 | Se guardan **lugares**, nunca el recorrido. Las posiciones se procesan en el dispositivo y se descartan. | M |

### 5.6 Cuentas, sincronización y planes

| ID | Requerimiento | Prioridad |
|---|---|---|
| RF-38 | Cuentas con Supabase Auth: Google, Apple, correo (enlace mágico o contraseña) y **anónima** para probar. Una cuenta anónima se convierte en permanente sin perder datos. | M |
| RF-39 | Al iniciar sesión por primera vez, los datos locales (no los de ejemplo) se pueden **subir a la nube**. | M |
| RF-40 | Sincronización entre dispositivos en tiempo real (Supabase Realtime) con cola sin conexión. | M |
| RF-41 | Planes **Gratis** y **Pro** con cuotas de IA por acción guardadas en el servidor (`plan_quotas`); lo que no usa IA es ilimitado en ambos. Números finales en [07-modelo-de-negocio.md](07-modelo-de-negocio.md). | M |
| RF-42 | Cambio a Pro con pago (proveedor definido en `07`) y webhook que actualiza el plan. | M |
| RF-43 | Exportar todos mis datos (JSON) y **borrar mi cuenta** con todo lo asociado. | M |

### 5.7 Conexiones

| ID | Requerimiento | Prioridad |
|---|---|---|
| RF-44 | **Google Calendar** en dos sentidos: eventos → bloques bloqueados; tareas de AORAA → calendario "AORAA". | M |
| RF-45 | **Google Classroom:** fechas de entrega de trabajos → tareas con fecha límite. | M |
| RF-46 | **Outlook / Microsoft 365** (Microsoft Graph) en dos sentidos, igual que Google. | M |
| RF-47 | **Notion:** integración pública, elegir una base de datos, dos sentidos. | M |
| RF-48 | **Todoist:** importar y dos sentidos. | M |
| RF-49 | **Apple Calendar:** feed ICS publicado por AORAA para suscribirse, y CalDAV con contraseña de app para dos sentidos; EventKit en la app nativa (F). | M / F |
| RF-50 | Google Tasks y Microsoft To Do (opcionales). | D |
| RF-51 | **No** WhatsApp ni Telegram. | — |
| RF-52 | Conflictos de sincronización se resuelven con reglas fijas y, si no se puede, se le pregunta a la persona (ver [05](05-integraciones.md)). | M |

### 5.8 Notificaciones, compartir, estadísticas, interfaz

| ID | Requerimiento | Prioridad |
|---|---|---|
| RF-53 | **PWA instalable** (manifest + service worker) con caché de la app para abrir sin conexión. | M |
| RF-54 | **Web Push** con llaves VAPID; envíos programados por `pg_cron` → función `notify`. Tipos: recordatorio, sal ahora, llegada, cercanía, día sobrecargado mañana, resumen, repaso semanal. | M |
| RF-55 | **Tareas compartidas** (`task_shares`): compartir con otra cuenta por correo, rol ver o editar; aparece en el horario del otro como su propia tarea. | M |
| RF-56 | **Estadísticas y repaso semanal:** horas por categoría, cumplimiento, sueño, traslados; repaso redactado por IA vía Message Batches (no urgente, 50 % más barato), o plantilla sin IA. | D |
| RF-57 | **Tema claro** además del oscuro, siguiendo el sistema o elegido en ajustes (ver [09-diseno.md](09-diseno.md)). | M |
| RF-58 | **Panel de administrador** (consulta SQL o vista en Supabase al principio): costo por usuario y acción, usuarios bloqueados, ajuste de cuotas. | D |

## 6. Requerimientos no funcionales

| ID | Tema | Requerimiento | Cómo se mide |
|---|---|---|---|
| RNF-01 | **Costo por usuario** | Costo de IA ≤ **US$0.05 / mes** en promedio para Gratis y ≤ **US$0.10** en el peor caso con las cuotas llenas (meta de [07](07-modelo-de-negocio.md)); Pro promedio ≤ US$0.40; tope duro por usuario configurable (`plan_quotas`, bolsa `all`, periodo `mes`). Aritmética en [04](04-ia.md) §9. | `ai_usage.cost_usd` sumado por usuario y mes. |
| RNF-02 | **Porcentaje sin IA** | ≥ 70 % de las capturas se resuelven sin llamar a la IA. | `ai_usage` + contador de capturas locales (evento `capture_resolved_locally`). |
| RNF-03 | **Latencia** | Captura sin IA: tareas en pantalla en < 300 ms en un teléfono medio. Con Haiku: p50 < 2.5 s, p95 < 5 s. Sonnet: p95 < 12 s (con aviso "pensando más a fondo"). Agendado de 50 tareas en 21 días: < 150 ms. | `ai_usage.latency_ms`; prueba de rendimiento del motor. |
| RNF-04 | **Disponibilidad sin IA** | Si la IA falla o no hay cuota, la captura sigue con el intérprete determinista y la persona edita la vista previa. Nunca se pierde lo dicho. | Prueba con `ANTHROPIC_API_KEY` vacía. |
| RNF-05 | **Modo local** | Sin `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`, la app funciona completa como hoy (localStorage). | CI construye y prueba sin variables. |
| RNF-06 | **Sin conexión** | En modo nube, se puede capturar, completar y mover sin internet; los cambios se encolan y se sincronizan al volver. La PWA abre sin conexión. | Prueba manual en modo avión. |
| RNF-07 | **Privacidad** | Ubicación procesada en el dispositivo; solo se guardan lugares. Tokens de terceros cifrados y nunca legibles por el cliente. Datos mínimos a la IA (agenda compacta, sin correos ni nombres de otras personas salvo los que la persona dictó). Cumplimiento de la LFPDPPP ([08](08-seguridad-y-privacidad.md)). | Revisión de RLS y de los prompts. |
| RNF-08 | **Seguridad** | RLS en todas las tablas; secretos (`ANTHROPIC_API_KEY`, `GOOGLE_MAPS_API_KEY`, secretos OAuth) solo en Edge Functions; cuotas y límite por minuto en el servidor; entrada ≤ 600 caracteres; prompts a prueba de inyección. | Pruebas de RLS (pgTAP) y de antiabuso. |
| RNF-09 | **Accesibilidad** | WCAG 2.2 AA: se conservan las mejoras de la fase 9 (foco, lectores de pantalla, teclado, movimiento reducido); el botón de audio tiene etiqueta, estado anunciado ("Escuchando") y alternativa de texto; contraste AA en ambos temas. | Revisión con lector de pantalla y axe. |
| RNF-10 | **Idioma y zona horaria** | Español de México en interfaz, prompts y respuestas; fechas en la zona horaria del perfil; pruebas en `America/Mexico_City`. | Pruebas existentes (`TZ`). |
| RNF-11 | **Mantenibilidad** | TypeScript estricto sin `any`; lógica de dominio pura en `src/lib/` compartida entre navegador y Edge Functions (Deno) cuando aplique; dependencias actualizadas. | `npm run check`. |
| RNF-12 | **Escala inicial** | Diseñado para 10 000 usuarios activos en el plan gratuito/pro inicial de Supabase sin cambios de arquitectura. | Índices definidos en [03](03-arquitectura.md). |
| RNF-13 | **Batería** | Ubicación en web con `enableHighAccuracy: false` y solo cuando hay tareas con lugar en la próxima hora o recordatorios activos; en nativo, geocercas del sistema (no GPS continuo). | Revisión en [06](06-ubicacion-y-traslados.md). |
| RNF-14 | **Observabilidad** | Cada llamada a IA registra tokens, costo, modelo, latencia, acción y resultado en `ai_usage`; errores de sincronización en `integrations.last_error`. | Consultas en [04](04-ia.md). |

## 7. Fuera del alcance

- WhatsApp, Telegram o cualquier bot de mensajería (decisión de `00`).
- Guardar historial de recorridos o rutas de la persona.
- Que la IA navegue en internet, ejecute herramientas externas o responda preguntas ajenas a la agenda.
- Facturación compleja (cupones, planes por equipo); solo Gratis y Pro individual.
- App de escritorio nativa; la PWA cubre escritorio.
- Uso offline de la IA (la IA siempre requiere conexión; el intérprete determinista no).
- Ubicación en segundo plano en la web (no es posible; queda para la app nativa).
- Edición colaborativa en tiempo real del mismo texto de una tarea (compartir sí; coedición carácter por carácter no).

## 8. Supuestos

- El dueño crea el proyecto de Supabase y consigue las llaves siguiendo [10-puesta-en-marcha.md](10-puesta-en-marcha.md).
- La app web sigue publicada en GitHub Pages (`https://tonyluno9.github.io/aoraapp/`); el servidor es Supabase. No hay otro backend.
- Precios de IA vigentes según `00`: Haiku 5.5 US$0.10 / US$0.50 por millón de tokens de entrada / salida (prompts de hasta 100K); Sonnet 5.5 US$2 / US$10.
