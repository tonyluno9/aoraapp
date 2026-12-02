# 19. Presets: lo que Aura ya sabe de cada compromiso (1 dic 2026)

Un **preset** es una conversación que Aura ya trae aprendida para un compromiso común: cuando dices "quiero empezar a ir al gimnasio", no anota una tarea suelta, sino que hace las preguntas que importan, aplica lo que dicen los estudios y arma una meta que avanza sola (docs/17 §3.3). Las preguntas y los consejos están **grabados con la voz de Aura**, así que funciona sin IA y sin gastar cuota: parece muy inteligente, pero solo sabe lo que le enseñamos aquí.

Cómo funciona cada uno:

1. **Se reconoce** por la frase ("quiero empezar a…", "voy a retomar…", "me inscribí a…").
2. **Lo que ya dijiste no se pregunta** ("a las 7", "hipertrofia", "3 días").
3. **Pregunta lo que falta**, una cosa a la vez, con opciones para tocar o decir.
4. **Arma la meta** con sesiones que llevan su nombre y su detalle en la descripción ("Gimnasio · Pierna: cuádriceps, femoral…"), a una hora que respeta tu sueño y tu agenda.
5. **Cierra con un consejo** de los estudios.

El código vive en `src/lib/presets.ts`; las frases, en `src/lib/voice/frases.json` (ids `gym-*`).

## Catálogo de situaciones

Estado: ✅ hecho · ⏳ siguiente · 💡 idea.

| Situación | Estado | Frases que lo activan | Qué pregunta Aura | Qué arma y qué reglas aplica |
|---|---|---|---|---|
| **Gimnasio** | ✅ | "quiero empezar a ir al gimnasio", "voy a retomar el gym", "me inscribí al gimnasio", "quiero ir al gym" | ¿A qué hora? · ¿En qué vas a ir? · ¿Qué vas a entrenar (normal, hipertrofia, fuerza, cardio)? · ¿Cuántos días? | Rutina por tipo (abajo). Termina 3 h antes de dormir si es pesado (2 h si no); al recomendar hora, 2 h después de comer |
| Correr | ✅ | "quiero empezar a correr", "me quiero preparar para un 5K / 10K / medio maratón" | ¿Para una carrera o por salud? · ¿Qué distancia y para cuándo? · ¿Dónde corres? · ¿A qué hora? | 3 días, uno largo el fin de semana; subir el volumen poco a poco; no dos días fuertes seguidos |
| Fútbol (o básquet, vóley) | ✅ | "quiero empezar a jugar fútbol", "me metí a una liga" | ¿Tienes equipo y partidos con horario fijo? · ¿Entrenas aparte? | Partidos como bloques fijos semanales; si no hay liga, 2 días de juego/cascarita; ejercicio intenso (2 h antes de dormir) |
| Natación | 💡 | "quiero aprender a nadar", "voy a empezar natación" | ¿Clases o nado libre? · ¿Horario de la alberca? | Horario de la alberca como ventana (recurso con horario) |
| Bici | 💡 | "quiero empezar a andar en bici", "spinning" | ¿Ruta o clase? · ¿A qué hora? | Ruta: preferir luz de día; spinning: como clase fija |
| Yoga, pilates, caminar | 💡 | "quiero hacer yoga", "quiero caminar diario" | ¿En casa o en clase? · ¿A qué hora? | Ejercicio suave (1 h antes de dormir); se puede en la noche |
| Box, artes marciales | 💡 | "me metí a box", "quiero aprender jiu-jitsu" | ¿Horario de las clases? | Clases fijas; intenso (2–3 h antes de dormir) |
| Escuela / universidad | ✅ | "entré a la uni", "empiezo semestre", "cambié de horario de clases" | ¿Tienes tu horario? (foto o dictado) · ¿En qué vas? · ¿Cuántas horas de tarea al día? | Bloques fijos de clase con traslado; tiempo de estudio repartido en la semana (repasar en varios días rinde más) |
| Clases de inglés / idiomas | ✅ | "quiero aprender inglés", "me inscribí a clases de francés" | ¿Clases con horario o por tu cuenta (app, curso)? · ¿Cuántos minutos al día? | Clases fijas + práctica diaria corta (15–30 min); misma hora cada día para la constancia |
| Estudiar para un examen | 💡 | "tengo examen de admisión en marzo", "quiero pasar el TOEFL" | ¿Fecha? · ¿Cuántas horas crees que necesitas? | Proyecto con fecha y tiempo total (docs/17): sesiones repartidas, más ritmo si se atrasa |
| Curso en línea / programar | 💡 | "quiero aprender a programar", "voy a tomar un curso de Excel" | ¿Cuántas horas por semana? · ¿Tiene fecha? | Sesiones de 45–90 min; trabajo mental termina 2 h antes de dormir |
| Leer | 💡 | "quiero leer más", "quiero leer un libro al mes" | ¿Cuántos libros o minutos? · ¿Cuándo te gusta leer? | Hábito diario corto; en la noche está bien (relaja) |
| Instrumento musical | 💡 | "quiero aprender guitarra" | ¿Clases o solo? · ¿Cuántos minutos al día? | Práctica diaria corta, misma hora |
| Meditar | 💡 | "quiero empezar a meditar" | ¿En la mañana o en la noche? · ¿Cuántos minutos? | 10 min diarios; en la noche ayuda a dormir |
| Dormir mejor | 💡 | "quiero dormir mejor", "me quiero dormir más temprano" | ¿A qué hora te quieres dormir y despertar? | Hora fija de dormir; corta café 9 h antes y pantallas/trabajo pesado 2 h antes (docs/18) |
| Comer mejor / cocinar | 💡 | "quiero comer más sano", "quiero cocinar mis comidas" | ¿Cocinas diario o preparas para la semana? | Bloque de "meal prep" el domingo; cena 3 h antes de dormir |
| Trabajo / proyecto propio / negocio | 💡 | "quiero empezar mi negocio", "quiero avanzar mi proyecto" | ¿Cuántas horas por semana? · ¿Fecha? | Bloques de enfoque (90 min) en tu mejor hora |
| Casa (limpieza, súper) | 💡 | "quiero tener la casa en orden" | ¿Qué días? | Tareas semanales cortas repartidas |

