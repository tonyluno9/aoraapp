# 09 · Diseño

Fecha: 29 de noviembre de 2026. Fuente de verdad: [`00-decisiones.md`](00-decisiones.md). Patrones de otras apps: [`investigacion-apps.md`](investigacion-apps.md). Límites y cuotas: [`07-modelo-de-negocio.md`](07-modelo-de-negocio.md).

**Regla de este documento:** se conserva la identidad actual (fondo oscuro, acento morado `#8B82F0`, anillo de carga) y se mejora. La letra cambió el 29 de noviembre de 2026: Host Grotesk en dos pesos para leer y Atkinson Hyperlegible Mono para lo medido (porcentajes, horas, duraciones), en lugar de Inter. Se agrega un tema claro con los **mismos nombres de tokens**. No se copia la apariencia de ninguna otra app.

---

## 1. Resumen para el dueño

**Qué cambia al abrir la app.** Hoy, la pantalla Hoy abre con el anillo del día y la lista de tareas; el micrófono es un botón chico en la barra de abajo. Con el rediseño, la pantalla de inicio tiene **dos cosas al frente**:

1. **Un botón grande de micrófono**, con una caja para escribir justo debajo. Es lo primero que ves y lo que más usas.
2. **El tablero de tu semana:** siete anillos chicos (uno por día), un anillo grande con cómo va la semana entera, y una frase que te dice lo importante ("El jueves ya no te cabe", "Esta semana has dormido 1 h menos de lo que quieres").

Debajo, solo lo que sigue: tu próxima tarea y, si hay que moverse, a qué hora salir.

**Qué se queda:** el oscuro, el morado, el anillo, el tono de los textos, el arrastre en la semana, la paleta de comandos y los atajos.

**Qué se agrega:**
- **Tema claro** (y "usar el del sistema").
- **Bloques de traslado** en la semana, con el medio de transporte.
- **Tareas que corren solas** (la impresora de 9 a 17) dibujadas aparte de tu tiempo, con solo el inicio y el final marcados como tuyos.
- **Sueño** en la semana y en el tablero.
- **Medidor de IA** para el plan Gratis ("te quedan 2 de 3 frases con IA hoy").
- **Lugares** y **transporte** en Ajustes, con el interruptor de "completar al llegar".
- Avisos de **"sal ahora"** y recordatorios por lugar.

## 2. Cómo se usa, en pocas palabras

1. Abres la app y tocas el micrófono.
2. Dices: "Tengo un encargo de impresión 3D para Juan que entrego el viernes y el martes voy al gimnasio en la tarde".
3. Mientras hablas, aparecen tarjetas con lo que la app entendió.
4. Si algo no lo entendió sola, te dice "Lo reviso con IA" y te muestra cuántas frases con IA te quedan.
5. Ves cómo queda tu semana (los anillos cambian) y confirmas. Si no te gusta, deshaces con un toque.

---

## 3. Arquitectura de información

### 3.1 Pantallas

| Ruta | Pantalla | Estado |
| --- | --- | --- |
| `/hoy` | **Inicio**: captura + tablero de la semana + lo que sigue | Cambia (antes "Hoy") |
| `/capturar` | Abre la hoja de captura sobre Inicio | Se conserva |
| `/semana` | **Calendario** (antes «Semana»): vistas Día, Semana y Mes; `/calendario` es alias (§19) | Cambia |
| `/dia/:fecha` | Día en detalle (lo que antes era la lista de Hoy) | Nueva |
| `/sobrecarga?dia=` | Sobrecarga y arreglos | Se conserva |
| `/pendientes` | Por acomodar: sin hueco, vencidas y "no cupo" con su motivo | Cambia |
| `/tarea/:id` | Detalle y edición | Cambia: lugar, tiempo de máquina |
| `/repaso` | Repaso semanal: planeado contra hecho, sueño, lo que se movió | Nueva |
| `/ajustes` | Índice de ajustes | Nueva (Perfil pasa a ser una sección) |
| `/ajustes/perfil` | Nombre, edad, ocupación | Cambia (antes `/perfil`) |
| `/ajustes/horario` | Días, horas y bloques fijos | Se conserva (antes `/configurar-horario`) |
| `/ajustes/sueno` | Horas de sueño, hora de dormir y despertar | Nueva |
| `/ajustes/lugares` | Lugares guardados y distancias | Nueva |
| `/ajustes/transporte` | Medios y su estado | Nueva |
| `/ajustes/ubicacion` | Permiso, completar al llegar, recordatorios por lugar | Nueva |
| `/ajustes/notificaciones` | Tipos de aviso, horas de silencio | Nueva |
| `/ajustes/apariencia` | Tema: sistema, oscuro, claro | Nueva |
| `/ajustes/plan` | Plan, uso de IA y cuotas | Cambia (antes `/planes`) |
| `/conexiones` | Calendarios y apps | Se conserva |

Las rutas viejas (`/perfil`, `/planes`, `/configurar-horario`) redirigen a las nuevas para no romper enlaces.

### 3.2 Navegación

```mermaid
flowchart TD
  Inicio["Inicio (/hoy)"] --> Captura["Hoja de captura"]
  Inicio --> Semana["Calendario"]
  Inicio --> Dia["Día en detalle"]
  Inicio --> Sobrecarga
  Semana --> Dia
  Semana --> Tarea["Detalle de tarea"]
  Pendientes --> Tarea
  Ajustes --> Perfil & Horario & Sueno["Sueño"] & Lugares & Transporte & Ubicacion["Ubicación"] & Notificaciones & Apariencia & Plan["Plan y uso de IA"] & Conexiones
  Inicio --> Repaso["Repaso semanal"]
```

**Móvil (menos de 900 px):** barra inferior con 4 destinos y el micrófono al centro.

```
┌──────────────────────────────────────────────┐
│ Inicio  Calendario  ( 🎙 )  Pendientes   Tú  │
└──────────────────────────────────────────────┘
```

"Tú" abre Ajustes. En Inicio el micrófono central de la barra se oculta, porque ya está el grande; en las demás pantallas sí aparece.

**Escritorio (900 px o más):** barra lateral como hoy, con el botón Capturar arriba, y los destinos: Inicio, Calendario, Pendientes, Repaso semanal, Conexiones, Ajustes. El anillo de hoy se queda abajo de la barra lateral.

---

## 4. Pantalla de inicio

### 4.1 Móvil

```
┌──────────────────────────────────────┐
│ Sábado 29 de noviembre        ⚙  👤 │
│ Buenas tardes, Valeria               │
│                                      │
│            ╭──────────╮              │
│            │          │              │
│            │    🎙    │  96 px       │  ← botón principal
│            │          │              │
│            ╰──────────╯              │
│        Toca y dime qué tienes        │
│  ┌────────────────────────────────┐  │
│  │ O escríbelo aquí…           ⏎  │  │  ← caja de texto
│  └────────────────────────────────┘  │
│  IA hoy: ●●○  te quedan 2 de 3       │  ← solo en Gratis
│                                      │
│  Tu semana                    Ver →  │
│  ┌────────────────────────────────┐  │
│  │  ╭────╮   Vas al 72%           │  │
│  │  │72% │   El jueves no te cabe │  │
│  │  ╰────╯   Duermes 6 h 40 de 8  │  │
│  │                                │  │
│  │  L   M   M   J   V   S   D     │  │
│  │  ◔   ◑   ◕   ●!  ◑   ○   ○     │  │  ← 7 anillos chicos
│  │ 40  65  82 112  58   0   0     │  │
│  └────────────────────────────────┘  │
│                                      │
│  Lo que sigue                        │
│  ┌────────────────────────────────┐  │
│  │ 🚌 Sal a las 14:20 · 35 min    │  │  ← traslado
│  │ 15:00 Clase de Estadística     │  │
│  │ Escuela · 1 h 30               │  │
│  └────────────────────────────────┘  │
│  ┌────────────────────────────────┐  │
│  │ 17:00 Retirar impresión y      │  │
│  │ lanzar la de Ana · en casa     │  │
│  └────────────────────────────────┘  │
│                                      │
│  Hoy: 4 tareas · Ver el día →        │
├──────────────────────────────────────┤
│ Inicio  Semana        Pendientes  Tú │
└──────────────────────────────────────┘
```

Orden de bloques, de arriba abajo: saludo, **captura**, medidor de IA (solo Gratis), **tablero de la semana**, lo que sigue (máximo 2 tarjetas), enlace al día. Los avisos (sobrecarga, sueño, tareas por acomodar) van **dentro** del tablero como la frase principal, no como tarjetas sueltas, para que la pantalla no se sature.

**Reglas de la frase del tablero** (una sola línea, la de mayor prioridad):
1. Un día de los próximos 7 pasa de 100%: "El jueves no te cabe: vas al 112%".
2. Sueño promedio de la semana 45 min o más por debajo de tu meta: "Duermes 6 h 40 de 8".
3. Hay tareas que no cupieron: "3 tareas no cupieron".
4. Si nada de lo anterior: "Vas bien: te quedan 9 h libres esta semana".

Las líneas 2 y 3 del tablero muestran las siguientes en prioridad.

### 4.2 Escritorio

```
┌───────────┬──────────────────────────────────────────────────────────────┐
│ AORA     │ Sábado 29 de noviembre                          ⌘K Buscar    │
│           │ Buenas tardes, Valeria                                       │
│ [🎙 Capturar]                                                            │
│           │ ┌──────────────────────────────┐ ┌─────────────────────────┐ │
│ ▸ Inicio  │ │        ╭──────╮              │ │ Tu semana        Ver →  │ │
│   Semana  │ │        │  🎙  │              │ │ ╭────╮ Vas al 72%       │ │
│   Pendien.│ │        ╰──────╯              │ │ │72% │ El jueves no cabe│ │
│   Repaso  │ │  Toca o presiona Espacio     │ │ ╰────╯ Duermes 6h40 de 8│ │
│   Conex.  │ │ ┌──────────────────────────┐ │ │                         │ │
│   Ajustes │ │ │ O escríbelo aquí…     ⏎  │ │ │ L  M  M  J  V  S  D     │ │
│           │ │ └──────────────────────────┘ │ │ ◔  ◑  ◕  ●! ◑  ○  ○     │ │
│           │ │ IA hoy: 2 de 3               │ │                         │ │
│  ╭──╮ Hoy │ └──────────────────────────────┘ └─────────────────────────┘ │
│  │40│ 40% │                                                              │
│  ╰──╯     │ Lo que sigue                       Hoy                       │
│           │ ┌───────────────────────────┐ ┌───────────────────────────┐  │
│           │ │ 🚌 Sal 14:20 · Clase 15:00│ │ Lista del día (TaskList)  │  │
│           │ └───────────────────────────┘ │ …                         │  │
│           │                               └───────────────────────────┘  │
└───────────┴──────────────────────────────────────────────────────────────┘
```

