# 00 · Decisiones y requisitos del dueño del producto

Este documento es la fuente de verdad para todo lo demás en `docs/` y para el código. Resume lo que pidió el dueño del producto (29 de noviembre de 2026) y las decisiones tomadas. Si otro documento lo contradice, manda este.

## El problema que resuelve AORA

Escribir y reacomodar un horario a mano es tedioso: cambiar horas, mover bloques, recalcular el día. AORA lo hace por ti: **lo dices con un audio o lo escribes rápido y la app acomoda tu semana**. Esa es la acción principal y la que más se usa; todo lo demás la apoya.

## Principios

1. **La IA solo cuando hace falta.** La app resuelve sola, sin IA y sin costo, todo lo que se puede resolver con reglas: acomodar el horario, calcular la carga del día, detectar sobrecarga, proponer arreglos, marcar vencidas, recordatorios, repeticiones, traslados con reglas, sincronizar calendarios. Solo llama a la IA para lo que de verdad la necesita.
2. **Lo más barato posible.** Cada llamada a la IA debe gastar el mínimo de tokens. Optimizar es un requisito, no un extra: modelo barato por defecto, contexto compacto, respuestas estructuradas cortas, caché, límites por plan y bloqueo de abuso.
3. **Se adapta a cualquier persona y oficio.** No es solo para estudiantes: un negocio de impresión 3D, un gimnasio, un trabajo por turnos. Mientras más le cuentes, mejor planea.
4. **Sentido común.** Si dices "mi coche está en el mecánico", deja de planear traslados en coche. Si dices "mi límite de Claude se acaba a las 3 de la tarde", lo toma como una restricción y acomoda en consecuencia.
5. **Funciona sin llaves.** Sin API keys configuradas la app sigue funcionando en modo local (como hoy): intérprete determinista, datos en el navegador. Con llaves, se activan la IA, las cuentas, la sincronización y las conexiones.
6. **Conservar todo lo que ya existe.** Ninguna función actual se pierde.

## Modelos de IA

- **Claude Haiku 5.5** (`claude-haiku-5-5`): el modelo por defecto para todo lo que necesite IA. $0.10 por millón de tokens de entrada y $0.50 por millón de salida (prompts de hasta 100K tokens).
- **Claude Sonnet 5.5** (`claude-sonnet-5-5`): solo cuando Haiku no basta. $2 / $10 por millón. No se usa por defecto ni siquiera para reorganizar la semana: mover todo a la mañana, por ejemplo, lo resuelven las reglas o Haiku. Se escala a Sonnet solo si Haiku lo pide o si una prueba muestra que hace falta. **Hay que medirlo con uso real.**
- El sistema decide si una petición necesita IA (ver `04-ia.md`): primero el intérprete determinista con nivel de confianza; si entiende bien, no se llama a nadie.

## Casos que la IA debe resolver bien

- **Impresión 3D:** "Tengo un encargo de impresión 3D para Juan, lo entrego el viernes, y otro para Ana que entrego el lunes." La app estima cuántas horas toma cada encargo, separa el tiempo de máquina (la impresora trabaja sola, por ejemplo de 9 a 17) del tiempo en que la persona tiene que estar presente (arrancar la impresión, cambiarla, entregar), y planea que la persona esté en casa a las 17:00 para lanzar la siguiente.
- **Restricciones dichas en lenguaje natural:** "mi límite de Claude se acaba a las 3", "el coche está en el mecánico", "hoy no puedo después de las 8".
- **Frases difíciles** que el intérprete determinista no entiende.
- **Tareas sin duración conocida:** estimarla.
- **Tareas grandes:** partirlas en pasos y repartirlas en varios días.
- **Resumen del día:** los números los calcula la app; la IA solo los explica.
- **Reorganizar la semana** con preferencias ("todo lo de la escuela en la mañana").
- **Preguntas:** "¿me cabe el cine el jueves?". La IA consulta al motor de la app, no adivina.

## Planes y límites

- **Gratis:** límite de uso de IA. Ejemplo dado por el dueño: 1 o 2 reorganizaciones de semana por semana, más un número diario de frases interpretadas con IA. Lo que no usa IA es ilimitado.
- **Pro (de pago):** sin límite de reorganizaciones (con uso justo para evitar abuso).
- El precio de Pro lo propone el equipo con análisis de mercado y de costo por usuario en `07-modelo-de-negocio.md`, en pesos mexicanos.
- **Protección contra trolls y abuso:** que nadie sature la IA ni la use para preguntar cosas ajenas a su agenda. Hay que implementarlo y probarlo: límites por usuario y por minuto, tope de longitud, detección de temas ajenos, cuotas en el servidor.