## Comidas (lo que Aura necesita saber antes)

AORA no puede recomendar a qué hora entrenar sin saber a qué hora comes. Por eso:

- **En la bienvenida** hay un paso "¿A qué hora comes?": cuántas comidas haces (1 a 5) y a qué hora, con horas sugeridas según tu sueño (desayuno media hora después de levantarte, cena 3 h antes de dormir).
- **Si ya tenías cuenta**, el gimnasio te pregunta "¿a qué hora comes normalmente?" antes de recomendarte la hora (solo si no la sabe y no le diste tú la hora).
- **En Ajustes → Horario → Tus comidas** las cambias cuando quieras.

Se guardan como bloques fijos de todos los días ("Desayuno", "Comida", "Cena", "Colación"): se ven en el calendario, el motor no te pone nada encima y el recomendador deja 2 h después de comer (o acomoda el entrenamiento antes de la comida si después no cabe, y lo dice). Código: `src/lib/meals.ts`.

## Gimnasio (hecho)

### La conversación

1. **Tú:** "Quiero empezar a ir al gimnasio."
2. **Aura (grabada):** "¡Qué buena decisión! ¿A qué hora te gustaría ir? Te recomiendo ir unas dos horas después de comer, y terminar al menos tres horas antes de dormir si vas a entrenar pesado."
   Opciones: **Recomiéndame** · **En la mañana** · **En la tarde** · **En la noche**, o dices la hora ("a las 7").
3. **Aura:** "¿En qué vas a ir al gimnasio?" (si no lo sabe; si no tienes gimnasio guardado, lo agrega a tus lugares sin dirección).
4. **Aura:** "¿Qué vas a entrenar? ¿Algo normal, hipertrofia para ganar músculo, fuerza o cardio?"
5. **Aura:** la recomendación de días según el tipo ("Para hipertrofia te recomiendo cuatro días…"). ¿Te lo dejo así? · 2, 3, 4 o 5 días, o los días que digas ("lunes, miércoles y viernes").
6. **Aura:** crea la meta, agenda las sesiones de esta semana, guarda en qué vas y cuánto tardas (Maps, una vez), y cierra con el consejo del tipo de entrenamiento.

Las opciones no se quitan solas mientras piensas (duran 3 minutos o hasta que contestes o digas "cancela"), y lo que Aura oye de su propia voz por la bocina no cuenta como respuesta. Si contestas algo que no entiende, vuelve a preguntar en vez de anotarlo como tarea. La hora que tú dices se respeta aunque caiga fuera de tu horario libre (sin encimarse con otra tarea). Si la hora que diste termina muy cerca de tu hora de dormir, Aura la respeta pero avisa ("Ojo: a esa hora terminas muy cerca de tu hora de dormir…").

### Qué rutina arma