Dos columnas iguales arriba (captura y semana), y abajo lo que sigue y la lista del día. Con el foco en Inicio, **Espacio** empieza a dictar (y `N` sigue abriendo la captura desde cualquier pantalla).

### 4.3 Botón de micrófono

| Estado | Aspecto | Texto |
| --- | --- | --- |
| Listo | Círculo de 96 px (móvil) u 80 px (escritorio), `bg-accent`, ícono `text-ink` | "Toca y dime qué tienes" |
| Escuchando | Mismo círculo con anillo exterior que respira (sin animación si se pide menos movimiento: anillo fijo) y onda de voz (`VoiceWave`) | "Te escucho… toca para terminar" |
| Sin permiso o sin soporte | Círculo `bg-elevated` con borde `lineStrong` | "Activa el micrófono" o "Tu navegador no dicta: escribe abajo" |
| Sin conexión | Igual que listo | "Sin conexión: entiendo lo básico sin internet" |

Área tocable mínima de 48 × 48 px en todo control; el micrófono la rebasa por mucho.

> Desde el 29 de noviembre de 2026 el círculo de Inicio es el aro del asistente (§4.4). La hoja de captura sigue dictando como dice esta tabla.

### 4.5 Bienvenida personalizada (hecha el 29 de noviembre de 2026)

`/bienvenida` (`src/screens/WelcomeScreen.tsx`) sigue la propuesta de `investigacion-bienvenida-precios-diseno.md` §1.4: inicio (el logo se dibuja, tema en vivo, términos de ejemplo), **¿Quién eres?** (nombre y hasta tres ocupaciones, con buscador sobre un catálogo de más de 70 basado en los grupos de ocupaciones de INEGI, SINCO 2019, en `src/lib/professions.ts`; lo que no está se agrega tal cual, y dicho por voz se eligen las conocidas y la desconocida queda escrita), **tu horario** (ya lleno según la ocupación, con un reloj de 24 h que se mueve al cambiar las respuestas), **tu sueño**, **dónde y cómo te mueves**, **tu semana en una frase** (intérprete local, sin IA ni cuota) y **Armando tu semana**: líneas con lo que la app hace de verdad y la revelación de los siete aros. Luego `/entrar` para guardar: la cuenta (Google, Apple o correo) es obligatoria desde el 30 de noviembre de 2026; ya no hay "Probar sin cuenta", y una sesión de prueba vieja se vuelve cuenta sin perder nada. Todo se puede saltar ("Omitir", "Personalizar más tarde"), y si se cierra a medias regresa donde se quedó (`aoraa-onboarding`). Al terminar se quitan los datos de demostración y se marca el horario como configurado.

Ajustes del dueño (30 nov 2026):

- Tras decir su nombre, AORA contesta "¡Mucho gusto!" (grabado) y pasa a la ocupación. No pronuncia el nombre (pedido del dueño).
- Horario: "¿Cuándo acomodo tus pendientes?" con la línea "En el tiempo que elijas pongo tus tareas. Fuera de ese tiempo, nada de trabajo."
- Sueño: "¿A qué hora te duermes y a qué hora te levantas?", "Para no ponerte nada a la hora de dormir" y "En la noche no te pongo tareas pesadas, para que bajes el ritmo y duermas bien. Te recomiendo dormir entre 7 y 8 horas". La regla existe en el planeador: lo de escuela o trabajo de 30 min o más no se acomoda en las 2 horas antes de dormir (`WIND_DOWN_MIN`, `isHeavy` en `src/lib/scheduler.ts`); solo si la fecha límite es ese día y no hay otro hueco.
- Lugares: "¿A qué lugares te mueves y cómo?", y se puede dictar ("me muevo de mi casa a la escuela, a veces en camión y a veces en moto"): reglas locales y, con nube, Haiku por la acción `profile_update` (`src/lib/placesVoice.ts`).
- Frase: "Cuéntamelo como se lo contarías a un amigo".
- Lo que se contestó sube a la nube antes de traer el perfil al entrar con Google (`sendOnboarding` en `src/lib/cloud/sync.ts`): así no se pierde el nombre que dijo ni su horario.

Pendiente de la propuesta: la pantalla de Google Calendar, la tarjeta previa al permiso de avisos, los enlaces a Términos y Aviso de privacidad reales y la tarjeta "Tu perfil: 3 de 5 listos" en Inicio.

### 4.7 Sonidos de Aura

Notas cortas y suaves para saber qué pasa sin mirar la pantalla (`src/lib/sounds.ts`, hechas con Web Audio, sin archivos). Van por debajo de la voz de AORA y, si después habla, esperan ~350 ms para no encimarse.

| Sonido | Cuándo | Cómo suena |
|---|---|---|
| `escucha` | Abrí el micrófono: al dictar, al decir «Aura» o tocar el aro, al esperar cambios en la revisión | Dos notas que suben (mi → si) |
| `oido` | Ya te oí: terminaste de dictar, o el pedido es una tarea | Un toque corto que baja |
| `listo` | Hice el cambio que pediste en la revisión | Dos notas alegres (sol → do) |
| `guardado` | Guardé tus tareas | Tres notas que suben (do → mi → sol) |
| `duda` | No entendí | Dos notas que bajan (la → fa) |

Se apagan en Ajustes → Preferencias → "Sonidos" (`voiceSounds`, encendidos de inicio).

### 4.6 Tutorial guiado y personalización profunda

La primera vez que llega a Inicio, un reflector recorre la app (`src/components/tour/Tour.tsx`): el panel de la semana, el aro que avisa la saturación, Aura, la caja para escribir, Lo que sigue, Calendario, Pendientes y Tú. Cada paso entra con su texto palabra por palabra y la voz grabada de AORA (`tour-*` en `frases.json`); se avanza tocando lo iluminado o con Siguiente, y se puede silenciar o salir. Los elementos se marcan con `data-tour`. Mientras explica, lo iluminado lo hace de verdad (`tourDemo` en `useUIStore`, `src/lib/tourDemo.ts`; solo se ve, no toca datos): en Inicio el aro se vuelve a dibujar; en «El aro te avisa» sube a 118%, se pone naranja con un latido, los días se llenan y sale "Semana sobresaturada"; en Aura el aro se mueve como si escuchara y aparece "Aura, recuérdame comprar leche mañana"; en escribir se teclea "Dentista el martes a las 10". Con movimiento reducido salta al estado final. Al final pregunta "¿Personalizamos más a fondo?": edad, dónde vive y la dirección de sus lugares (con el buscador de direcciones) y sus horas de más energía, que se vuelven el horario preferido de escuela y trabajo (`src/components/tour/DeepSetup.tsx`). Ajustes → Tutorial repite las dos cosas.

Sin frases debajo de los títulos: Pendientes, Repaso semanal, Conexiones, Planes y las secciones de Ajustes muestran solo el título (pedido del dueño).

### 4.4 Aura, el asistente que escucha

El micrófono es el logo: el aro lleno a la mitad. Con la escucha encendida, el arco sigue el volumen de la voz: en silencio queda un punto, y mientras más fuerte se oye, más se llena. Quieto (apagado), es el logo.

