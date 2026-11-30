# Pruebas nocturnas con personas (30 nov 2026)

Simulé a varias personas usando AORA de punta a punta: la bienvenida con su rutina real, su dictado de la semana y luego decenas de pedidos a Aura como los diría alguien de verdad. Cada vez que algo salió mal, lo arreglé, lo probé otra vez y dejé una prueba automática para que no regrese. Se probó con IA sin límite **solo** para las cuentas de prueba del servidor local (ya se quitó; ver §6).

## 1. Personas

| Persona | Rutina | Qué se probó |
|---|---|---|
| Sofía, universitaria | Clases L–V 7–14, duerme 23:30–6:00 | Examen + estudiar 6 h, ensayo, biblioteca, fiesta; mover, posponer, renombrar, borrar y deshacer, estrés, "¿me cabe el cine?", color y modo, examen nuevo con repaso |
| Diego, estudiante, deportista y emprendedor | Clases, entreno ma/ju 17–19, tienda sábado 9–15 | Pedidos e inventario del negocio, "ponlo después del entrenamiento", "el sábado no puedo, tengo torneo" |
| Valeria, estudiante con medio tiempo | Cafetería en la tarde | Cambiar su turno, horas libres, "hoy no puedo después de las 6" |
| Roberto, empresario | Juntas, comidas con clientes, viajes | Varias citas por hora, viaje de todo el día, mover la comida |
| Laura, profesora con asesorías | Clases 7–14, asesorías ma/ju | Calificar 40 exámenes, asesorías en dos días, junta de academia, reorganizar con IA, "mi sesión de tutoría" |
| Marcos, enfermero de noche | Duerme 7:00–15:00, turno 22–6 | Turno que cruza la medianoche, "hoy me levanto a las 2 de la tarde" |
| Ana, mamá que trabaja en casa | Recoger a los niños, juntas por zoom | Festival de su hija, despensa temprano, "mañana me despierto a las 6" |

Además, un barrido de 30 frases del día a día ("cancela la cita", "¿qué hago primero?", "borra todo lo de hoy", "gracias Aura"…).

## 2. Lo que se arregló (5 rondas, 5 commits)

**Ronda 1** (`4cd3d8e`)
- **Sesiones:** "estudiar 6 horas para el examen del jueves" ya no es un bloque de 6 h el lunes; son sesiones de 90 min repartidas antes del examen (`src/lib/sessions.ts`). Turnos, fiestas y máquinas no se parten.
- Haiku traduce cualquier pedido a órdenes de la app, varias a la vez; los consejos (estrés, enfoque, ánimo) usan los datos de su semana.
- Interpret: los exámenes y citas siguen siendo tareas; "me faltan 3 horas" es duración, no una tarea.
- Un día sin horario (el fin de semana de un estudiante) ya no sale "saturado" por una fiesta.
- La bienvenida ya no duplica tareas si se recarga y se vuelve a armar.

**Ronda 2** (`d956bd5`)
- "Pon el inventario el jueves en la tarde después del entrenamiento" busca el primer hueco sin choques (19:00), no las 16:00 fijas.
- La bienvenida no duplica lo que ya es bloque fijo (entrenamiento, trabajo).
- "El sábado no puedo, tengo torneo": el torneo queda el sábado y el resto del día se cierra.
- Una fecha límite a las 00:00 dejaba tareas sin hueco.
- "Y contestar mensajes" hereda el día de la tarea anterior; negocio, pedidos, clientes, inventario y asesorías son trabajo.

**Ronda 3** (`11ac085`)
- Si Aura no encuentra la tarea ("cambia mi sesión de tutoría del martes"), le pasa la frase a Haiku, que ve la agenda y da la orden exacta.
- Buscar tareas ignora el relleno y usa el día dicho ("las asesorías del jueves").
- Varios días para lo mismo ("martes y jueves doy asesorías") son una tarea por día.

**Ronda 4** (`81c6aff`)
- Turnos de noche: "entro a las 10 de la noche y salgo a las 6" es un turno de 8 h.

**Ronda 5** (`8f174ca`)
- **"Borra todo lo de hoy" borraba toda la semana y los pendientes.** Ahora solo ese día.
- "Cancela la cita", "ya no voy al gimnasio", "mejor el viernes", "ahora es a las 11", "¿tengo algo el sábado?", "¿cuándo es el examen?", "¿qué hago primero?", "no me pongas nada el domingo", "recórreme todo una hora", "apaga la voz", "gracias", "muéstrame el mes" se entienden sin IA. Antes varias se anotaban como tareas nuevas.

