# 15. La voz de AORA

Plan para que AORA hable con una voz que suene a persona, no a robot, en toda la app. Decidido el 29 de noviembre de 2026.

## 1. La voz

- **Modelo:** MiniMax Speech 2.8 **Turbo**, por Wavespeed (`api.wavespeed.ai/api/v3/minimax/speech-2.8-turbo`). El dueño lo eligió a oído sobre la HD ("Turbo alegre"). Cuesta US$0.06 por 1,000 caracteres: medido con el saldo real, 52 caracteres costaron US$0.0031. Generar una frase tarda ~4.7 s.
- **Voz:** `Spanish_Kind-heartedGirl` ("chica 2"), elegida a oído por el dueño entre seis voces de mujer.
- **Ajustes base:** `language_boost: "Spanish"`, mp3 a 32 kHz y 128 kbps, mono.
- **Muestras:** en `capturas/voces/` (ronda 1: seis voces; ronda 2: tonos; ronda 3: respiraciones, risas y suspiros).

## 2. Personalidad

AORA habla como una amiga organizada: cálida, breve y mexicana.

- **Tutea** y dice frases cortas: "¡Listo!", "¿va?", "Oye…", "Ya quedó".
- **No usa palabras con género** para la persona ("tranquila", "lista"): no sabe cómo se identifica. Dice "sin prisas", "vas bien".
- **Una idea por frase.** El dato importante (día, hora) va al final, después de una pausa corta.
- **Nunca regaña.** Ante la sobrecarga propone algo concreto ("¿paso el gimnasio al jueves?").

## 3. Cómo suena natural

La voz no se vuelve natural por el modelo solo; se dirige como a una actriz.

### 3.1 Tono por momento

| Momento | Emoción (`emotion`) | Velocidad | Ejemplo |
|---|---|---|---|
| Confirmar algo | `happy` | 1.05 | "¡Listo! Ya quedó." |
| Saludar | `happy` | 1.0 | "¡Buenos días!" |
| Ir a una pantalla | `neutral` | 1.05 | "Aquí está tu semana." |
| Avisar sobrecarga o choque | `neutral` | 0.95 | "Oye… mañana ya tienes el día muy lleno." |
| No entendió o no encontró | `neutral` | 1.0 | "Mmm, no lo encontré." |
| Celebrar un logro grande | `surprised` | 1.05 | "¡Wow, terminaste todo!" |

### 3.2 Gestos: risas, respiraciones y suspiros

MiniMax 2.8 entiende gestos dentro del texto. Probados con la chica 2 (ronda 3): `(chuckle)`, `(laughs)`, `(inhale)`, `(exhale)`, `(breath)` y `(sighs)`.

Las reglas, para que no canse:
- **Risita** `(chuckle)`: solo al celebrar o saludar.
- **Respiración** `(inhale)`/`(breath)`: antes de una noticia larga o difícil, como un día pesado o una lista.
- **Suspiro** `(sighs)`: solo para empatía, como un choque de horarios. Nunca al confirmar.
- **Medida:** como mucho una de cada cuatro frases lleva gesto, y nunca el mismo dos veces seguidas.
- **Pausas** `<#0.2#>`–`<#0.4#>` antes del dato importante.

### 3.3 Variantes

Cada intención tiene 2 o 3 formas de decirse ("¡Listo!", "¡Ya quedó!", "Va, hecho."). La app escoge una distinta cada vez, para que no suene grabada.

### 3.4 Números y horas

Se escriben como se dicen: "a las cinco de la tarde", "quince minutos", "el martes". Nunca "17:00" ni "15 min".

## 4. Arquitectura: tres capas

### Capa 1. Frases pregrabadas (ya construida)

Todo lo que AORA dice igual siempre se graba una vez y va dentro de la app.
- **El catálogo** está en `src/lib/voice/frases.json`: cada frase con lo que muestra la pantalla, lo que dice (con gestos y pausas), su emoción, velocidad y variantes.
- **El generador** es `node scripts/generar-voz.mjs`: crea solo los mp3 que faltan en `public/voz/`. Usa `WAVESPEED_API_KEY` de la compu y nunca la imprime.
- **Costo:** se paga una vez, unos centavos de dólar por todo el catálogo. No hay latencia y funciona sin internet, porque el service worker los guarda.
- **Al hablar,** `speak()` busca primero el texto en el catálogo. Si está, reproduce su mp3.

### Descartado: armar frases con piezas

Se probó grabar piezas ("¡Listo! Lo agendé" + "el martes" + "a las cinco…") y unirlas en el teléfono. Costaba casi nada, pero al oírlo se notaban los cortes: sonaba montado o apresurado. El dueño prefirió frases completas grabadas con Turbo. La muestra está en `capturas/voces/comparacion/`.

### Capa 2. Frases dinámicas (construida; falta publicarla)