- **Su nombre la despierta:** «Aura» (también "oye, Aura…"), en cualquier parte de lo que oye: es una palabra rara en la plática. Cada «Aura» abre un pedido nuevo, así que se puede llamar una vez tras otra sin esperar ("Aura, modo día, Aura, muéstrame mi semana"), y actúa tras un silencio corto, sin esperar a que el navegador cierre la frase (`src/lib/voice/wake.ts`). Si le hablas mientras contesta, se calla y escucha. Tocar el aro equivale a decir «Aura». (Primero fue «ahora», pero es una palabra demasiado común en español.)
- **Espera a que termines de hablar:** una orden corta ("modo día", "muéstrame mi semana") se hace en cuanto cierras la frase. Si le dictas tareas o algo que va a Haiku, espera **2 s de silencio**: al dictar se hacen pausas para pensar y el navegador cierra la frase en cada una, pero lo que digas después se pega al mismo pedido (`RequestGate` en `src/lib/voice/wake.ts`). Un «Aura» nuevo cierra lo que estaba esperando. La hoja de captura hace lo mismo al dictar: si el navegador apaga el micrófono en una pausa, lo vuelve a abrir y sigue sumando; acomoda tras 2 s sin hablar o al tocar "Listo, acomódalo". (Antes cortaba a media frase: "mañana tengo que ir temprano…" salía como tarea sola.)
- **Varios pedidos en una frase:** "cambia a modo noche y muéstrame mi semana". Se parte en "y", "luego", "también" solo si cada pedido empieza con su verbo, así que "el viernes entrego el reporte y el martes voy al dentista" sigue siendo una captura.
- **Cambios del día que re-acomodan solos** (`src/lib/dayChange.ts`): "hoy me voy a levantar a las 10", "mañana me despierto a las 9", "hoy no puedo después de las 6", "el sábado no puedo". Aura cambia ese día (sin abrir la hoja) y lo que quedó fuera se vuelve a acomodar: primero ese mismo día después de la nueva hora, si no cabe los siguientes, si no a Pendientes. No mueve las citas con hora fija (`locked`), lo hecho ni lo de calendarios conectados, y lo dice ("No moví: Dentista (08:30); es una cita con hora"). Contesta qué movió ("Listo: hoy empiezas a las 10:00. Moví 2 tareas: …"), abre ese día y se puede deshacer ("Aura, deshaz" o el botón). "Me levanto a las 7", sin día y en presente, es su hora de siempre (Perfil). Si la frase trae también tareas, va a la hoja de captura y al guardar hace lo mismo.
- **Todo un día a otro:** "mueve todas las tareas del martes para hoy a la misma hora", "pasa todo lo del martes al lunes", "todas las tareas de hoy pásalas para mañana" (`move-day`, `moveDayTasks`): lo sin hacer de ese día pasa al otro a la misma hora, abre ese día y se puede deshacer. "Al lunes" dicho un lunes es hoy (salvo "el próximo lunes").
- **Reorganizar lo que ya tiene no es anotar algo nuevo** (`REARRANGE_EXISTING` en `src/lib/ai/replanRules.ts`): "regrésalas", "ponlas", "muévelas", "no las cambies para…", "en un horario en que esté disponible", "las tareas de hoy…". Si dice de dónde y a dónde ("las tareas de hoy no las cambies para el martes, regrésalas a hoy y ponlas cuando esté disponible, me levanto a las 10"), Aura lo hace sin IA: regresa las tareas, aplica la hora del día y re-acomoda lo que cae fuera, con Deshacer. Si no, aplica lo del día y abre el asistente de la semana (Calendario → Reorganizar), que lo resuelve con reglas o con IA y propone los cambios. No se parte en la "y". El día de origen lo elige con los datos: de los días que nombra, el que de verdad tiene tareas ("las que eran para el lunes para martes, perdón, muévelas para hoy" → el martes). La hora de despertar toma el día que va junto a "me levanto" o, si no, el día a donde las lleva. Antes de leer se corrige lo que el dictado suele escribir mal (`fixDictation`: "muelas" → "muévelas", "acomo a las" → "acomódalas", "pasa las para hoy" → "pásalas para hoy"). Si eso se dicta en la hoja de captura, la hoja se cierra y se lo pasa a Aura (no crea tareas).
- **Un despertar mal entendido no bloquea el día:** si llega "despertar a las 22:00" (la IA o el dictado leyeron "las 10" de noche) se toma como las 10:00, y el sueño protegido nunca pasa de 14 h (`sleepWindow`).
- **Cada respuesta abre donde se ve** (`answerRoute` en `src/lib/voice/answers.ts`): el día ("¿qué tengo el jueves?", "¿cuánto tiempo libre tengo mañana?", "¿cómo está mi tarde?" → `/dia/:fecha`), Pendientes ("¿qué pendientes tengo?"), el calendario ("¿cómo voy?", "¿qué pasa si me saturo?" → `/semana`), Inicio ("¿qué sigue?") y Sueño ("¿cómo voy de sueño?"). Los consejos y lo de Haiku se quedan donde está.
- **El mensaje de Aura** sale arriba, en cualquier pantalla, como una notificación: "Aura" en `text-micro` color acento (con "· te escucho" o "· pensando"), el texto en `text-body` y una barra del color de la app (degradado cónico de `--accent` a `--accent-2`) que le da la vuelta al borde (gira cada 3.2 s con framer-motion; quieta con menos movimiento). Mientras está viva (escucha, piensa o habla) un brillo del mismo degradado late detrás del mensaje. El aro del logo: sigue tu voz mientras escucha, sigue la voz de Aura mientras habla ("Mira, aquí te lo dejo en la pantalla") y, mientras le pregunta a Haiku, se llena y se vacía en bucle (`thinking` en `useVoiceStore`; animado con requestAnimationFrame en `ListeningRing`). Se cierra con la X, deslizándolo hacia arriba o solo, según lo que tarda leerlo. Para no tapar la pantalla: en el teléfono es compacto (aro de 30 px, texto `text-aux`); mientras Aura habla se lee completo y después queda en tres líneas (se abre al tocarlo); y con la hoja de captura abierta no se pone encima (la hoja ya muestra y dice cómo quedan las tareas), salvo que Aura esté escuchando o preguntando. Lo que contesta Haiku también abre donde se ve si la pregunta era de tu día, tus pendientes, tu semana o tu sueño (`routeForQuestion`). "Mi mañana", "la tarde", "esta noche" son partes del día (mañana hasta las 12, tarde de 12 a 19, noche desde las 19); "mañana en la tarde" es la tarde del día siguiente.
- **Qué hace con lo que sigue** (`src/lib/voice/commands.ts`, sin IA):
  - Editar una tarea: mover ("mueve el dentista al viernes a las 5", "pásala para mañana", "reprograma el examen al lunes"), posponer ("pospón el examen una hora", "recórrela media hora"), el aviso ("recuérdame el dentista 30 minutos antes", "cambia el recordatorio del examen a 10 minutos") y el nombre ("cambia el nombre del examen a Examen final"). "Muévela", "márcala" hablan de la última tarea mencionada. Todo se deshace con "Aura, deshaz" o el botón.
  - Contestar sin IA, en voz alta (`src/lib/voice/answers.ts`): cómo vas ("¿estoy bien?"), qué pasa si te saturas, qué sigue, qué tienes un día, cuánto tiempo libre te queda, tu sueño, tus pendientes, "¿me cabe el cine el jueves?", qué puede hacer y consejos cortos (concentrarte, estrés, ánimo, descanso). Otras preguntas de productividad van al asistente de la semana.
  - Anotar sin preguntar: lo que suena a pendiente ("recuérdame que…", "tengo que…", "hay que…", "apunta…", "no se me olvide…", "pon una tarea…", "tengo cita…", o una frase que empieza con un verbo como "llamar a mamá") va directo a la hoja de captura, sin la frase de mando en el título ("Hacer el inventario de Nova").
  - Lo que las reglas no entienden lo decide Haiku (acción `aura`, docs/04 §5.6b): si es tarea la anota, si es una orden la hace con las reglas de siempre, si es pregunta de productividad contesta en voz alta, y si no le toca ("dame una receta") lo dice con amabilidad y ofrece algo que sí puede. Mientras piensa, la pastilla dice "Déjame pensarlo…". Sin IA: anota la frase, o dice "Eso no me toca…" o "No entendí bien. Puedo…".
  - **Una orden nunca se anota como tarea sin Haiku** (decisión del 30 de noviembre de 2026): si la frase empieza con un verbo de orden en imperativo (acomoda, organiza, ordena, arregla, mueve, borra, cancela, reprograma, pospón, recorre, regresa, "pasa todo…", "cambia todas…"; `ORDER_START` en `commands.ts`) y las reglas no la entendieron, la decide Haiku con la agenda a la vista; sin IA, Aura dice "No entendí bien" en vez de crear una tarea llamada "Acomoda mi día". El infinitivo sí es tarea ("organizar el cuarto"). Lo mismo en la hoja de captura: si lo que se dicta o escribe es una orden (o trae pedidos como mover o borrar), se lo pasa a Aura (`isAgendaOrder`); lo que Aura o Haiku ya decidieron que es tarea llega marcado (`decided`) y no se regresa. Las reglas se quedan para lo inequívoco: son instantáneas, gratis y funcionan sin internet.
  - Si habla de la app pero no se entiende ("cámbiale la pantalla"), pregunta "¿Quieres cambiar cómo se ve la app o anotarlo como tarea?" con dos botones; se contesta tocando o diciendo "la primera", "tarea", sin repetir su nombre.
  - Ir a una pantalla: "muéstrame mi calendario", "abre pendientes", "ve a ajustes", "abre apariencia", "mi día", "mañana", "muestra mis pendientes del lunes" (abre ese día).
  - Cambiar cómo se ve: "cambia la aplicación a tono azul" (azul, rosa, blanco y negro, morado, verde, Aurora, Océano, Atardecer), "modo día", "cámbiale a modo noche", "pon la app en modo oscuro", "modo automático".
  - Borrar: "límpiame mi semana" (hoy y los próximos 6 días), "borra todos los pendientes" (los sin acomodar), "borra todo", "borra la tarea del dentista". Siempre se puede deshacer: "Aura, deshaz" o el botón Deshacer de la pastilla.
  - Marcar hecha: "marca como hecha la práctica de programación", "ya terminé el reporte".
  - "Deja de escuchar" apaga la escucha; "nada" o "cancela" vuelve a esperar.
  - Todo lo demás se captura como tareas (abre la hoja con el texto ya interpretado).
- **Contesta en voz alta** ("Aquí está tu semana", "Borré 5 tareas de tu semana") con la voz de AORA (grabada o generada; nunca la del sistema). Se apaga en Ajustes → Preferencias.
- **Cuándo escucha:** solo con la app abierta y a la vista, y solo si la persona encendió **Escuchar siempre** (Ajustes → Preferencias, o tocando el aro la primera vez: el navegador pide permiso). Se pausa mientras la hoja de captura usa el micrófono.
- **Un solo lugar:** ya no hay botón "Capturar" en la barra superior ni en la lateral. En escritorio, la barra lateral muestra el aro vivo con su estado; en móvil, el centro de la barra inferior es el aro (en Inicio se oculta porque está el grande). Lo que oye y lo que hizo ("Tu semana") aparece abajo, en una pastilla, en cualquier pantalla.

| Estado | Aro | Texto |
| --- | --- | --- |
| Apagado | Logo quieto | "Toca el aro y te escucho" |
| Esperando «Aura» | Sigue la voz | "Di «Aura» y lo que necesitas" |
| Atento | Sigue la voz, pista más encendida | Lo que va oyendo, o "Dime…" |
| En pausa | Logo quieto | "En pausa" |
| Sin permiso | Logo quieto | "No tengo permiso del micrófono" |
| Sin soporte (Firefox) | Logo quieto; tocar abre la captura escrita | "Este navegador no escucha" |

### 4.4b Memoria de Aura y tiempos reales (hecha el 30 de noviembre de 2026)

Aura recuerda lo que platicaron y lo que sabe de ti, y AORA aprende sola cuánto te toman las cosas. Todo con tope fijo, para que una conversación larga nunca sature el contexto.

