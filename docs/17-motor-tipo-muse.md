# 17. Un motor como el de Muse para Aura (30 nov 2026)

El dueño quiere que Aura funcione como **Muse** (el agente personal de Meta, lanzado el 8 de septiembre de 2026): que recuerde, que dé seguimiento y que actúe sola. Pero con lo que Muse no tiene: un calendario que cuide tu sueño, calcule tus tiempos y acomode tu semana sin que lo pidas.

## 1. Cómo funciona Muse (lo que se sabe)

Fuentes: los anuncios de Meta (EE. UU. y Reino Unido), una investigación de TIME y reseñas de Eesel, Vellum y Built In. Eesel y Vellum venden productos que compiten; lo técnico de Vellum es su lectura de los materiales de Meta.

| Pieza | Qué hace Muse |
|---|---|
| **Memoria** | "Recuerda lo que importa": lo que dijiste una sola vez. La guarda como archivos de texto (markdown) y registros de sesión que la persona puede abrir. Se le dice "recuerda…" u "olvida…". |
| **Repaso continuo** | Según TIME, actualiza cada hora lo que sabe de ti y analiza cada noche las conversaciones del día. Así infiere metas que no dijiste y cómo te gusta que te hablen ("responde mejor a recordatorios cortos después de las 10 p. m."). |
| **Retoma donde se quedó** | Mantiene la plática entre sesiones y comparte la memoria entre la app y WhatsApp. Tiene "pláticas aparte" para separar temas. |
| **Proactividad** | Sugiere cosas sin que se las pidas, con un "listón alto". La persona puede apagarlas, bajarlas o subirlas. |
| **Trabajo de fondo** | Sigue trabajando con la app cerrada y vuelve cuando algo cambia o necesita tu aprobación. Corre tareas programadas. |
| **Metas** | A una meta le arma un plan y "avanza el trabajo sola". Hace tableros que mantiene al día ("Spaces"): rastreadores, itinerarios, guías de estudio. |
| **Control** | Pide permiso antes de lo importante (mandar un correo, comprar). Lleva un registro completo de lo que hizo y de lo que planea hacer. |
| **Motor** | Su propio modelo (Muse Spark) en una computadora virtual por persona, con navegador, subagentes y un guardián (Sentinel) que aprueba cada salida a internet. |

**Lo que Muse no tiene:**
- No tiene calendario propio; se conecta al tuyo.
- Ninguna fuente menciona que estime tiempos, planee tu día o proteja tu sueño.

Ahí está la ventaja de AORA.

**Lo que no hay que copiar** (TIME):
- Arma expedientes de personas que no usan la app.
- Al "olvidar", no avisa que el mensaje original sigue ahí.
- Le dice "no eres un chatbot".
- Comparte aprendizajes entre usuarios.

## 2. Lo que AORA ya tiene de Muse

- Memoria de notas con "recuerda" y "olvida", visible y editable (docs/09 §4.4b). Es mejor que Muse: hay pantalla para verla y borrarla.
- Plática reciente: 30 minutos, 8 turnos.
- Aprende tus tiempos reales.
- Protege tu sueño, calcula carga y avisa saturación.
- Pide confirmar en la hoja de captura y deja deshacer.

## 3. Lo que falta para tener "el mismo motor"

1. **Plática continua con resumen.**
   - Hoy lo que pasa de 30 minutos se pierde.
   - Al salir de la ventana, Haiku resume lo importante en un "resumen de la plática" de 600 caracteres como máximo, que siempre viaja.
   - Así retoma donde se quedó sin que el contexto crezca.
2. **Repaso nocturno** (como el análisis nocturno de Muse). Una función programada en la madrugada, una llamada de Haiku por persona activa (unos US$0.001), revisa el día y:
   - junta notas repetidas;
   - detecta patrones ("los viernes pospones el gimnasio");
   - propone metas que se notan ("estás preparando el examen de cálculo");
   - deja el plan del día siguiente.

   Lo que infiere se marca como "Aura lo notó" y se puede borrar como cualquier nota.
3. **Metas que avanzan solas** (como Spaces):
   - "Quiero aprobar cálculo" o "quiero ir al gym 3 veces por semana" se vuelve una meta con plan: sesiones repartidas, revisión semanal y ajuste cuando fallas.
   - Va en una pantalla de Metas con su avance.
4. **Avisos proactivos con nivel** (apagado / poco / normal / mucho):
   - "Ya son las 7 y no empezaste el ensayo, ¿lo paso a mañana?"
   - "¿Terminaste el dentista?"
   - "Mañana no te cabe todo, ¿muevo X?"

   Llegan por push (ya hay llaves VAPID) a la hora en que más respondes, que Aura aprende. Con un listón alto: pocos y útiles.
