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