1. **La plática reciente** (`src/lib/voice/conversation.ts`): lo que dijiste y lo que contestó Aura en los últimos 30 minutos, máximo 8 turnos de 220 caracteres, guardados en el dispositivo (`aoraa-conversacion`). Va a Haiku en `<conversacion>`, sin repetir el pedido actual, para entender "no, mejor a las 6" o "y el del jueves también". Se borra al cerrar sesión y con "Borrar todo".
2. **Lo que Aura sabe de ti** (`src/lib/memory.ts`, `profile.memories`): notas cortas en segunda persona ("Nova es tu tienda", "Estudias mejor de noche") de tipo preferencia, rutina, persona, lugar, proyecto u otro. Máximo 40 (se van las que llevan más tiempo sin tocarse). Van a Haiku en `<memoria>` con número ("n3 [rutina] …"), y Haiku propone en la misma llamada `memory: { add, update, remove }` (por número), sin llamada extra. Solo datos duraderos; nunca tareas con fecha; no salud, religión, política, vida sexual ni dinero salvo que la persona lo pida. "Recuerda que…", "ten en cuenta que…" y "olvida…" van siempre a Haiku (`MEMORY_START` en `commands.ts`; "olvídalo" sigue siendo cancelar). Se sincroniza con la cuenta (`preferences.aura_memory`, `memory_enabled`; migración `2000`).
3. **Tus tiempos reales** (`src/lib/learning.ts`, `profile.learnedDurations` → `preferences.learned_durations`): al marcar una tarea como hecha se compara lo planeado con lo que pasó desde que empezaba (solo si se marcó entre 30 % y 3 veces su duración; las fijas, de calendario y desatendidas no cuentan). Se agrupa por lo que es ("hacer el ensayo de historia" → ensayo). Con 3 veces o más y 20 % de diferencia, las nuevas de ese tipo sin duración dicha se agendan con el tiempo real (redondeado a 15 min) y la revisión lo explica: "Le puse más tiempo: lo de "ensayo" te toma como 1.5 veces lo que calculas". Haiku también lo ve ("Tiempo real medido…") para aconsejar.
4. **Ajustes → Tú → Lo que Aura sabe de ti** (`MemorySettings.tsx`): apagar el aprendizaje, ver las notas por tipo, corregirlas, borrarlas, ver los tiempos aprendidos, volver a empezar y "Borrar todo lo que sabe de mí" (confirma). "¿Qué sabes de mí?" abre esa pantalla.

Costo: unas 1,000–1,500 fichas más por llamada a Aura (≈ US$0.0002); el tope de entrada de `aura` subió a 5,000 fichas y la salida a 600.

---

## 5. Flujo de captura

### 5.1 Flujo

```mermaid
flowchart TD
  A[Toca el micrófono o escribe] --> B[Escuchando: texto en vivo]
  B --> C[El intérprete local arma tarjetas en vivo]
  C --> D{¿Todas con confianza alta?}
  D -- Sí --> R[Revisión]
  D -- No --> E{¿Quedan frases con IA?}
  E -- Sí --> F[Lo reviso con IA · usa 1 de tus 3]
  F --> G{¿Es sobre tu agenda?}
  G -- No --> X[Solo te ayudo con tu agenda · cuenta como frase]
  G -- Sí --> R
  E -- No --> H[Sin IA por hoy: guardo lo que entendí, edítalo o pásalo a Pendientes]
  H --> R
  R --> S[Así queda tu semana: anillos antes y después]
  S --> T{Confirmar}
  T -- Sí --> U[Guardado · aviso con Deshacer]
  T -- Toca un dato o lo dice --> V[Cambia ese dato · lo que platica va a la descripción] --> S
```

### 5.2 Pantallas del flujo (hoja de captura)

```
Escuchando                         Revisión
┌──────────────────────────────┐   ┌──────────────────────────────┐
│ ▁▃▅▇▅▃▁   Te escucho…        │   │ Entendí 2 cosas              │
│                              │   │ ┌──────────────────────────┐ │
│ "tengo un encargo de         │   │ │ Impresión 3D para Juan   │ │
│  impresión 3D para Juan que  │   │ │ Entrega viernes          │ │
│  entrego el viernes y…"      │   │ │ Máquina 8 h · tú 45 min  │ │
│                              │   │ │ ✦ Revisado con IA        │ │
│ ┌──────────────────────────┐ │   │ └──────────────────────────┘ │
│ │ Impresión 3D · viernes   │ │   │ ┌──────────────────────────┐ │
│ │ (entendiendo…)           │ │   │ │ Gimnasio · martes 18:00  │ │
│ └──────────────────────────┘ │   │ │ 🚲 15 min desde casa     │ │
│                              │   │ └──────────────────────────┘ │
│ Di "listo" o toca para       │   │ Así queda tu semana          │
│ terminar          [ Listo ]  │   │ L  M  M  J  V                │
└──────────────────────────────┘   │ 40 65→78 82 112 58→71        │
                                   │ [         Guardar          ] │
                                   │ IA hoy: te queda 1 de 3      │
                                   └──────────────────────────────┘
```

Detalles:
- **Sin botón de "Ajustar":** cada dato de la tarjeta (título, categoría, día, hora, duración, descripción) se ve como texto y se cambia tocándolo. Lugar, máquina y repetición se abren tocando su línea.
- **Cuéntame más:** con una sola tarea, Aura dice "cuéntame más sobre la tarea o ajusta el detalle". Lo que la persona platica sin pedir un cambio (sin hora, día, nombre…) va a la descripción; un cambio se aplica con las reglas o con Haiku.
- **"Agrega a pendientes que…":** al guardar, Aura dice "lo dejé en tus pendientes y también lo agendé en una hora de la semana; puedes verlo en tu calendario".
- **Tarjetas en vivo:** aparecen con `fade-in` (o sin animación con menos movimiento). La tarjeta en proceso dice "entendiendo…" en `text-muted`.
- **Correcciones de palabra:** "no, mejor el jueves" cambia la última tarjeta y la marca un instante con borde `accent`.
- **Cambios por voz antes de guardar:** si se dictó (o lo pidió Aura), al mostrar la propuesta Aura dice "Así quedan tus tareas. Revísalas, y si quieres cambiar algo, dímelo" (`captura-revisa`) y se queda escuchando; arriba de las tarjetas está la barra "¿Quieres cambiar algo? Dímelo" con su micrófono. Entiende sin IA (`src/lib/voice/draftEdits.ts`): "cambia todas para el lunes" / "muévelas al martes en la tarde" (el planeador busca hueco ese día y el día dicho manda sobre la fecha límite), "la del dentista a las 5", "la segunda para mañana", "quita la de TikTok", "manda la primera a pendientes", "la segunda dura una hora", "cambia el nombre de la de TikTok a Empacar pedidos", y "listo / guárdalas / así está bien" guarda. Tras cada cambio dice "Listo, ya lo cambié. ¿Algo más?" (`captura-cambiado`) y vuelve a escuchar. Lo que no entiende va a Haiku con la frase original y el cambio (la misma vía que la aclaración). Si no habla en 9 s, deja de escuchar.
- **Salirse de la revisión:** "no era eso, …", "me entendiste mal", "olvídalo" cierran la revisión sin guardar y le pasan a Aura lo que pidió después (`parseRedirect`, `handOff` en `useVoiceStore`). Si lo que dice no es un cambio a estas tareas pero sí algo que Aura sabe hacer ("muéstrame mi semana", "mueve todo lo del martes a hoy", "¿qué tengo mañana?"), también sale y lo hace. Borrar, limpiar o marcar hecho no salen (no se borra una tarea guardada por un nombre mal dicho).
- **Marca de IA:** las tarjetas que pasaron por la IA llevan "✦ Revisado con IA" en `text-micro text-muted`. Así la persona sabe cuándo gastó cuota.
- **Antes y después:** fila de días con el porcentaje anterior y el nuevo; si un día pasa de 100% se pinta en `warn` y aparece "Ver cómo aliviarlo".
- **Confirmar:** cierra la hoja y muestra un aviso (`Toast`) "Guardé 2 tareas · Deshacer" durante 8 segundos.

### 5.3 Cuando hace falta la IA

- Antes de llamar a la IA, la hoja muestra "Esta parte la reviso con IA" y, en Gratis, el medidor ("usa 1 de tus 3 de hoy"). No se pide confirmación cada vez: estorbaría. Hay un ajuste para "preguntarme antes de usar IA".
- Mientras la IA trabaja: esqueleto de tarjeta y texto "Revisando…", con botón "Cancelar" (si se cancela antes de la respuesta, no cuenta).
- **Sin cuota:** "Ya usaste tus 3 frases con IA de hoy. Guardé lo que entendí; puedes editarlo o mandarlo a Pendientes. Mañana tienes 3 más." Botones: "Editar", "A Pendientes", y un enlace discreto "Ver Pro". Nunca se bloquea guardar.
- **Fuera de tema:** "Solo te puedo ayudar con tu agenda." Sin tarjetas.
- **Sin llaves o sin conexión:** la app trabaja solo con el intérprete local, sin mencionar la IA.

---

## 6. Semana

### 6.1 Escritorio

```
        Lun 24    Mar 25    Mié 26    Jue 27     Vie 28
        ◔ 40%     ◑ 65%     ◕ 82%     ● 112% !   ◑ 58%
 06 ░░░░ sueño ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
 07 ─────────────────────────────────────────────────────────
 08 ┃ Arrancar ┃
 09 ┃ impresión┃┊           ┌────────┐
 10           ┊▓ impresora │ Clase  │
 11           ┊▓ trabajando│ Cálculo│
 12           ┊▓ 9:00–17:00└────────┘
 13           ┊▓                       ╌╌╌╌╌╌╌╌╌╌
 14           ┊▓           ╌ 🚌 35 min ╌  (traslado)
 15           ┊▓           ┌────────┐
 16           ┊▓           │ Estad. │
 17 ┃ Retirar y ┃          └────────┘
    ┃ lanzar    ┃
 23 ░░░░ sueño ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
```

- Encabezado de cada día con su anillo chico (`CapacityRing size="sm"`) y su porcentaje; el día sobrecargado en `warn` con "!" y enlace a Sobrecarga.
- **Sueño:** franja de fondo con trama suave al inicio y al final del día (sección 9).
- **Traslados:** bloques con borde punteado (sección 7).
- **Tareas que corren solas:** carril angosto a un lado de la columna (sección 8).
- Botón arriba a la derecha: **"Reorganizar semana"**, que abre una hoja con preferencias rápidas ("todo lo de la escuela en la mañana", "libera el viernes") y un campo libre. Si la petición la resuelven las reglas, no gasta IA; si no, la hoja lo dice y muestra el medidor.