5. **Trabajo de fondo y aprobaciones.**
   - Cuando algo cambia (un evento nuevo en Google Calendar, una tarea que se alargó), Aura vuelve a acomodar y te pide aprobar con un toque.
   - Un registro de "Lo que hizo Aura" (y lo que planea) con deshacer.

**Lo que no conviene hacer:**
- Navegar la web ni comprar por la persona, como hace Muse con su computadora virtual. Cuesta, es riesgoso y no es de lo que trata AORA.
- Tampoco WhatsApp por ahora.

## 3b. Fase A, hecha (30 nov 2026)

- **Plática continua:** lo que sale de la ventana de 30 min / 8 turnos queda en `aoraa-conversacion-por-resumir` (máximo 12 turnos). En la siguiente llamada a Aura va en `<por_resumir>` junto con el `<resumen>` actual, y Haiku devuelve `summary`: el resumen actualizado (600 caracteres como máximo). Así no hay llamada extra y el contexto nunca crece. El resumen viaja con la cuenta (`preferences.aura_summary`, migración `3000`) y se ve y borra en Ajustes ("Lo que platicaron").
- **Repaso nocturno:** la función `aura-repaso` corre por pg_cron cada 20 minutos de 2:00 a 5:40 (Ciudad de México), con hasta 40 personas por vuelta y una vez por persona por noche (`preferences.aura_reviewed_at`).
  - Entran solo quienes tuvieron actividad en las últimas 24 h y dejan aprender a Aura. Los menores de edad no entran.
  - Haiku recibe la memoria, el resumen, las tareas de dos semanas atrás a una adelante (hechas, no hechas y por venir) y los tiempos medidos.
  - Junta notas repetidas, corrige y agrega como máximo 3 cosas que se notan: patrones y metas (tipos nuevos `patron` y `meta`), marcadas `source: 'notado'` ("Aura lo notó en su repaso").
  - Cuenta en la bolsa diaria de Aura y en el tope de costo.
  - La app trae lo nuevo al volver a abrirse (`refreshMemoryFromServer`, como mucho cada 3 h) antes de mandar sus cambios.

## 3c. Fase B, hecha (30 nov 2026): metas que avanzan solas

- **Qué es una meta** (`Goal` en `src/lib/types.ts`, lógica en `src/lib/goals.ts`):
  - Un **hábito** ("gimnasio 3 veces por semana", "leer 20 minutos diario", "correr los martes y jueves").
  - O un **proyecto** con fecha y, si se dijo, tiempo total ("aprobar cálculo para el 12 de diciembre, 10 horas en total").
  - `parseGoal` entiende el ritmo, los minutos, los días, el total y la fecha (la fecha con el intérprete de siempre), y conserva los acentos.
- **El motor** (`src/lib/goalEngine.ts`, `useGoalEngine` en `AppShell`), sin IA, una vez al día al abrir la app (4 s después, para que llegue lo del servidor):
  - Cuenta las sesiones de la semana (lunes a domingo): hechas y agendadas. Las que se pasaron sin hacerse no cuentan.
  - Acomoda las que faltan en días distintos, repartidas, en tus huecos (`planCaptured`: sin chocar, respetando el sueño). Cada una con fecha límite ese mismo día.
  - El fin de semana ya acomoda la semana siguiente.
  - Un proyecto con total sube el ritmo si va atrasado (`weeklyTarget`).
  - La meta se marca **cumplida** sola al completar el total o pasar la fecha.
  - Si agendó algo, Aura lo dice en una línea.
- **Cómo se crea:**
  - Por voz: "quiero ir al gym 3 veces por semana", "mi meta es…", "meta: …", "me propongo…", "quiero aprobar…", "quiero aprender…" (`GOAL_START`, o `GOAL_WANT` con un ritmo).
  - Con Haiku: la orden "meta: …".
  - En la pantalla **Metas** (`/metas`, con vista previa de cómo queda).
  - Desde una nota "meta" del repaso nocturno ("Hacerla meta").
  - "¿Cómo voy con mis metas?" contesta el avance y abre Metas. Todo se puede deshacer.
- **Dónde se ve:**
  - Inicio → "Tus metas" (avance de la semana con barra).
  - Metas: avance, próximas sesiones, pausar o reanudar, borrar. Al borrar se quitan las sesiones que aún no pasan.
  - Ajustes → Tú → Metas.
  - La barra lateral en escritorio.