Lo que cambia ("Agendé **el dentista** el **martes a las cinco**") se genera en el servidor.
- **Función `voz`** (`supabase/functions/voz/`):
  - Recibe `{ text, tono }`, valida la sesión y cobra de la bolsa `voz` (migración `0800_voz.sql`). Si Wavespeed falla, devuelve la unidad.
  - Limpia el texto: solo los gestos permitidos y pausas de hasta 1 s.
  - Llama a MiniMax 2.8 HD (la misma voz y calidad de las grabadas) y devuelve el mp3.
  - Se puede cambiar con los secretos `VOZ_MODELO` y `VOZ_ID`.
- **Por oraciones:** la app parte lo que va a decir en oraciones (`splitSpeech`, máximo 4) y las pide todas a la vez; suenan en orden. Así lo que se repite ("Hoy en la tarde tienes 2 tareas:") se reutiliza aunque cambie el resto.
- **Caché en dos niveles** (decisión del dueño, 30-nov-2026: se guarda cualquier frase, aunque traiga el título de una tarea; son frases comunes y el audio no dice de quién es):
  - **Dispositivo:** Cache Storage `aora-voz-v1`; la misma oración no se vuelve a pedir en ese teléfono.
  - **Servidor, compartida:** bucket privado `voz-cache` y tabla `voz_cache` (migración `1000_voz_cache.sql`), con clave sha256 de voz, modelo, tono y texto. Si cualquiera ya pidió esa oración, sale de ahí sin generar y **sin contar en la cuota** (sí se revisa el plan y el límite por minuto). Ni el archivo ni la fila guardan quién la pidió. `voz_cache.hits` cuenta los usos: las más usadas pasan al catálogo grabado (§8). Respuesta con `X-Voz-Cache: hit|miss`.
- **Latencia:** generar tarda 3–4 s. La app toca al instante un arranque grabado ("¡Listo!", "Mmm…", "Va.") y luego la parte generada. Si en 8 s no llega, no dice nada.
- **Arranques y tonos:** `src/lib/voice/dinamica.ts` reescribe lo que muestra la pastilla a cómo lo diría una persona ("Listo, «gimnasio» hecha" → "¡Listo!" + "Marqué gimnasio como hecha.").
- **Sin cuota o sin llave:** la app deja de pedir voz hasta que se renueva la bolsa y usa la del teléfono.
- **Llave:** `WAVESPEED_API_KEY` como secreto de Supabase. La pone el dueño; nunca pasa por el chat.
- **Costo:** US$0.10 por 1,000 caracteres. Una confirmación típica (~60 caracteres) cuesta ~US$0.006; con el límite de Gratis (10 al día), el máximo es ~US$1.80 al mes por persona, y lo normal mucho menos.

### Capa 3. Respaldo

Si no hay catálogo para esa frase, no hay internet, se acabó la bolsa o falla el servidor, no se usa la voz del sistema (speechSynthesis): se quitó porque no es la de AORA (pedido del dueño). En las respuestas a preguntas (las de Aura y las de Haiku) suena la frase grabada `respuesta-en-pantalla` ("Te lo dejo aquí en la pantalla"), para que sepa que la respuesta está escrita; en lo demás, silencio. La voz generada es de Pro y Estudiante (150 frases al día); Gratis solo tiene las grabadas. Cada frase generada se guarda en el dispositivo (Cache Storage) y no se vuelve a pedir.

## 5. Dónde habla AORA

| Lugar | Qué dice | Capa | Estado |
|---|---|---|---|
| Asistente "Aura" (palabra de activación) | Navegar, cambiar tema o color, deshacer, dejar de escuchar | 1 | **Hecho** |
| Asistente: borrar o completar una tarea por nombre | "Borré el dentista", "Marqué gimnasio como hecha" | 1 + 2 | **Hecho** |
| Captura por voz (dictado o "Aura, …") | "¡Listo! Agendé el dentista el martes a las cinco de la tarde." | 1 + 2 | **Hecho** |
| Bienvenida | AORA se presenta | 1 | Siguiente |
| Saludo del día (una vez al día, opcional) | "¡Buenos días! Hoy tienes tres cosas." | 1 + 2 | Siguiente |
| Completar una tarea | Celebración corta, a veces con risita | 1 | Siguiente |
| Sobrecarga y choques | Aviso calmado con propuesta | 1 + 2 | Siguiente |
| Reorganizar la semana | Resumen de lo que movió | 2 | Después |
| Repaso semanal | Resumen hablado | 2 | Después (Pro) |

Las notificaciones del sistema (con la app cerrada) no pueden reproducir audio propio en la web; ahí no hay voz.

## 5b. La bienvenida con voz