## Lugares, traslados y transporte

- La persona guarda sus lugares: casa, escuela, gimnasio, trabajo, panadería… La app puede preguntar ("¿en qué gimnasio entrenas?", "¿dónde vives?") y calcular sola las distancias entre todos sus lugares.
- **Traslado calculado con Google Maps** (con caché, para gastar poco). Sin llave de Maps se usan reglas: 15 a 20 minutos entre lugares distintos.
- Si dos tareas seguidas son en lugares distintos, se deja el tiempo de traslado. Si no cabe, avisa y deja ajustar.
- **Medios de transporte:** coche, moto, transporte público, bici, a pie. Su estado cambia ("el coche está en el mecánico") y la planeación se adapta sola.
- **"Sal ahora":** aviso para llegar a tiempo.

## Ubicación en tiempo real

- **Completar al llegar:** al llegar al lugar de una tarea ("ir a la escuela"), la app pregunta si ya se hizo. Opción en ajustes para que la complete sola sin preguntar.
- **Recordatorios por lugar:** al pasar cerca de un lugar ("la panadería"), al estar en un lugar, o al detectar que vas en ruta hacia uno.
- En la web solo funciona con la app abierta. Para hacerlo en segundo plano se prepara la app nativa (Capacitor, iOS y Android). Siempre opcional, con permiso explícito; se guardan lugares, no el recorrido.

## Conexiones

- Sí: Google Calendar, Apple Calendar, Outlook / Microsoft 365, Notion, Google Classroom, Todoist (y Google Tasks / Microsoft To Do si sale fácil).
- **No:** WhatsApp ni Telegram. Todo se hace desde la app.
- Esta noche se deja todo listo; el dueño pondrá las API keys al día siguiente.

## Pantalla principal

Al abrir la app, lo principal es:
1. **El botón para mandar audio** (y escribir), grande y al centro de la experiencia.
2. **El tablero de cómo va tu semana.**

## Perfil, sueño y bienestar

- Datos personales: nombre, edad, etc. Mientras más sepa, mejor planea.
- **Sueño:** cuánto quieres dormir; la app protege ese tiempo y te dice si estás durmiendo bien o mal y si estás sobresaturado.
- Preferencias de horario: horas favoritas para estudiar o trabajar, descansos, bloques de concentración.

## Otros

- Sincronización entre dispositivos (cuentas reales).
- App instalable (PWA) con notificaciones.
- Tareas compartidas.
- Estadísticas y repaso semanal.
- Tareas que se repiten de verdad.
- Tema claro además del oscuro.
- Deuda técnica: estado derivado, lógica de agendar unificada, dependencias actualizadas.

## Diseño

- Conservar la identidad actual (oscuro, morado, el anillo de carga) y mejorarla. Agregar tema claro.
- Investigar cómo están hechas las apps de tareas y calendario reconocidas (sus patrones de interacción y de ingeniería) y llevar lo que funcione a AORA, sin copiar marcas, nombres ni apariencia de ninguna.

## Decisiones de esta noche

- **Servidor:** Supabase. Se deja todo el código en el repo (tablas, seguridad por filas, funciones, configuración). **No se crea el proyecto**; el dueño lo crea mañana siguiendo `10-puesta-en-marcha.md`.
- **Git:** todo en la rama local `noche-aoraa`, que sale de `pruebas-y-correcciones` (PR #1). **No se sube nada a GitHub** esta noche.
- **Precio:** lo propone el equipo.
- **Estilo:** conservar y mejorar.
- **Documentación primero**, luego implementación. Documentación en español de México.
- **Asistente que escucha (29 nov 2026):** se llama Aura; su nombre la despierta y lo que sigue se vuelve acción (ir a una pantalla, cambiar color o modo, borrar con deshacer, marcar hecha, preguntar o capturar). Contesta en voz alta. Escucha solo con la app abierta y si la persona lo encendió. Reemplaza los botones "Capturar" repetidos. Ver `09-diseno.md` §4.4.