### 6.2 Móvil

La cuadrícula de 7 columnas no cabe en 375 px. En móvil, la semana es una **tira de 7 anillos** arriba (tocas un día para verlo) y debajo la **agenda del día elegido** como línea de tiempo vertical, con desliz lateral para cambiar de día.

```
┌──────────────────────────────────────┐
│ Semana del 24 al 30 nov     ‹  ›     │
│  L    M    M    J    V    S    D     │
│  ◔    ◑   [◕]   ●!   ◑    ○    ○     │
│ 40   65   82  112   58    0    0     │
├──────────────────────────────────────┤
│ Miércoles 26 · 82%                   │
│ 07:00 ░ despiertas                   │
│ 08:00 ┃ Arrancar impresión (15 min)  │
│       ┊ impresora 9:00–17:00         │
│ 10:00 ┌ Clase de Cálculo ─────────┐  │
│ 14:20 ╌ 🚌 traslado 35 min ╌╌╌╌╌╌  │
│ 15:00 ┌ Estadística ──────────────┐  │
│ 17:00 ┃ Retirar y lanzar la de Ana │  │
│ 23:00 ░ a dormir                    │
└──────────────────────────────────────┘
```

Arrastrar en móvil: mantener presionado medio segundo y mover. Con teclado, se conserva `Alt` + flechas.

---

## 7. Lugares y traslados

### 7.1 Bloque de traslado

```
╭╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╮
┆ 🚌  35 min · Casa → Escuela     ┆   borde punteado, fondo transparente
┆ Sal a las 14:20 · Google Maps   ┆   (o "estimado" si salió de la regla)
╰╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╯
```