- **Narración:** al llegar a cada paso, AORA lo dice con su voz grabada (`bienvenida-*` en `frases.json`): se presenta, pregunta cómo llamarte, a qué te dedicas, tu horario, cuánto duermes, tus lugares y tu semana.
- **El aro:** en la entrada, el aro del logo se llena y se vacía con la voz de AORA (`BrandIntro` con `talking`). En las preguntas, un aro arriba sigue su voz, o la tuya cuando contestas hablando. El volumen sale de Web Audio (`speechLevel.ts`).
- **Contestar hablando:** botón "Decir mi nombre", "Decir a qué me dedico" o "Decir cuántas horas". Lo dicho se entiende sin IA (`src/lib/onboardingVoice.ts`), y si no se entiende, AORA pide que lo repitas.
- **Ocupación "otra cosa":** se escribe o se dice libre ("Soy veterinaria" → Veterinaria).
- **Subir el horario:** una foto o PDF del horario de clases o de trabajo lo lee Claude Haiku 5.5 con visión (función `horario`, bolsa `horario`: 3 al día en Gratis) y llena los bloques fijos para revisarlos.
  - Las fotos se reducen a 1600 px en el teléfono.
  - Cuesta ~US$0.001 por foto.
  - Antes de iniciar sesión usa una sesión anónima temporal que no cambia la de la app.
- **Permiso de audio:** sin un toque previo, el navegador calla el audio. Si pasa en la entrada, aparece "Toca la pantalla para escucharme".
- **Silenciar:** el botón de bocina, en la entrada y en cada pregunta, apaga la voz.

## 6. Ajustes

En Ajustes → Voz, pocas opciones:
- **Voz de AORA:** natural (por defecto), la del dispositivo, o sin voz.
- **Gestos** (risas y respiraciones): encendidos por defecto.
- **Velocidad:** normal o un poco más rápida.

## 7. Plan Gratis y Pro

- **Gratis y sin cuenta:** todas las frases y piezas grabadas, con la voz natural y sin costo. Lo que no se puede armar lo dice la voz del dispositivo. La bolsa `voz` es 0.
- **Pro:** además, la voz generada en el servidor para lo que no se puede armar (150 al día, uso justo) y el repaso semanal hablado.

Alternativas más baratas evaluadas para la voz generada (muestras en `capturas/voces/comparacion/`):
- **MiniMax 2.8 Turbo:** la misma voz, US$0.06 por 1,000 caracteres.
- **Gemini 2.5 Flash TTS:** voz "Sulafat", US$0.02 por 1,000 caracteres; solo tiene español de España. El estilo se pide en inglés al inicio del texto ("Say cheerfully: …"); en español lo lee en voz alta.

Así la voz es un diferenciador de Pro, sin quitarle nada a quien usa la app gratis.

## 8. Agregar una frase nueva

1. Agrégala a `src/lib/voice/frases.json`: `id`, `muestra` (el texto que se ve en pantalla), `dice` (lista de variantes), `emocion` y `velocidad`.
2. Corre `node scripts/generar-voz.mjs`: solo genera los mp3 nuevos.
3. Escúchala en Ajustes → Desarrollador o en `public/voz/<id>-<n>.mp3`.

## 8. Escuchar mejor (2 dic 2026)

Dos cambios para que Aura entienda mejor lo que dices:

1. **Reconocimiento del navegador en sus servidores.** Antes, si el teléfono tenía el reconocimiento "en el equipo" (sin internet), la app lo prefería; ese modelo entiende bastante peor. Ahora solo se usa sin internet.
2. **Whisper en la nube** (función `escuchar`). El navegador sigue oyendo "Aura" y mostrando lo que entiende al momento. Al terminar el pedido, la app toma ese pedazo de audio (los últimos segundos se guardan en memoria, `recorder.ts`; nunca en disco ni en el servidor), lo manda a Whisper y usa ese texto (`transcribe.ts`). Callar, cancelar y deshacer no esperan. Si no está configurado, se acabó la cuota o tarda más de 3.5 s, se usa lo del navegador.

**Para activarlo (dueño):** crear una llave en Groq (console.groq.com → API Keys; tiene nivel gratis) y guardarla en Supabase:

```
supabase secrets set STT_API_KEY=<llave> --project-ref bfwnbaxgqjncphawldsd
```

Opcional: `STT_PROVIDER=openai` (con una llave de OpenAI) y `STT_MODEL`. Con Groq `whisper-large-v3-turbo` cuesta ~US$0.04 la hora de audio (≈US$0.0001 por pedido) y responde en ~0.5 s. Cuota 'escuchar' (migración `20261202002000_escuchar.sql`): Gratis 300 al día, Pro 1000.

Whisper de Wavespeed no se usa: cobra por segundo (~US$0.0035 por pedido de 5 s, 30 veces más), es asíncrono y no acepta el audio del teléfono.

Pendiente: las correcciones dentro de la hoja de captura ("cuéntame más de la tarea") todavía usan solo el reconocimiento del navegador.

