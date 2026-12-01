# 18. Lo que dice la ciencia: reglas de AORA para dormir bien (1 dic 2026)

AORA acomoda tu semana siguiendo lo que dicen los estudios, sin llamar a la IA. Las reglas viven en `src/lib/science.ts` y funcionan así:

- **Al acomodar sola** una tarea (captura, metas, propuestas, "muévela al jueves" sin hora), el motor (`scheduler.ts` → `windDownStart`, y `findSlot`) la termina con tiempo antes de dormir según su tipo.
- **Si tú pones la hora** y va en contra, se respeta, pero AORA te avisa: "Ojo: … Lo ideal es que termine antes de las 21:00." El aviso sale en la revisión de la captura y al mover por voz.
- **El recomendador** ("recomiéndame una hora para ir al gimnasio", `src/lib/recommend.ts`) busca la mejor hora de tu semana con estas reglas y tu agenda.
- **Haiku** recibe las mismas reglas en sus instrucciones, para que sus consejos no las contradigan.

## Reglas

| Actividad (se reconoce por el título) | Debe terminar antes de dormir | Qué hace AORA | Por qué | Fuente |
|---|---|---|---|---|
| Ejercicio pesado (pesas, hipertrofia, fuerza, pierna, torso, intervalos, HIIT, crossfit) | 3 h | Lo acomoda respetándolo (margen de AORA, docs/19) | Los estudios ven efecto a menos de 1–2 h; 3 h deja margen para lo más pesado | [Stutz et al. 2019](https://pubmed.ncbi.nlm.nih.gov/30374942/), [Frimpong et al. 2021](https://pubmed.ncbi.nlm.nih.gov/34416428/) |
| Ejercicio intenso (gym, correr, fútbol…) | 2 h | Lo acomoda respetándolo; al recomendar, prefiere ~17:30 | Terminar menos de 1–2 h antes de dormir puede retrasar el sueño; 2–4 h antes no lo afecta | [Frimpong et al. 2021](https://pubmed.ncbi.nlm.nih.gov/34416428/), [Stutz et al. 2019](https://pubmed.ncbi.nlm.nih.gov/30374942/) |
| Ejercicio suave (caminar, yoga, estiramientos) | 1 h | Lo acomoda respetándolo | El moderado en la noche no daña el sueño e incluso aumenta el sueño profundo | [Stutz et al. 2019](https://pubmed.ncbi.nlm.nih.gov/30374942/), [metaanálisis en red 2022](https://pubmed.ncbi.nlm.nih.gov/36540196/) |
| Cena | 3 h | Lo acomoda respetándolo | Menos reflujo y menos interrupciones del sueño | [Sleep Foundation](https://www.sleepfoundation.org/physical-health/sleep-and-overeating), [Mayo Clinic](https://newsnetwork.mayoclinic.org/discussion/mayo-clinic-minute-timing-snacks-to-avoid-heartburn/), [UPMC](https://www.upmc.com/healthbeat/sleep-health/eating-before-bed) |
| Café, mate, té negro o verde | 9 h | Lo acomoda respetándolo | El café quita ~45 min de sueño; tomarlo al menos 8.8 h antes de dormir | [Gardiner et al. 2023](https://www.pubmed.gov/36870101/) |
| Preentreno o bebida energética | 13 h | Lo acomoda respetándolo | Mucha más cafeína: al menos 13.2 h antes | [Gardiner et al. 2023](https://www.pubmed.gov/36870101/) |
| Alcohol (chelas, copas, antro…) | 3 h | **Solo avisa** (los planes sociales tienen su hora) | Duerme más rápido pero corta el REM y despierta en la madrugada | [Ebrahim et al. 2013](https://pubmed.ncbi.nlm.nih.gov/23347102/) |
| Siesta | 8 h (antes de ~3 p. m.) | Dura 20 min si no se dijo; la acomoda respetándolo | 20 min despejan; más de 30 dan modorra; tarde quita sueño de noche | [Brooks y Lack 2006](https://pubmed.ncbi.nlm.nih.gov/16796222/), [Sleep Foundation](https://www.sleepfoundation.org/physical-activity/napping) |
| Lo pesado de escuela o trabajo (30 min o más) | 2 h | Lo acomoda respetándolo (ya existía, docs/09 §4.5) | Rutina para bajar el ritmo antes de dormir | Recomendación de AORA |

Excepción que ya existía: si algo tiene fecha límite ese mismo día y no hay otro hueco, el motor sí lo pone en la noche (mejor hecho que perdido).

## Lo que corrige la creencia común

**"No es recomendable hacer ejercicio en la noche"** no es exacto. Los metaanálisis dicen:
- El ejercicio **moderado** en la noche no daña el sueño.
- El **intenso** solo afecta si termina muy cerca de dormir (menos de 1–2 h).

Por eso AORA no prohíbe el ejercicio en la noche: lo termina 2 h antes de dormir si es intenso, y 1 h antes si es suave.

## Datos que Aura usa en sus consejos (sin regla en el motor)

- **Sueño:**
  - Adultos: 7 h o más ([AASM/SRS](https://pmc.ncbi.nlm.nih.gov/articles/PMC4434546/)); 7–9 h según la [National Sleep Foundation](https://pubmed.ncbi.nlm.nih.gov/29073412/).
  - De 13 a 18 años: 8–10 h ([AASM](https://aasm.org/advocacy/position-statements/teen-sleep-duration-health-advisory/)).
- **Estudio:**
  - Repartir el repaso en varios días rinde más que estudiarlo todo junto ([Cepeda et al. 2006](https://pubmed.ncbi.nlm.nih.gov/16719566/)). AORA ya parte lo largo en sesiones (`sessions.ts`).
- **Hora del ejercicio:**
  - El rendimiento físico suele ser mejor por la tarde, pero a largo plazo entrenar en la mañana o en la tarde da resultados parecidos ([revisión](https://pmc.ncbi.nlm.nih.gov/articles/PMC7289891)). Por eso el recomendador prefiere la tarde, pero sin forzarla.
  - El recomendador también busca la misma hora todos los días, porque la constancia ayuda a la rutina.

## Límites

- Son reglas para personas sanas; no sustituyen a un médico. Aura no da diagnósticos ni tratamientos.
- Las fuentes no siempre coinciden en los minutos exactos. Se usaron los umbrales más citados y conservadores.
- El tipo de actividad se reconoce por palabras del título: "Partido" cuenta como ejercicio intenso, "Ver el partido" también. Es un límite conocido.