- Estilo: `border border-dashed border-lineStrong`, texto `text-aux text-muted`, ícono del medio (`Car`, `Bike`, `Bus`, `Footprints`, y moto) de `lucide-react`.
- Si el tiempo viene de Google Maps, el bloque dice **"Google Maps"**: es requisito de atribución ([políticas de Routes API](https://developers.google.com/maps/documentation/routes/policies)). Si viene de la regla de 15 a 20 minutos, dice **"estimado"**.
- Si el traslado no cabe entre dos tareas, el bloque se pinta con borde `warn` y texto "No alcanzas: faltan 10 min", con acciones "Mover la siguiente" y "Cambiar transporte".
- Los traslados **cuentan en la carga del día** (el anillo los incluye) y se ven en el detalle del día como "Traslados: 1 h 10".

### 7.2 Pantalla de lugares

```
┌──────────────────────────────────────┐
│ Tus lugares                  + Nuevo │
│ 🏠 Casa                  Coyoacán  › │
│ 🎓 Escuela               CU        › │
│ 🏋 Gimnasio              Av. Univ. › │
│ 🥖 Panadería             ↺ recordar  │
│                                      │
│ Entre tus lugares                    │
│ Casa → Escuela   🚌 35  🚲 25  🚗 20 │
│ Casa → Gimnasio  🚌 15  🚲 10  🚗 8  │
│ (Google Maps · calculado hoy 12:10)  │
└──────────────────────────────────────┘
```

- Al agregar un lugar: búsqueda con autocompletado y la opción "Usar mi ubicación actual".
- La app puede sugerir lugares que faltan: "¿En qué gimnasio entrenas?" como tarjeta en Inicio, una sola vez.
- **Supuesto técnico:** la tabla "Entre tus lugares" se calcula al abrirla y no se guarda, porque no encontramos permiso de Google para guardar duraciones (ver [`07-modelo-de-negocio.md`](07-modelo-de-negocio.md#44-google-maps-por-usuario)).

### 7.3 Transporte

Lista de medios con interruptor de "lo uso" y un estado: **Disponible**, **No disponible hoy**, **En el taller hasta…**. Si dices "el coche está en el mecánico", la app cambia el estado sola y muestra un aviso: "Ya no planeo traslados en coche. Recalculé 3 traslados · Ver".

---

## 8. Tareas que corren solas (tiempo de máquina)

Ejemplo de `00-decisiones.md`: una impresión 3D que corre de 9 a 17 y solo necesita a la persona al inicio y al final.

**Modelo visual:**
- **Tiempo de la persona:** bloques normales, sólidos (`bg-accentDim`, borde `accent`), por ejemplo "Arrancar impresión, 15 min" a las 8:45 y "Retirar y lanzar la siguiente, 30 min" a las 17:00. **Solo estos cuentan en el anillo.**
- **Tiempo de máquina:** un carril angosto (8 px de ancho en escritorio, 4 px en móvil) pegado al borde izquierdo de la columna del día, con trama diagonal en `accent` al 40%, de 9:00 a 17:00. Al pasar el cursor o enfocarlo: "Impresora trabajando · 9:00 a 17:00 · no necesitas estar".
- **Restricción de lugar:** los bloques de la persona llevan el lugar ("en casa"), y el motor deja el traslado de regreso antes de las 17:00. Si no alcanzas, aparece el bloque de traslado en `warn`.
- Mientras corre la máquina **puedes tener otras tareas**; el carril no las bloquea.

En el detalle de la tarea:

```
┌──────────────────────────────────────┐
│ Impresión 3D para Juan               │
│ Entrega: viernes 28                  │
│ ┌─ Tiempo de máquina ──────────────┐ │
│ │ ▓▓▓▓▓▓▓▓  8 h  (estimado por IA) │ │
│ └──────────────────────────────────┘ │
│ Tu tiempo                            │
│  • Arrancar  15 min  mié 8:45 · casa │
│  • Retirar   30 min  mié 17:00 · casa│
│ [ Cambiar horas ]                    │
└──────────────────────────────────────┘
```

---

## 9. Sueño y bienestar

- **En la semana:** el tiempo de sueño se dibuja como franja de fondo con trama suave (`bg-line` al 50% con rayas), arriba y abajo de cada día. Es un **bloque protegido**: el motor no pone nada ahí y el arrastre no lo deja soltar ahí ("Ese es tu tiempo de sueño").
- **En el tablero de Inicio:** "Duermes 6 h 40 de 8" como frase cuando estás 45 min o más por debajo de tu meta en promedio de la semana.
- **En Repaso:** barras de 7 noches (horas planeadas de sueño contra la meta); las noches por debajo en `warn`. Texto sin regaños: "Tres noches te quedaste corto. El jueves es el día más cargado; ¿lo aligeramos?"
- **Saturación:** se usa el anillo que ya existe. Más de 100% = `warn`. No se agrega un color nuevo.
- **Fuente de datos:** la meta de sueño y las horas de dormir y despertar vienen de Ajustes → Sueño. **No** se leen datos de salud del teléfono en esta versión.

---

## 10. Notificaciones

| Tipo | Cuándo | Texto de ejemplo | Acciones |
| --- | --- | --- | --- |
| Sal ahora | Hora de salida menos 5 min | "Sal ahora para llegar a Estadística a las 15:00 · 35 min en camión" | "Ya salí" · "Posponer 5 min" |
| Al llegar | Entras al radio de un lugar con tarea | "Llegaste a la escuela. ¿Ya hiciste "Entregar ensayo"?" | "Sí, hecha" · "Todavía no" |
| Completar sola | Igual, con el ajuste encendido | "Marqué "Ir a la escuela" como hecha" | "Deshacer" |
| Al pasar cerca | A menos del radio de un lugar con recordatorio | "Vas pasando por la panadería: pan para mañana" | "Listo" · "Recordar al salir" |
| Máquina lista | Termina un tiempo de máquina | "Tu impresión de Juan terminó. Toca lanzar la de Ana" | "Abrir" |
| Aviso de semana | En la mañana, si un día de los próximos 7 pasa de 100% | "El jueves no te cabe (112%). Tengo 3 arreglos" | "Ver arreglos" |
| Plan del día | Hora elegida, opcional | "Hoy vas al 65%. Primero: Cálculo a las 10" | "Abrir" |

Reglas:
- **Horas de silencio** (por defecto, tu horario de sueño): solo "sal ahora" y "máquina lista" pueden sonar, y solo si tú lo permites.
- **Máximo 6 avisos no urgentes al día**; los demás se agrupan.
- **Pedir permiso en contexto,** nunca al abrir la app por primera vez: el de notificaciones al guardar la primera tarea con hora; el de ubicación al guardar el primer lugar ("Para avisarte al llegar necesito tu ubicación. Solo guardo tus lugares, no tu recorrido").
- En la web, los avisos por lugar solo funcionan con la app abierta; la pantalla de Ubicación lo dice claramente.

---

## 11. Ajustes

```
┌──────────────────────────────────────┐
│ Ajustes                              │
│ Tú                                   │
│   Perfil                           › │
│   Horario                          › │
│   Sueño y bienestar                › │
│ Moverte                              │
│   Lugares                     4    › │
│   Transporte          Coche en taller│
│   Ubicación                        › │
│ App                                  │
│   Notificaciones                   › │
│   Apariencia            Sistema    › │
│   Conexiones            2 activas  › │
│ Plan                                 │
│   Gratis · IA hoy 2 de 3           › │
│ Datos                                │
│   Exportar · Reiniciar · Salir       │
└──────────────────────────────────────┘
```

**Perfil:** nombre, edad, ocupación ("¿A qué te dedicas?" con sugerencias: estudiante, impresión 3D, turnos, otro). Texto: "Mientras más me cuentes, mejor planeo".

**Ubicación:**
- Permiso (estado y botón para darlo).
- **Al llegar a un lugar con tarea:** control segmentado de 3 opciones: **Preguntarme** (por defecto) · **Completarla sola** · **No hacer nada**.
- Recordatorios al pasar cerca: interruptor y radio (100, 250 o 500 m).
- Nota fija: "Solo guardamos tus lugares, no tu recorrido."

**Apariencia:** Sistema (por defecto) · Oscuro · Claro. Vista previa en miniatura de cada uno.

**Plan y uso de IA:**

```
┌──────────────────────────────────────┐
│ Plan Gratis                          │
│ Frases con IA hoy        ██░  2 de 3 │
│ Reorganizaciones esta semana █░ 1 de 2│
│ Traslados con Maps este mes  4 de 10 │
│ Se renuevan: frases a medianoche,    │
│ reorganizaciones el lunes.           │
│                                      │
│ Lo que la app entiende sola no gasta │
│ nada y es ilimitado.                 │
│ [ Pasar a Pro · $99 al mes ]         │
└──────────────────────────────────────┘
```

Barras con `role="meter"`, `aria-valuenow`, `aria-valuemax` y texto visible. En Pro se muestra "Uso justo" con el mismo medidor contra los topes de Pro, solo si pasas del 80%.

---

## 12. Estados vacíos

| Dónde | Título | Texto | Acción |
| --- | --- | --- | --- |
| Inicio, primera vez | "Dime qué tienes esta semana" | "Habla como le hablarías a un amigo: 'el viernes entrego el reporte y el martes voy al dentista a las 4'" | Micrófono (ya está arriba) + "Probar con un ejemplo" |
| Semana vacía | "Tu semana está libre" | "Cuando me digas tus pendientes, aquí verás cómo se acomodan" | "Capturar" |
| Pendientes vacío | "Todo tiene su lugar" | "Lo que no quepa en tu semana llegará aquí" | — |
| Lugares vacío | "¿Dónde pasas tu semana?" | "Guarda tu casa, tu escuela o tu trabajo y calculo los traslados" | "Agregar casa" |
| Conexiones vacío | "Trae tus calendarios" | "Tus eventos se vuelven bloques fijos y la app planea alrededor" | "Conectar" |
| Repaso sin datos | "Tu primer repaso llega el domingo" | "Usa la app esta semana y te enseño cómo te fue" | — |
| Sin IA por hoy | (ver 5.3) | | |

Tono: corto, en tú, sin signos de admiración, sin culpa.

---

## 13. Accesibilidad

Se conserva todo lo de la fase 9 (ver `README.md`) y se agrega:

- **Contraste WCAG AA** en ambos temas: texto normal 4.5:1, texto grande y elementos de interfaz 3:1. Tabla en la sección 14.
- **Regla:** sobre fondos `accentDim` y `warnDim`, el texto va en `text-text`, nunca en `text-muted` (en oscuro, `muted` sobre `warnDim` da 3.83:1 y no pasa).
- **Bordes de campos y controles** usan el token nuevo `lineStrong` (3:1 o más contra el fondo). `line` queda para separadores decorativos (hoy `line` da 1.2:1 y no sirve para identificar un campo).
- **Teclado:** Espacio dicta en Inicio; `N` captura; `T` Inicio; `W` Calendario; `Alt` + flechas mueve bloques; `Esc` cierra hojas. El carril de máquina y los traslados son enfocables y anuncian su texto.
- **Lector de pantalla:** el tablero de la semana se anuncia como lista: "Lunes, 40 por ciento. Jueves, 112 por ciento, sobrecargado". Las tarjetas en vivo usan `aria-live="polite"`; el resultado de la IA, también. El medidor de IA es `role="meter"`.
- **Movimiento reducido:** se respeta `prefers-reduced-motion` (ya está en `index.css` y en `CapacityRing`). El anillo "que respira" del micrófono se vuelve fijo; la onda de voz se reemplaza por un punto que cambia de opacidad sin moverse.
- **No depender solo del color:** sobrecarga lleva "!" y texto; traslado "estimado" contra "Google Maps" lleva texto; máquina lleva trama además del color.
- **Objetivos táctiles** de 48 px como mínimo.
- **Tema claro y oscuro** siguen `prefers-color-scheme` por defecto.

---

## 14. Tokens del tema claro

### 14.1 Valores

Mismos nombres que `tailwind.config.js`. La columna "Oscuro" es la actual salvo los cambios marcados.

| Token | Uso | Oscuro | Claro |
| --- | --- | --- | --- |
| `ink` | Fondo de la página; texto sobre `accent` | `#0B0B0B` | `#F6F5F2` |
| `surface` | Tarjetas, barra lateral y barra inferior | `#161616` | `#FFFFFF` |
| `elevated` | Campos, chips, estados de hover | `#1E1E1E` | `#EFEEEA` |
| `line` | Separadores decorativos | `#262626` | `#DDDBD4` |
| `lineStrong` **(nuevo)** | Bordes de campos y controles, traslados | `#6B6B68` | `#87857E` |
| `text` | Texto principal | `#F5F5F3` | `#17171B` |
| `muted` | Texto secundario | `#8A8A87` | `#5F5E59` |
| `accent` | Botón principal, anillo, foco | `#8B82F0` | `#5B50D6` |
| `accentDim` | Fondo de selección y chips de acento | `#2A2740` → **`#26233A`** | `#E8E5FC` |
| `warn` | Sobrecarga | `#F0A93B` | `#9A5800` |
| `warnDim` | Fondo de avisos | `#3A2E18` | `#FBEBD3` |
| `danger` | Borrar, errores | `#C86B6B` | `#B0383B` |
| `scrim` **(nuevo)** | Fondo detrás de modales | `#0B0B0B` al 70% | `#17171B` al 40% |

**Por qué cambia `accentDim` en oscuro:** `accent` sobre `#2A2740` da 4.48:1, apenas debajo de 4.5:1 (se usa en chips con texto morado). `#26233A` da 4.73:1 y a la vista casi no cambia.

**Por qué `scrim` es nuevo:** hoy se usa `bg-ink/70` detrás de los modales. En claro, `ink` es casi blanco y el fondo no se oscurecería.

**Sombras en claro:** `shadow-modal` pasa a `0 24px 64px rgba(23, 23, 27, 0.18)`; en claro las tarjetas pueden llevar `0 1px 2px rgba(23, 23, 27, 0.06)` porque `surface` y `ink` se parecen más.

### 14.2 Contraste medido

Calculado con la fórmula de luminancia relativa de WCAG 2.x.

| Par | Oscuro | Claro | Mínimo |
| --- | --- | --- | --- |
| `text` sobre `ink` | 18.03 | 16.40 | 4.5 |
| `text` sobre `surface` | 16.58 | 17.88 | 4.5 |
| `text` sobre `elevated` | 15.27 | 15.40 | 4.5 |
| `muted` sobre `ink` | 5.69 | 5.96 | 4.5 |
| `muted` sobre `surface` | 5.23 | 6.50 | 4.5 |
| `muted` sobre `elevated` | 4.82 | 5.60 | 4.5 |
| `accent` sobre `ink` | 6.14 | 5.41 | 4.5 |
| `accent` sobre `surface` | 5.64 | 5.89 | 4.5 |
| `accent` sobre `elevated` | 5.20 | 5.08 | 4.5 |
| `accent` sobre `accentDim` | 4.73 (nuevo valor) | 4.78 | 4.5 |
| `text` sobre `accentDim` | 13.90 | 14.51 | 4.5 |
| `ink` sobre `accent` (botón principal) | 6.14 | 5.41 | 4.5 |
| `warn` sobre `surface` | 9.00 | 5.57 | 4.5 |
| `warn` sobre `elevated` | 8.29 | 4.80 | 4.5 |
| `warn` sobre `warnDim` | 6.59 | 4.75 | 4.5 |
| `text` sobre `warnDim` | 12.15 | 15.26 | 4.5 |
| `danger` sobre `surface` | 4.97 | 6.04 | 4.5 |
| `danger` sobre `elevated` | 4.58 | 5.21 | 4.5 |
| `ink` sobre `danger` | 5.41 | 5.54 | 4.5 |
| `lineStrong` sobre `surface` | 3.38 | 3.69 | 3 (interfaz) |
| `lineStrong` sobre `elevated` | 3.12 | 3.18 | 3 (interfaz) |
| `accent` (anillo) contra `line` (pista) | 4.72 | 4.25 | 3 (interfaz) |
| `muted` sobre `warnDim` | **3.83, no usar** | 5.55 | 4.5 |
| `line` sobre `surface` | 1.20 (decorativo) | 1.39 (decorativo) | no aplica |

### 14.3 Implementación

1. En `src/index.css`, definir variables con los canales RGB, para que sigan funcionando las opacidades como `bg-accent/90` y `border-muted/40`:

```css
:root, [data-theme='dark'] {
  color-scheme: dark;
  --ink: 11 11 11;          /* #0B0B0B */
  --surface: 22 22 22;      /* #161616 */
  --elevated: 30 30 30;     /* #1E1E1E */
  --line: 38 38 38;         /* #262626 */
  --line-strong: 107 107 104; /* #6B6B68 */
  --text: 245 245 243;      /* #F5F5F3 */
  --muted: 138 138 135;     /* #8A8A87 */
  --accent: 139 130 240;    /* #8B82F0 */
  --accent-dim: 38 35 58;   /* #26233A */
  --warn: 240 169 59;       /* #F0A93B */
  --warn-dim: 58 46 24;     /* #3A2E18 */
  --danger: 200 107 107;    /* #C86B6B */
  --scrim: 11 11 11 / 0.7;
}
[data-theme='light'] {
  color-scheme: light;
  --ink: 246 245 242;       /* #F6F5F2 */
  --surface: 255 255 255;   /* #FFFFFF */
  --elevated: 239 238 234;  /* #EFEEEA */
  --line: 221 219 212;      /* #DDDBD4 */
  --line-strong: 135 133 126; /* #87857E */
  --text: 23 23 27;         /* #17171B */
  --muted: 95 94 89;        /* #5F5E59 */
  --accent: 91 80 214;      /* #5B50D6 */
  --accent-dim: 232 229 252; /* #E8E5FC */
  --warn: 154 88 0;         /* #9A5800 */
  --warn-dim: 251 235 211;  /* #FBEBD3 */
  --danger: 176 56 59;      /* #B0383B */
  --scrim: 23 23 27 / 0.4;
}
```

2. En `tailwind.config.js`, cambiar cada color a `'rgb(var(--ink) / <alpha-value>)'` y así con todos. Agregar `lineStrong` y `scrim`.
3. Un `useTheme` (en `useUIStore` o `useAppStore`, persistido) con `'system' | 'dark' | 'light'`. En `'system'`, escuchar `matchMedia('(prefers-color-scheme: dark)')`. Poner `data-theme` en `<html>`.
4. Script en línea en `index.html` que ponga `data-theme` antes de pintar, para que no parpadee el tema equivocado.
5. Actualizar `<meta name="theme-color">` según el tema (para la barra del navegador y la PWA).
6. Reemplazar `bg-ink/70` y `bg-ink/90` de modales y hojas por `bg-scrim`.
7. La pantalla del sistema de diseño (`DesignSystemScreen.tsx`, hoy sin ruta en `App.tsx`) muestra los dos temas lado a lado; se le puede dar una ruta solo de desarrollo.

---

### 14.4 Estilos de color

La persona no elige color por color: escoge un **estilo** en Ajustes → Apariencia y cambian juntos los aros, el logo dentro de la app, el botón del micrófono y los acentos. Son presets cerrados a propósito, para no frenar a nadie con demasiadas opciones.

| Estilo | Oscuro | Claro | Tipo |
|---|---|---|---|
| **Classic** (por defecto) | #5E8EF7 | #2563EB | Un color |
| **Sakura** | #F28AB3 | #C2306F | Un color |
| **Ónix** | #F5F5F3 | #17171B | Blanco y negro |
| **Lavanda** | #8B82F0 | #5B50D6 | Un color (el violeta original) |
| **Jade** | #4FC79A | #0F7A55 | Un color |
| **Aurora** | #8B82F0 → #4FD1C5 | #5B50D6 → #0E7C75 | Degradado |
| **Océano** | #5E8EF7 → #4FD1C5 | #2563EB → #0E7C75 | Degradado |
| **Atardecer** | #F28AB3 → #A78BFA | #C2306F → #6D3FD1 | Degradado |

- Cada estilo define `--pd-*` (oscuro) y `--pl-*` (claro) en `src/index.css` bajo `[data-palette='…']`; los temas toman de ahí `--accent`, `--accent-2` (final del degradado) y `--accent-dim`.
- En oscuro el acento es claro (texto `ink` oscuro encima) y en claro es oscuro (texto claro): los dos pasan AA.
- El ámbar queda reservado para la sobrecarga (`warn`): ningún estilo usa naranja.
- `index.html` pone `data-palette` antes de pintar; `src/lib/palettes.ts` tiene la lista y los nombres.
- El logo de marca (favicon, íconos de la PWA, `marca/`) se queda azul en todos los estilos.

## 15. Cambios concretos, en orden de prioridad

**P0 · Lo que pidió el dueño para la pantalla principal**

1. **Inicio nuevo** (`src/screens/TodayScreen.tsx`): botón de micrófono grande + caja de texto arriba; tablero de la semana con anillo de la semana y 7 anillos chicos; "Lo que sigue" con máximo 2 tarjetas; la lista del día pasa a `/dia/:fecha` con enlace. Componentes nuevos: `components/capture/CaptureHero.tsx`, `components/brand/WeekPulse.tsx`.
2. **Hoja de captura con tarjetas en vivo** (`CaptureSheet.tsx`): la caja de texto de Inicio y el micrófono abren la hoja ya en modo voz o con el texto; tarjetas mientras hablas; marca "Revisado con IA"; vista "Así queda tu semana" con antes y después; aviso con Deshacer.
3. **Medidor de IA** (`components/ui/QuotaMeter.tsx`) en Inicio (solo Gratis), en la hoja de captura y en Ajustes → Plan.
4. **Estados sin cuota, fuera de tema y sin conexión** en la hoja de captura (sección 5.3).
5. **Barra inferior**: Inicio, Semana, micrófono, Pendientes, Tú (`BottomNav.tsx`, `navItems.ts`); ocultar el micrófono central en Inicio.

**P1 · Lo que hace que AORA sea distinto**

6. **Tema claro** con variables CSS, `lineStrong`, `scrim` y el ajuste `accentDim` (sección 14).
7. **Bloques de traslado** en `WeekGrid`/`DayColumn` con ícono del medio, "Google Maps" o "estimado", y estado `warn` si no alcanza.
8. **Carril de tiempo de máquina** y bloques de presencia en la semana y en el detalle de tarea (`TaskBlock.tsx`, `TaskDetail.tsx`).
9. **Franja de sueño** como bloque protegido en la semana; frase de sueño en el tablero.
10. **Semana en móvil**: tira de anillos + línea de tiempo del día con desliz.
11. **Ajustes reorganizados** (`/ajustes/*`): Lugares, Transporte, Ubicación (con el control de 3 opciones de "al llegar"), Notificaciones, Apariencia, Plan y uso de IA. Redirecciones desde `/perfil`, `/planes` y `/configurar-horario`.
12. **Pendientes con motivo** de "no cupo" y botón "Acomodar".

**P2 · Pulido y hábito**

13. **Repaso semanal** (`/repaso`): planeado contra hecho, sueño, lo que se movió.
14. **Notificaciones** con acciones (sección 10) y petición de permisos en contexto.
15. **Pantalla de Planes** con los precios y límites de `07-modelo-de-negocio.md` ($99, $899, estudiante $59) y la lista de funciones nueva (voz y calendarios en Gratis).
16. **Bordes de campos** con `lineStrong` en `Field.tsx`, `Toggle.tsx` y similares.
17. **Pantalla del sistema de diseño** con los dos temas lado a lado.

---

## 16. Notas para quien implemente

- **No escribir colores hexadecimales en componentes** (regla vigente del README). Todo sale de tokens.
- **No agregar colores nuevos** más allá de `lineStrong` y `scrim`. Traslado = borde punteado neutro; máquina = trama en `accent`; sueño = trama en `line`; sobrecarga = `warn`.
- **Tipografía:** Host Grotesk 400 y 500, cinco tamaños. Lo medido (porcentajes, horas, duraciones) va en Atkinson Hyperlegible Mono con la clase `measured`; nunca en títulos, etiquetas ni botones. El número grande del anillo de la semana va en `measured` a 36 px.
- **El anillo es la marca:** cualquier medida de carga (día, semana, sueño contra meta en Repaso) se dibuja con `CapacityRing` o una variante de la misma geometría, no con barras de otro estilo. Las barras quedan solo para el medidor de cuota y las noches del repaso.
- **Las cifras de la frase del tablero las calcula la app** (`capacity.ts`); la IA no interviene en Inicio.

---

## 17. Lo que quedó construido (29 de noviembre de 2026, noche)

Resumen de la implementación en la rama `noche-aoraa`. Donde se apartó de lo de arriba, se dice por qué.

### 17.1 Tema

- `src/index.css` define los tokens de la sección 14 como variables con canales RGB en `:root, [data-theme='dark']` y `[data-theme='light']`; `tailwind.config.js` los lee con `rgb(var(--token) / <alpha-value>)`, así que las opacidades (`bg-accent/90`) siguen funcionando. Tokens nuevos `lineStrong` y `scrim` (este con su propia opacidad por tema), `accentDim` oscuro en `#26233A`, sombras por tema.
- Preferencia `theme` (`sistema` por defecto, `claro`, `oscuro`) en el store, **versión 5** con migración que conserva todo. `src/lib/theme.ts` la aplica en `<html data-theme>` y en `theme-color`, y escucha el modo del sistema. Un script en línea de `index.html` la pone antes de pintar.
- Contraste medido con la fórmula de WCAG: todos los pares de la tabla 14.2 pasan en los dos temas; el único que no pasa sigue siendo `muted` sobre `accentDim` en oscuro (4.38:1), y no se usa.
- Bordes de campos e interruptores con `lineStrong`; modales, hojas y paleta con `bg-scrim`.

### 17.2 Navegación y rutas

- **Inicio se queda en `/hoy`** (y `/inicio` redirige ahí): así no se rompen los avisos ya enviados, el `start_url` del manifiesto ni los enlaces de los documentos.
- Barra inferior: Inicio · Semana · (micrófono) · Pendientes · Tú; el micrófono del centro se oculta en Inicio y abre la captura dictando. Barra lateral: Inicio, Semana, Pendientes, Repaso, Conexiones, Planes, Tú.
- Rutas nuevas: `/dia/:fecha`, `/repaso`, `/ajustes` y `/ajustes/{perfil,sueno,horario,preferencias,lugares,transporte,recursos,recordatorios,ubicacion,notificaciones,apariencia,plan,cuenta}`. `/perfil` redirige a `/ajustes`; `/configurar-horario` sigue siendo el paso del primer uso; `/planes` es la comparación de planes y `/ajustes/plan` el uso de IA.
- Espacio dicta en Inicio; la paleta suma Ajustes, Repaso, Lugares, dictar y cambiar el tema.

### 17.3 Pantallas

- **Inicio** (`HomeScreen`, `CaptureHero`, `WeekPulse`, `NextUpCard`): micrófono de 96 px con halo, caja «O escríbelo aquí…» que abre la hoja con el texto y lo acomoda al dar Enter, medidor de IA (`QuotaMeter`, `role="meter"`, solo Gratis en modo nube), tablero con el anillo de los próximos 7 días, frase principal (sobrecarga > sueño > no cupo > día apretado > vas bien, en `lib/weekInsights.ts`) y siete anillos que llevan a `/dia/:fecha`, «Lo que sigue» con «Sal a las…» y la lista de hoy plegada. **El tablero usa hoy y los 6 días siguientes**, no la semana de lunes a domingo: el domingo la semana calendario ya pasó.
- **Captura**: dictado con anillo que respira, vista previa en vivo con el intérprete local, aviso sin conexión, insignias, aclaraciones, sin cuota (Editar · A Pendientes · Ver Pro), «Así queda tu semana» con antes y después, tarjetas con lugar, presencia (arranque, recoger y tiempo de máquina), recurso y repetición, y «Deshacer» al guardar (quita las tareas y regresa el perfil).
- **Semana**: traslados punteados con medio, minutos y «Google Maps» o «estimado» (ámbar si no alcanzas), carril de máquina con trama y bloques sólidos de arrancar y recoger, franja de sueño y sombreado de restricciones del día (`lib/dayPlan.ts`). En móvil, tira de siete anillos y la línea del día elegido **a escala** (no lista), con deslizar para cambiar de día y mantener presionado medio segundo para mover; Alt + flechas sigue igual. «Reorganizar» abre el asistente plegado.
- **Ajustes**: índice agrupado (Tú · Moverte · App · Plan y datos) con resúmenes; en escritorio, índice a la izquierda. Lugares con paso a paso (casa, escuela o trabajo, gimnasio, cómo te mueves → calcular traslados), buscador con la función `places` en modo nube y solo nombre en local. «Al llegar» tiene **dos** opciones (Preguntarme · Completarla sola): el tipo `autoCompleteOnArrival` no tiene «No hacer nada»; en su lugar está «No preguntar otra vez aquí» por lugar.
- **Llegada y avisos**: tarjeta «Sí, ya · Todavía no · No preguntar otra vez aquí»; la app aplica `?accion=` (hecho, posponer-15, abrir…) de los avisos, con Deshacer.
- **Conexiones**: Calendarios · Escuela · Tareas · Próximamente, cada servicio una sola vez, glifos propios genéricos (no logotipos).
- **Planes**: Gratis, Pro y Pro estudiante con mensual o anual; el botón de pago queda desactivado con «Disponible pronto» hasta `VITE_BILLING_ENABLED=true`.
- **Tarea**: lugar, presencia, recurso, repetición nueva, pasos (`parentId`) y compartir por correo (en local avisa que se envía al iniciar sesión).
- **Repaso** (`/repaso`): hechas contra planeadas, horas por categoría, traslados, días sobrecargados, 7 noches y «Explícamelo» (IA `analyze_day` en modo nube; plantillas sin IA si no).

### 17.4 Pendiente

- La pantalla del sistema de diseño sigue sin ruta.
- La lista «¿Dónde es "Natación"?» al capturar tareas nuevas (docs/06 §2) y la sugerencia de lugares en Inicio.
- «Mover la siguiente» y «Cambiar transporte» dentro del bloque de traslado que no alcanza.
- Ajuste «preguntarme antes de usar IA» (§5.3) y horas de silencio configurables (§10).

---

## 18. Rewind de la semana (repaso con gráficas e historias para presumir)

Para que la persona pueda presumir lo productiva que fue su semana, como se presume el tiempo en pantalla. Todo sale de sus datos: tareas con `status: 'completada'`, `sleepLogs` y `profile.sleepTargetMin`. **No se inventa nada:** si una cifra no tiene datos, la pantalla lo dice.

**Lógica** (`src/lib/weekRewind.ts`, sin estado, con pruebas en `weekRewind.test.ts`). `weekRewind({ anchor, tasks, sleepLogs, sleepTargetMin })` devuelve, para la semana de lunes a domingo:

- **Cumplidas por día** y totales: agendadas, cumplidas, minutos de concentración (lo que la persona le dedicó a lo que terminó; en las desatendidas, solo arrancar y retirar, igual que `personMinutes`).
- **Horas por categoría**, planeadas y cumplidas.
- **Favorito:** la actividad que se repitió (misma tarea, sin importar mayúsculas ni acentos: «Programar» ×3); si ninguna se repitió, la categoría con más tiempo cumplido.
- **Mejor día:** el de más tareas cumplidas; en empate, el de más minutos.
- **Sueño:** una noche cuenta como bien dormida si llega a la meta con 30 min de tolerancia. Veredicto: sin datos, bien, casi (hasta dos noches cortas) o corto. Si registró menos de siete noches, dice «todas las noches que registraste», no «toda la semana».
- **Semana anterior:** solo si tuvo algo agendado; si no, no hay comparación.
- **Frase de cierre:** escogida por las cifras, nunca al azar, para que sea la misma al volver.

**Repaso** (`/repaso`). Arriba, la franja del Rewind con el aro y «Ver Rewind» (sin tareas cumplidas, explica cuándo aparece). Luego las tres cifras en una superficie partida por líneas finas y cuatro gráficas: cumplidas por día (barra cumplida en acento sobre la agendada en neutro), horas por categoría (las mismas dos capas), sueño contra la meta (la meta es una línea fina a su altura; las noches cortas van en `warn`) y una tabla contra la semana pasada (pasada, esta y cambio). Cada gráfica tiene su estado vacío. Las cifras van en la letra de lo medido (`measured`). Las barras se hacen con cajas, sin biblioteca.

**Historias** (`src/components/rewind/WeekRewind.tsx`, se abre con `?rewind=1` en la dirección). Pantalla completa, una cifra por pantalla: así fue tu semana, actividades cumplidas, lo que más hiciste, tu mejor día, horas de concentración, tu sueño, la frase de cierre (la única con fondo de acento) y la tarjeta para compartir. El motivo es **el aro de la marca**: la cifra va dentro del aro, que se llena con lo cumplido contra lo planeado; en el sueño, siete aros chicos, uno por noche. Se avanza tocando: el tercio izquierdo regresa y el resto avanza; con teclado, flechas y Esc. No avanzan solas. Arriba, un tramo por pantalla.

**Movimiento.** framer-motion: cada pantalla entra deslizándose 24 px y sus partes suben en cascada; el aro dibuja su arco y la cifra cuenta desde cero. Con `prefers-reduced-motion`, todo se funde sin desplazamiento, el aro aparece lleno y la cifra ya está escrita.

**Tarjeta para compartir** (`src/components/rewind/shareCard.ts`). Una imagen PNG de 1080 × 1920 (tamaño de historia) dibujada en canvas con los tokens del tema activo (claro u oscuro, con el acento del estilo elegido) y las dos letras de la app: el logo, «Mi semana», el aro con las actividades cumplidas, cuatro cifras (concentración, mejor día, lo que más hice, noches bien dormidas) y la frase de cierre. «Compartir» usa Web Share con el archivo cuando el navegador puede (celulares); si no, la descarga. «Descargar» siempre la guarda.

---

## 19. Calendario (antes «Semana»)

La pantalla que se llamaba «Semana» ahora es **Calendario** y tiene tres vistas. En la barra inferior, la lateral y el título de arriba dice «Calendario»; en la barra lateral, «Repaso» pasó a ser «Repaso semanal».

**Rutas.** Sigue en `/semana`: ahí llevan los comandos de voz de Aura (`lib/voice/commands.ts`), la tecla `W` y la paleta. `/calendario` es un alias que redirige a `/semana` y conserva la dirección. La vista y la fecha viven en la dirección: `?vista=dia|mes` (sin `vista`, la semana) y `?fecha=AAAA-MM-DD`. Sin `fecha`, Día y Mes abren en hoy y Semana en la semana de hoy, salvo los domingos: ese día la semana ya se va y lo que se acaba de acomodar empieza el lunes, así que abre la semana que sigue (así llegan «Ver semana» de Inicio y «muéstrame mi semana» de Aura). «Hoy» escribe la fecha en la dirección, así que siempre regresa a la semana de hoy. Cambiar de vista sin fecha elegida deja que cada vista abra en su día de siempre. Así un enlace abre justo esa vista y «Atrás» regresa del día al mes. Cambiar de vista o abrir un día deja historial; anterior, siguiente y «Hoy» lo reemplazan para no llenarlo.

**Encabezado.** Sin frases debajo del título. En una línea: anterior, «Hoy», siguiente y el periodo como título (`h2`, se anuncia al cambiar). En otra, el control segmentado Día · Semana · Mes (`ui/Segmented.tsx`, flechas del teclado) y «Reorganizar». Desde 1280 px todo va en una sola fila. El periodo se escribe:

- Día: «Miércoles 18 de noviembre».
- Semana: «23 – 29 de noviembre»; si cruza de mes, «30 nov – 6 dic».
- Mes: «Noviembre 2026».
- El año solo aparece en día y semana cuando no es el de hoy.

```
Celular, vista Mes
┌──────────────────────────────────────┐
│ Noviembre 2026       ‹   Hoy   ›     │
│ [ Día | Semana | Mes ] ✦ Reorganizar │
│  L    M    M    J    V    S    D     │
│  16   17   18   19   20   21   22    │
│  ○   (1)  (1)   ○    ○    ○    ○     │
└──────────────────────────────────────┘
(1) = aro de carga con el número de tareas dentro
```

**Día** (`components/calendar/DayDetail.tsx`, el mismo que usa `/dia/:fecha`). La tarjeta con el aro de carga, el estado del día y sus cifras (tareas, traslados, libres) separadas por líneas finas, no por puntos medios. Debajo, la línea de tiempo (se mueven bloques igual que en Semana) y la lista. Anterior y siguiente cambian de día; en celular también se desliza a los lados.

**Semana.** La de siempre (§6): en escritorio, la cuadrícula de siete columnas; tocar el encabezado de un día abre su vista Día. En celular, la tira de siete aros y la línea del día elegido; «Ver el día» abre la vista Día.

**Mes** (`components/calendar/MonthGrid.tsx`). Cuadrícula de lunes a domingo con las semanas que toca el mes (de 4 a 6 filas). Cada día lleva su aro de carga (`CapacityRing`) y cuántas tareas tiene:

- **Escritorio:** aro mediano con el porcentaje dentro y «3 tareas» abajo. Si el día está sobrecargado, el aro va en `warn` y dice «Sobrecargado».
- **Celular:** aro chico con el número de tareas dentro.
- **Días vacíos:** sin tareas ni carga, solo la pista del aro, sin «0 %» ni «Sin tareas». Así se ven de un vistazo los días que sí tienen algo.
- **Días de otro mes:** sin fondo y a media opacidad.
- **Hoy:** su número en un círculo de acento. El día elegido lleva borde de acento.
- Tocar un día abre su vista Día. Con el teclado, las flechas se mueven entre días (arriba y abajo, una semana) y Enter abre el día. Una leyenda corta abajo explica el aro y el número.

Todas las cifras (porcentajes, número de tareas, días, duraciones) van en la letra de lo medido (`measured`).

**Movimiento.** Al cambiar de periodo, lo nuevo entra deslizándose 16 px desde el lado hacia el que avanzaste y se funde (220 ms, `ease-out`). Al cambiar de vista solo se funde. No hay animación de salida, así que avanzar rápido nunca espera. Con `prefers-reduced-motion`, solo se funde (120 ms), sin desplazamiento, y el aro aparece ya lleno.