| Tipo | Días | Sesión | Sesiones (nombre · descripción) | Por qué |
|---|---|---|---|---|
| Normal | 3 | 60 min | Cuerpo completo: un ejercicio por grupo grande + algo de cardio, 2–3 series de 8–12 | La OMS pide fuerza 2 días o más por semana y 150–300 min de actividad moderada |
| Hipertrofia | 4 | 75 min | Torso / Pierna alternados: 3–4 series de 6–12 cerca del fallo, descanso 1–3 min | Entrenar cada músculo 2 veces por semana da más crecimiento que 1; 10 series o más por músculo a la semana |
| Fuerza | 3 | 75 min | Fuerza A / Fuerza B (sentadilla, banca, remo / peso muerto, militar, dominadas): 3–5 series de 3–6, descanso 2–5 min | Cargas altas y pocas repeticiones; 48 h de descanso entre sesiones del mismo músculo |
| Cardio | 4 | 45 min | Cardio continuo / Intervalos | 150–300 min moderados o 75–150 vigorosos por semana |

### Reglas que aplica

- **Pesado (hipertrofia, fuerza, intervalos, pesas, crossfit): termina 3 h antes de dormir.** Los estudios solo ven efecto en el sueño cuando el ejercicio intenso termina a menos de 1–2 h de dormir; AORA deja 3 h por margen, como pediste. Lo normal y el cardio continuo: 2 h.
- **Al recomendar la hora, 2 h después de comer** (tareas como "Comer", "Comida", "Almuerzo"): entrenar con la comida pesada aún en digestión incomoda; con 2–3 h ya no.
- **Mejor por la tarde, pero sin forzarlo:** el rendimiento sube por la tarde, aunque a largo plazo mañana y tarde dan resultados parecidos (docs/18).
- **Misma hora cada día** para que se vuelva rutina; los días se reparten en la semana (no dos de fuerza seguidos si se puede).

### Fuentes

- OMS, *Guidelines on physical activity and sedentary behaviour* (2020): 150–300 min moderados o 75–150 vigorosos, y fuerza 2 días o más por semana.
- Schoenfeld, Ogborn y Krieger, *Sports Medicine* 2016: entrenar cada músculo 2 veces por semana supera a 1 vez para hipertrofia.
- Schoenfeld, Ogborn y Krieger, *Journal of Sports Sciences* 2017: relación dosis-respuesta; 10 series o más por músculo a la semana.
- ACSM, *Progression models in resistance training* (2009): fuerza con cargas altas (1–6 repeticiones), descansos de 2–5 min, 48 h entre sesiones del mismo grupo.
- Stutz et al., *Sports Medicine* 2019; Frimpong et al., *Sleep Medicine Reviews* 2021: ejercicio en la noche y sueño.
- ISSN, *Position stand: nutrient timing* (2017): comida completa 2–4 h antes de entrenar.

### Límites

- No es un entrenador personal ni da indicaciones médicas: son rutinas generales para personas sanas. Si tienes una lesión o condición, pregúntale a un profesional.
- Los ejercicios de cada sesión son una guía en la descripción; tú los cambias tocando la tarea.

## Correr, fútbol, idiomas y escuela (hechos, `src/lib/presetCatalog.ts`)

Misma conversación que el gimnasio, con frases grabadas (`correr-*`, `futbol-*`, `idioma-*`, `escuela-*`):

| Preset | Pregunta | Variantes (días · duración) | Sesiones |
|---|---|---|---|
| Correr | ¿Para qué? → hora → días | Salud (3 · 30 min) · 5K (3 · 40) · 10K (4 · 45) · Medio maratón (4 · 50) | Suave / Intervalos o Tempo / Largo (el sábado, más largo). Casi todo suave y un día fuerte |
| Fútbol | ¿Liga, cascaritas o técnica? → hora → días | Liga (2: partido + entrenamiento) · Cascaritas (2 · 90) · Técnica (3 · 60) | Partido / Entrenamiento, Cascarita, Técnica / Resistencia |
| Idioma | ¿Clases, por tu cuenta o las dos? → hora → días | Clases (2 · 90) · Por mi cuenta (6 · 20, casi diario) · Las dos (5) | Clase de inglés / Inglés · Práctica (reconoce inglés, francés, alemán…) |
| Escuela | ¿Ya tienes tu horario? (foto → Ajustes → Horario) → ¿cuánto estudiar? → en qué vas | 1, 2 o 3 h de lunes a viernes, después de clases | Estudiar · Repaso / Bloque largo (50 min + 10 de descanso) |

Reglas: el ejercicio termina 2 h antes de dormir y, al recomendar, 2 h después de comer; lo de estudio, 2 h antes de dormir. Las sesiones van primero en los días que convienen (el largo de correr el sábado) y a la hora recomendada o lo más cerca, no a primera hora.