## 3. Lo que falta o no pude verificar

- **La voz generada nunca funcionó en producción:** falta el secreto `WAVESPEED_API_KEY` en Supabase (la función `voz` responde 503). Es tu llave; no la puse yo. Para activarla: `npx supabase secrets set WAVESPEED_API_KEY=…` (con tu llave). Ya está publicada la caché compartida de voz (migración `1000` y función `voz`).
- **Micrófono real:** el dictado y la escucha se probaron con un reconocedor simulado (el navegador de pruebas no tiene micrófono).
- **Animaciones con el panel oculto:** el navegador de pruebas no pinta cuadros, así que no vi moverse las animaciones (ya las habías confirmado tú).
- **Deshacer tras recargar la página:** se pierde (vive en memoria). Poco común; se podría guardar.
- **"Pon la alarma a las 7":** AORA no pone alarmas; hoy lo trata como tarea. Conviene contestar qué sí puede hacer.

## 4. Costos medidos (Haiku 5.5, llamadas reales)

| Llamada | Tokens (entrada / salida) | Costo |
|---|---|---|
| Interpretar un dictado (interpret) | 5,448 / 326 | US$0.00025 |
| Respuesta de Aura | 4,254 / 231 | US$0.00043 |
| Orden de Aura (comando) | 2,094 / 74 | US$0.00009 |
| Voz generada (Wavespeed, ~150 caracteres) | — | ~US$0.015 |

**Haiku es casi gratis:** 100 llamadas al día son ~US$0.03. **La voz generada es el costo real:** una respuesta hablada cuesta lo que ~50 llamadas a Haiku.

## 5. Planes y precios (propuesta; no cambié ningún límite)

Supuestos: US$1 ≈ $18 MXN; el precio incluye IVA (16 %); comisión de cobro ~3.5 %. De $99 quedan ~$82 MXN (≈ US$4.5); de $59, ~$49 MXN (≈ US$2.7).

| | Gratis | Estudiante ($59/mes · $539/año) | Pro ($99/mes · $899/año) |
|---|---|---|---|
| Frases con IA (Haiku) | **15/día** (hoy 3) | 60/día | 60/día |
| Aura con IA | 30/día | 200/día | 200/día |
| Reorganizar con IA | **1/día** (hoy 2/semana) | 10/día | 10/día |
| Voz de Aura | Frases grabadas | Grabadas + **150 generadas/mes** | Grabadas + **400 generadas/mes** |
| Traslados con Maps | 10/mes | 60/mes | 150/mes |
| Leer horario de foto | 3/día | 5/día | 10/día |

Por qué:
- **Gratis puede ser generoso con Haiku.** Con la nueva regla de "varias tareas → Haiku", 3 frases al día se acaban en la bienvenida y la app se siente tonta. 15 al día cuestan como mucho ~US$0.11 al mes por persona, y lo típico es menos de US$0.02.
- **La voz generada debe ir por mes, no por día.** Hoy Pro tiene 150 al día: en el peor caso son ~US$67 al mes por persona, muy por encima de lo que paga. Con 400 al mes el peor caso es ~US$6, y con la caché compartida y las frases grabadas lo normal queda en US$1–2. Estudiante con 150 al mes deja margen a $59.
- **Estudiante = Pro con menos voz y Maps:** es lo que más le cuesta a AORA; lo demás (Haiku) es casi gratis.
- **Antes de subir precios, medir:** la tabla `voz_cache` (hits) y los costos registrados por la función `ai` dirán cuánto se reutiliza la voz en la práctica.

## 6. Lo que se dejó como estaba

- Se quitaron los secretos `DEV_QUOTA_TOKEN` y `DEV_EXTRA_ORIGINS` de Supabase: nadie tiene IA sin límite.
- Se quitó la llave de pruebas de `.env.local`, el ajuste temporal de `index.html` y el arnés `public/__pruebas.js`.
- El código del bypass (`supabase/functions/_shared/devQuota.ts`, `devHeaders` en `src/lib/cloud/mode.ts`) se queda: sin el secreto no hace nada y sirve para la próxima ronda de pruebas.
- Se publicaron la migración de la caché de voz y las funciones (las instrucciones nuevas de Aura e interpret ya están en producción).
- Nada se subió a git (commits locales en `noche-aoraa`).