- **Haiku las conoce:** Aura recibe "Meta: … · Esta semana: 1 de 3" y el repaso nocturno no las anota repetidas.
- **Nube:** `preferences.goals` y `tasks.goal_id` (migración `4000`).

## 3d. Fase C, hecha (30 nov 2026): avisos, propuestas y "Lo que hizo Aura"

- **Avisos por su cuenta** (`src/lib/nudges.ts`), sin IA. Salen por el mismo camino que los recordatorios: locales con la app abierta y push desde el servidor con la app cerrada (`notifications`; tipos nuevos en la migración `5000`, sin tarea con `task_id` nulo y `dedupe_key` `aura:…`):
  - `seguimiento`: 10 min después de que termina una tarea sin marcar: "¿Hiciste…?", con los botones "Ya lo hice" y "Reacomódala" (al primer hueco libre desde ahora; `nextSlotFor`).
  - `empezar`: solo en "mucho", para lo de 45 min o más.
  - `sobrecarga_manana`: a las 20:00 (o una hora antes de dormir) si mañana no cabe todo.
  - `meta`: en la mañana, si ya no alcanza ni con una sesión por día.
- **Nivel** (`profile.auraNudges`, en `notification_settings.aura_nudges`): apagado, poco (2 al día), normal (4) o mucho (8). Los más importantes van primero. Nunca en horas de sueño: lo que caería ahí se pasa a 30 min después de despertar. Por voz: "avísame menos / más", "no me avises".
- **Propuestas cuando algo cambia** (`src/lib/proposals.ts`, `ProposalsCard` en Inicio y en Aura). Nada se mueve sin aprobar:
  - Una tarea que quedó encima de algo fijo (un evento nuevo del calendario, un bloque fijo, el sueño u otra tarea) se propone en el primer hueco de ese día.
  - Lo que quedó sin hacer en los últimos 3 días se propone desde ahora.
  - Las sesiones de metas no entran.
  - Se aprueba una o todas (con Deshacer) o se descarta ("No, déjala"; no vuelve a salir).
- **"Lo que hizo Aura"** (`useActivityStore`, `aoraa-actividad`, en el dispositivo, 150 entradas de 30 días). Se anota:
  - lo que cambió por voz;
  - lo que aprendió;
  - lo que agendó de las metas;
  - lo que notó en el repaso nocturno;
  - lo que aprobaste;
  - lo que se hizo desde un aviso.
- **Pantalla Aura** (`/aura`): el nivel de avisos, las propuestas, "Lo que planea" (los avisos de las próximas horas, la revisión diaria de metas y el repaso de la madrugada) y "Lo que hizo", por día. "¿Qué hiciste?" la abre.

## 3e. Haiku revisa todo lo que cambia tareas (1 dic 2026)

Como Muse, un modelo revisa cada orden: las reglas entienden rápido, pero les cuesta darle coherencia a las tareas (un caso real fue "agrega una tarea que sea checar…", que se guardó como "Sea checar…").

- **Tareas nuevas.** Se ven al instante con lo de las reglas y Haiku (`interpret`) las corrige en la hoja.
- **Órdenes que cambian tareas.** Van a Haiku (`aura`), que las devuelve con el título exacto de la agenda.
- **Sin IA,** las reglas de siempre, sin avisos.
- **Costo con el uso real medido:** ~US$0.0005 por tarea y ~US$0.0003 por orden. Con 20 comandos al día son ~US$0.30 al mes por persona.

Ver docs/04 §2.

## 4. Orden propuesto

| Fase | Qué | Costo aprox. por persona activa |
|---|---|---|
| A | Plática continua con resumen + repaso nocturno de memoria | ~US$0.03 al mes |
| B | Metas que avanzan solas | ~US$0.01 al mes (casi todo sin IA) |
| C | Avisos proactivos con nivel + trabajo de fondo + registro "Lo que hizo Aura" | ~US$0.02 al mes (reglas; Haiku solo para redactar) |

## Fuentes

- Meta, "Introducing Muse" (sept. 2026): https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/
- Meta, Muse en el Reino Unido (nov. 2026): https://about.fb.com/news/2026/11/introducing-muse-in-the-uk-a-personal-ai-agent-you-control/
- TIME, "Meta's Muse AI Agent Is Building a Dossier On You" (oct. 2026): https://time.com/article/2026/10/06/meta-muse-ai-agent-privacy/
- Eesel, reseña de Meta Muse: https://www.eesel.ai/blog/meta-muse-agent-review
- Vellum, análisis de Muse: https://www.vellum.ai/blog/official-muse-breakdown
- Built In, "What Is Meta Muse?": https://builtin.com/articles/meta-muse
