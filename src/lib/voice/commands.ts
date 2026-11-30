import { addDays, dayKey, startOfDay } from '../dates'
import { dayFromText, timeFromText } from '../parser'
import { isQuestion } from '../ai/askRules'
import { isReplanRequest } from '../ai/replanRules'
import type { PaletteId } from '../palettes'
import type { ThemePreference } from '../theme'

/**
 * Aura, el asistente que escucha siempre (docs/09 §4.4): su nombre la despierta ("Aura,
 * muéstrame mi calendario", "oye Aura…") y lo que sigue se vuelve una acción. Todo se decide
 * aquí, sin IA: ir a una pantalla, cambiar el color o el modo, borrar (con deshacer), marcar
 * una tarea, preguntarle a la semana o, si no es nada de eso, capturar lo dicho como tareas.
 */

export type VoiceIntent =
  | { kind: 'navigate'; to: string; say: string }
  | { kind: 'palette'; palette: PaletteId; say: string }
  | { kind: 'theme'; theme: ThemePreference; say: string }
  /** Borrar tareas: las de los próximos 7 días, las pendientes sin acomodar, o las dos. */
  | { kind: 'clear'; week: boolean; pending: boolean; all?: boolean }
  | { kind: 'undo' }
  /** "Marca como hecha la práctica de programación": `query` es el título como lo dijo. */
  | { kind: 'complete'; query: string }
  /** "Borra la tarea del dentista". */
  | { kind: 'remove'; query: string }
  /**
   * "Mueve el dentista al viernes a las 5", "pásala para mañana". `query` vacío: la última tarea
   * de la que se habló. `dateISO` es el día (AAAA-MM-DD) y `timeMin` la hora; falta uno u otro
   * cuando no se dijo (se conserva el de la tarea).
   */
  | { kind: 'move'; query: string; dateISO: string | null; timeMin: number | null }
  /** "Pospón el examen una hora", "recórrela 30 minutos". */
  | { kind: 'postpone'; query: string; minutes: number }
  /** "Recuérdame el dentista 30 minutos antes", "cambia el recordatorio del examen a 10 minutos". */
  | { kind: 'reminder'; query: string; minutes: number }
  /** "Cambia el nombre del examen a Examen final". */
  | { kind: 'rename'; query: string; title: string }
  /** Una pregunta que se contesta sin IA con los datos de la app (src/lib/voice/answers.ts). */
  | { kind: 'answer'; topic: AnswerTopic; dateISO?: string; text: string }
  /** Algo que no es de su trabajo ("dame una receta"): lo dice y recuerda qué sí hace. */
  | { kind: 'offtopic' }
  /** No está claro qué quiere: pregunta con dos o tres opciones. */
  | { kind: 'clarify'; question: string; options: Array<{ label: string; intent: VoiceIntent }> }
  /**
   * Las reglas no lo entendieron: se le pregunta a Haiku (src/lib/voice/auraAI.ts). Si la IA no
   * está disponible (sin internet, sin cuota, modo local), se hace `fallback`.
   */
  | { kind: 'ai'; text: string; fallback: VoiceIntent }
  /** "No entendí, pero puedo…": cuando ni las reglas ni la IA pueden. */
  | { kind: 'unknown' }
  | { kind: 'ask'; text: string }
  | { kind: 'capture'; text: string }
  /** "Deja de escuchar": apaga la escucha. */
  | { kind: 'stop' }
  /** "Nada", "cancela": vuelve a esperar su nombre. */
  | { kind: 'cancel' }
  | { kind: 'empty' }

/** Minúsculas, sin acentos ni signos; los espacios, sencillos. */
export function foldSpeech(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[¿?¡!.,;:«»"“”]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * ¿La frase empieza con «Aura»? Solo cuenta al principio (después de un "oye" o un "bueno"):
 * a media plática no despierta a nadie. El dictado a veces escribe "aora" o, tras "oye",
 * "oye Laura" (las dos palabras se pegan al hablar).
 */
const WAKE_RE = /^(?:(?:(?:oye|hey|ok|okey|bueno|a ver|y)\s+)?(?:aura|aora|ahura)|(?:oye|hey)\s+laura)(?:\s+|$)(.*)$/

export function extractWake(text: string): { woke: boolean; rest: string } {
  const folded = foldSpeech(text)
  const match = WAKE_RE.exec(folded)
  if (!match) return { woke: false, rest: '' }
  // Lo que sigue, con sus acentos: se toma del original la misma cantidad de palabras finales.
  const restWords = match[1] ? match[1].split(' ').length : 0
  const original = text.replace(/\s+/g, ' ').trim().split(' ')
  const rest = restWords === 0 ? '' : original.slice(original.length - restWords).join(' ')
  return { woke: true, rest: rest.replace(/^[,.\s]+/, '').trim() }
}

interface Screen {
  to: string
  say: string
  /** Palabras que nombran la pantalla, ya sin acentos. */
  words: RegExp
}

const SCREENS: Screen[] = [
  { to: '/semana', say: 'Aquí está tu semana', words: /\b(semana|calendario|agenda)\b/ },
  { to: '/pendientes', say: 'Aquí están tus pendientes', words: /\b(pendientes|sin acomodar|bandeja)\b/ },
  { to: '/repaso', say: 'Aquí está tu repaso', words: /\b(repaso|resumen|estadisticas)\b/ },
  { to: '/conexiones', say: 'Tus conexiones', words: /\b(conexiones|calendarios conectados)\b/ },
  { to: '/planes', say: 'Los planes', words: /\b(planes|suscripcion)\b/ },
  { to: '/sobrecarga', say: 'Tu sobrecarga', words: /\b(sobrecarga)\b/ },
  { to: '/ajustes/desarrollador', say: 'Herramientas de desarrollador', words: /\b(desarrollador|modo desarrollador)\b/ },
  { to: '/ajustes/apariencia', say: 'Apariencia', words: /\b(apariencia|colores|temas)\b/ },
  { to: '/ajustes/sueno', say: 'Tu sueño', words: /\b(sueno|dormir)\b/ },
  { to: '/ajustes/horario', say: 'Tu horario', words: /\b(horario)\b/ },
  { to: '/ajustes/lugares', say: 'Tus lugares', words: /\b(lugares)\b/ },
  { to: '/ajustes/notificaciones', say: 'Notificaciones', words: /\b(notificaciones|avisos)\b/ },
  { to: '/ajustes/plan', say: 'Tu plan', words: /\b(mi plan|uso de ia)\b/ },
  { to: '/ajustes/preferencias', say: 'Preferencias', words: /\b(preferencias)\b/ },
  { to: '/ajustes', say: 'Tus ajustes', words: /\b(ajustes|configuracion|configuraciones|perfil)\b/ },
  { to: '/hoy', say: 'Inicio', words: /\b(inicio|pantalla principal|principio)\b/ },
]

/** Verbos de "llévame a": si la frase empieza así, es para moverse, no una tarea. */
const NAV_VERB =
  /^(?:muestrame|muestra|ensename|abre|abreme|abrir|quiero ver|ver|pon|ponme|mostrar|mira|dame|(?:ve|vete|vamos|llevame|regresa|vuelve|ir)(?: al| a)?)\b\s*/

const STOP_RE = /^(?:deja de escuchar|ya no escuches|no me escuches|apagate|apaga la escucha|para de escuchar|silencio)$/
const CANCEL_RE = /^(?:nada|cancela|cancelar|olvidalo|olvida eso|no|ya no|ninguno|nada mas)$/
const UNDO_RE = /^(?:deshaz|deshacer|deshazlo|regresalo|regresa lo que borraste|devuelvelo|devuelve lo que borraste|recupera lo que borraste)\b/

/** Colores que se dicen, al estilo que les toca (src/lib/palettes.ts). */
const PALETTE_WORDS: Array<[RegExp, PaletteId, string]> = [
  [/\b(atardecer)\b/, 'atardecer', 'Atardecer'],
  [/\b(oceano|turquesa)\b/, 'oceano', 'Océano'],
  [/\b(aurora)\b/, 'aurora', 'Aurora'],
  [/\b(azul|clasico|classic)\b/, 'classic', 'azul'],
  [/\b(rosa|rosado|sakura)\b/, 'sakura', 'rosa'],
  [/\b(blanco y negro|negro|onix|gris|sin color)\b/, 'onix', 'blanco y negro'],
  [/\b(morado|violeta|lavanda|purpura|lila)\b/, 'lavanda', 'lavanda'],
  [/\b(verde|jade)\b/, 'jade', 'verde'],
]

const CHANGE_VERB = /^(?:cambia|cambiame|pon|ponme|ponle|usa|activa|quiero|pasa|pasame)\b/

/** Quita "mi", "la", "el", "los" del principio. */
function stripArticles(text: string): string {
  return text.replace(/^(?:a\s+)?(?:mi|mis|la|el|los|las|tu|tus)\s+/, '').trim()
}

const DAY_WORD = /\b(hoy|manana|pasado manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/
const ONLY_DAY =
  /^(?:(?:pendientes|tareas|dia)\s+(?:de|del|para)\s+)?(?:el\s+|de\s+)?(?:hoy|dia|dia de hoy|manana|pasado manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)$/

export function parseVoiceCommand(raw: string, now: Date = new Date()): VoiceIntent {
  const text = raw.replace(/\s+/g, ' ').trim()
  const folded = foldSpeech(text)
  if (!folded) return { kind: 'empty' }
  if (STOP_RE.test(folded)) return { kind: 'stop' }
  if (CANCEL_RE.test(folded)) return { kind: 'cancel' }
  if (UNDO_RE.test(folded)) return { kind: 'undo' }

  const clear = clearIntent(folded)
  if (clear) return clear

  const look = lookIntent(folded)
  if (look) return look

  const edit = renameIntent(text) ?? reminderIntent(folded) ?? postponeIntent(folded) ?? moveIntent(folded, now)
  if (edit) return edit

  const complete = /^(?:marca(?:me|la|lo)?|pon(?:me|la|lo)?|tacha(?:me|la|lo)?)\s+(?:como\s+)?(?:hecha|hecho|terminada|terminado|lista|listo)\s*(?:la tarea\s+|la\s+|el\s+|lo de\s+)?(.*)$/.exec(folded) ??
    /^(?:ya\s+)?(?:termine|acabe|hice)\s+(?:la tarea\s+|la\s+|el\s+|lo de\s+)?(.+)$/.exec(folded)
  if (complete) return { kind: 'complete', query: complete[1].trim() }

  // "Recuérdame que…", "tengo que…", "hay que…", "apunta…": es algo que anotar, sin preguntar.
  if (CAPTURE_INTENT.test(folded) || CAPTURE_ANYWHERE.test(folded)) return { kind: 'capture', text: captureText(text) }

  // Preguntas: primero las que se contestan con los datos de la app, sin IA; las demás, a Haiku.
  if (looksLikeQuestion(text, folded)) {
    const answer = answerIntent(text, folded, now)
    if (answer) return answer
    return { kind: 'ai', text, fallback: PRODUCTIVITY.test(folded) ? { kind: 'unknown' } : { kind: 'offtopic' } }
  }
  if (REQUEST_VERB.test(folded) && !PRODUCTIVITY.test(folded) && !SCREENS.some((screen) => screen.words.test(folded))) {
    return { kind: 'ai', text, fallback: { kind: 'offtopic' } }
  }

  const verb = NAV_VERB.exec(folded)
  const target = stripArticles(verb ? folded.slice(verb[0].length) : folded)
  const short = target.split(' ').length <= 4

  // "Muestra mis pendientes del lunes": un día nombrado gana; se abre el detalle de ese día.
  // Sin verbo, solo si la frase es el día y nada más ("mañana", "el viernes"): "mañana dentista"
  // es una tarea.
  if (verb || short) {
    const day = verb || ONLY_DAY.test(target) ? dayTarget(target, now) : null
    if (day) return day
    const screen = SCREENS.find((entry) => entry.words.test(target))
    if (screen && (verb || target.replace(screen.words, '').trim().split(' ').filter(Boolean).length <= 1)) {
      return { kind: 'navigate', to: screen.to, say: screen.say }
    }
  }

  if (isQuestion(text) || isReplanRequest(text)) {
    return { kind: 'ai', text, fallback: { kind: 'ask', text } }
  }
  // Habla de la app ("cámbiale la pantalla a…") pero no se entendió a qué: pregunta en vez de
  // anotarlo como tarea.
  if (APP_WORDS.test(folded) && CHANGE_ANY.test(folded) && folded.split(' ').length <= 12) {
    return {
      kind: 'clarify',
      question: '¿Quieres cambiar cómo se ve la app o anotarlo como tarea?',
      options: [
        { label: 'Cambiar la app', intent: { kind: 'navigate', to: '/ajustes/apariencia', say: 'Aquí cambias el modo y el color' } },
        { label: 'Anotarlo como tarea', intent: { kind: 'capture', text } },
      ],
    }
  }
  // Suena a tarea (un día, una hora, un verbo de hacer algo): se anota. Si no ("estoy muy
  // cansado", "inventario de Nova"), que decida Haiku; sin IA, se anota igual.
  if (TASK_SHAPE.test(folded) || DAY_WORD.test(folded) || timeFromText(folded) !== null) return { kind: 'capture', text }
  return { kind: 'ai', text, fallback: { kind: 'capture', text } }
}

/** Pedidos de anotar algo: "recuérdame que…", "tengo que…", "apunta…", "no se me olvide…". */
const CAPTURE_INTENT =
  /^(?:recuerdame|recordarme|acuerdame|recordatorio\s+(?:de|para)|no se me olvide|que no se me olvide|no olvides|no me dejes olvidar|tengo que|tengo pendiente|hay que|debo|necesito|ocupo|anota\w*|apunta\w*|agrega\w*|anade\w*|agenda\w*|crea\w*\s+(?:una|un)\s+(?:tarea|recordatorio|pendiente|cita|evento)|nueva tarea|tarea|pendiente|(?:pon|ponme|ponle)\s+(?:una|un)\s+(?:tarea|recordatorio|pendiente|cita|evento)|quiero\s+(?:hacer|ir|ver|estudiar|terminar|entregar|llamar|comprar|pagar|limpiar|leer|escribir|practicar)|voy a|tengo\s+(?:cita|junta|reunion|examen|clase|clases|partido|entrega|dentista|doctor|consulta))\b/

/**
 * Quita la frase de mando para que el título quede limpio: "recuérdame que tengo que hacer el
 * inventario de Nova" → "Hacer el inventario de Nova". Se repite porque se encadenan.
 */
const COMMAND_PREFIX =
  /^(?:(?:oye|porfa|por favor)[,\s]+)?(?:recu[eé]rdame(?:\s+que)?|recordarme(?:\s+que)?|acu[eé]rdame(?:\s+que)?|(?:que\s+)?no\s+se\s+me\s+olvide(?:\s+que)?|no\s+olvides(?:\s+que)?|an[oó]ta(?:me|lo)?(?:\s+que)?|ap[uú]nta(?:me|lo)?(?:\s+que)?|agr[eé]ga(?:me)?(?:\s+(?:una|un)\s+(?:tarea|pendiente|recordatorio))?(?:\s+(?:de|para|que))?|a[nñ]ade(?:\s+(?:una|un)\s+(?:tarea|pendiente))?(?:\s+(?:de|para|que))?|(?:pon|ponme|ponle)\s+(?:una|un)\s+(?:tarea|pendiente|recordatorio)(?:\s+(?:de|para|que))?|(?:cr[eé]a(?:me)?\s+)?(?:una\s+)?nueva\s+tarea(?:\s+(?:de|para|que))?|tengo\s+que|hay\s+que|debo|necesito)[,:\s]+/i

export function captureText(text: string): string {
  let out = text.trim()
  for (let i = 0; i < 3; i += 1) {
    const next = out.replace(COMMAND_PREFIX, '')
    if (next === out || !next.trim()) break
    out = next
  }
  // Una tarea que queda sin verbo de hacer ("el inventario de Nova") se deja como la dijo.
  return out.charAt(0).toLocaleUpperCase('es-MX') + out.slice(1)
}

/** Lo mismo a media frase ("esta semana tengo que terminar la práctica"), si no es pregunta. */
const CAPTURE_ANYWHERE = /^(?!(?:que|como|cuanto|cuando|por que|cual)\b).*\b(?:tengo que|hay que|recuerdame|no se me olvide|necesito)\b/

/** Frases que empiezan como una tarea: un verbo en infinitivo ("llamar a mamá", "pagar la luz"). */
const TASK_SHAPE = /^(?:\w+(?:ar|er|ir)(?:le|la|lo|les|me)?|ir|ver)\s/

// ── Varios pedidos en una frase ─────────────────────────────────────────────

/** Verbos con los que empieza un pedido: así se sabe que "y muéstrame…" es otro pedido. */
const COMMAND_START =
  /^(?:muestra\w*|ensena\w*|abre\w*|ve|vete|vamos|llevame|regresa|vuelve|cambia\w*|pon\w*|pasa\w*|usa|activa|borra\w*|elimina\w*|quita\w*|limpia\w*|vacia\w*|mueve\w*|muevela|muevelo|recorre\w*|reprograma\w*|reagenda\w*|pospon\w*|aplaza\w*|adelanta\w*|atrasa\w*|marca\w*|tacha\w*|recuerda\w*|avisa\w*|renombra\w*|deshaz\w*|anota\w*|agrega\w*|agenda\w*|apunta\w*|modo|que|como|cuanto|cuantas|dime|deja)\b/

const SPLIT_RE = /\s*,?\s+(?:y luego|y después|y despues|luego|después|despues|y también|y tambien|también|tambien|y)\s+/i

/**
 * Una frase puede traer varios pedidos ("cambia a modo día y muéstrame mi semana"). Se parte en
 * "y", "luego", "también", pero solo si cada pedido empieza con su verbo: "el viernes entrego el
 * reporte y el martes voy al dentista" sigue siendo una sola captura, y "blanco y negro" un color.
 */
export function parseVoiceCommands(raw: string, now: Date = new Date()): VoiceIntent[] {
  const text = raw.replace(/\s+/g, ' ').trim()
  const whole = parseVoiceCommand(text, now)
  const pieces = text.split(SPLIT_RE).filter(Boolean)
  if (pieces.length < 2) return [whole]

  // Un trozo que no empieza con verbo es parte del anterior ("borra la semana y los pendientes").
  const parts: string[] = []
  for (const piece of pieces) {
    if (parts.length && !COMMAND_START.test(foldSpeech(piece))) parts[parts.length - 1] += ` y ${piece}`
    else parts.push(piece)
  }
  if (parts.length < 2) return [whole]

  const intents = parts.map((part) => parseVoiceCommand(part, now))
  if (intents.every((intent) => intent.kind === 'capture')) return [whole]

  // Capturas seguidas se juntan; dos borrados seguidos se suman ("borra la semana y borra los
  // pendientes"), salvo un "borra todo" que repite el anterior ("límpiame la semana y borra todo").
  const merged: VoiceIntent[] = []
  for (const intent of intents) {
    const last = merged[merged.length - 1]
    if (last?.kind === 'capture' && intent.kind === 'capture') last.text = `${last.text} y ${intent.text}`
    else if (last?.kind === 'clear' && intent.kind === 'clear') {
      if (!intent.all) merged[merged.length - 1] = { kind: 'clear', week: last.week || intent.week, pending: last.pending || intent.pending }
    } else merged.push(intent)
  }
  return merged
}

// ── Editar una tarea por voz, sin IA ────────────────────────────────────────

/** Verbos de mover (con sus formas "muévela", "pásalo", "recórreme"…), ya sin acentos. */
const MOVE_VERB =
  /^(?:mueve|muevela|muevelo|mueveme|pasa|pasala|pasalo|pasame|recorre|recorrela|recorrelo|recorreme|reprograma|reprogramala|reprogramalo|reagenda|reagendala|reagendalo|cambia|cambiala|cambialo|cambiame|adelanta|adelantala|adelantalo|lleva|llevala|llevalo|manda|mandala|mandalo|agenda|agendala|agendalo|programa|programala|programalo|ponla|ponlo|deja|dejala|dejalo)\s+/
const POSTPONE_VERB =
  /^(?:pospon|posponla|posponlo|posponme|posponer|aplaza|aplazala|aplazalo|retrasa|retrasala|retrasalo|atrasa|atrasala|atrasalo|recorre|recorrela|recorrelo|dame)\s+/
/** "La", "lo", "me" al final del verbo: habla de la última tarea ("muévela al viernes"). */
const PRONOUN_VERB = /(?:la|lo)$/

const NUMBER_WORDS: Record<string, number> = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cuarenta_y_cinco: 45, cincuenta: 50, sesenta: 60, noventa: 90,
}

/** "Una hora", "media hora", "hora y media", "30 minutos", "dos horas", "15 min" → minutos. */
export function parseDurationWords(folded: string): { minutes: number; match: string } | null {
  const text = folded.replace(/cuarenta y cinco/g, 'cuarenta_y_cinco')
  if (/\bhora y media\b/.test(text)) return { minutes: 90, match: 'hora y media' }
  if (/\bmedia hora\b/.test(text)) return { minutes: 30, match: 'media hora' }
  const found = /\b(\d+(?:\.\d+)?|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|quince|veinte|treinta|cuarenta_y_cinco|cuarenta|cincuenta|sesenta|noventa)\s+(horas?|minutos?|mins?)\b(\s+y\s+media)?/.exec(text)
  if (!found) return null
  const amount = /^\d/.test(found[1]) ? Number(found[1]) : NUMBER_WORDS[found[1]]
  const hours = found[2].startsWith('hora')
  const minutes = Math.round(hours ? amount * 60 + (found[3] ? 30 : 0) : amount)
  return minutes > 0 ? { minutes, match: found[0].replace('cuarenta_y_cinco', 'cuarenta y cinco') } : null
}

/** Quita artículos y "la tarea de" del nombre de una tarea dicha. */
function taskQuery(words: string): string {
  return words
    .replace(/^(?:la tarea\s+(?:de\s+|del\s+)?|lo de\s+|lo del\s+|el\s+|la\s+|los\s+|las\s+|mi\s+|mis\s+)/, '')
    .replace(/\s+(?:por favor|porfa)$/, '')
    .trim()
}

/**
 * "Mueve el dentista al viernes a las 5": el nombre va antes de un "al", "a", "para" o "hasta",
 * y lo que sigue debe ser un día o una hora. Se prueba de izquierda a derecha.
 */
function moveIntent(folded: string, now: Date): VoiceIntent | null {
  const verb = MOVE_VERB.exec(folded)
  if (!verb) return null
  const verbWord = verb[0].trim()
  const words = folded.slice(verb[0].length).split(' ').filter(Boolean)
  for (let index = 0; index < words.length; index += 1) {
    if (!/^(?:al|a|para|hasta|el|en)$/.test(words[index])) continue
    // "Mueve el dentista…": el "el" del principio es del nombre, no del día.
    if (index === 0 && !PRONOUN_VERB.test(verbWord)) continue
    const target = words.slice(index).join(' ')
    const day = dayFromText(target, now)
    const time = timeFromText(target)
    if (!day && time === null) continue
    const query = taskQuery(words.slice(0, index).join(' '))
    // "Cámbiala…" sin nombre habla de la última tarea; "cambia a las 5" sin nombre no es mover.
    if (!query && !PRONOUN_VERB.test(verbWord) && !/^(?:mueve|pasa|recorre|reprograma|reagenda|adelanta)/.test(verbWord)) return null
    return { kind: 'move', query, dateISO: day ? dayKey(day.date) : null, timeMin: time }
  }
  return null
}

/** "Pospón el examen una hora", "recórrela media hora", "dame 30 minutos más con el reporte". */
function postponeIntent(folded: string): VoiceIntent | null {
  const verb = POSTPONE_VERB.exec(folded)
  if (!verb) return null
  const duration = parseDurationWords(folded)
  if (!duration) return null
  const rest = folded
    .slice(verb[0].length)
    .replace(duration.match, ' ')
    .replace(/\b(?:mas|mas tarde|despues|para despues|con)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { kind: 'postpone', query: taskQuery(rest), minutes: duration.minutes }
}

/** "Recuérdame el dentista 30 minutos antes", "cambia el recordatorio del examen a 10 minutos". */
function reminderIntent(folded: string): VoiceIntent | null {
  if (!/\b(?:recuerdame|recordarme|avisame|recordatorio|aviso)\b/.test(folded)) return null
  const duration = parseDurationWords(folded)
  if (!duration) return null
  // Sin "antes" ni la palabra recordatorio, "recuérdame en una hora llamar a mamá" es una tarea.
  if (!/\b(?:antes|recordatorio|aviso)\b/.test(folded)) return null
  const query = folded
    .replace(duration.match, ' ')
    .replace(/\b(?:recuerdame|recordarme|avisame|ponme|ponle|pon|cambia|cambiale|cambiame|mueve|un|una|el|la|los|las|de|del|al|a|para|recordatorio|aviso|antes|que|me|quiero)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { kind: 'reminder', query, minutes: duration.minutes }
}

/** "Cambia el nombre del examen a Examen final", "renombra el reporte como Reporte de ventas". */
function renameIntent(text: string): VoiceIntent | null {
  const match =
    /^(?:cambia(?:le)?|pon(?:le)?)\s+(?:el\s+)?(?:nombre|t[ií]tulo)\s+(?:de\s+la\s+tarea\s+|del?\s+|a\s+la\s+tarea\s+|a\s+)?(.+?)\s+(?:a|por|como)\s+(.+)$/i.exec(text) ??
    /^renombra\s+(?:la\s+tarea\s+)?(.+?)\s+(?:a|como|por)\s+(.+)$/i.exec(text)
  if (!match) return null
  const title = match[2].trim().replace(/[.]+$/, '')
  return { kind: 'rename', query: taskQuery(foldSpeech(match[1])), title: title.charAt(0).toLocaleUpperCase('es-MX') + title.slice(1) }
}

// ── Preguntas ───────────────────────────────────────────────────────────────

export type AnswerTopic =
  | 'quien'
  | 'ayuda'
  | 'estado'
  | 'sobrecarga'
  | 'siguiente'
  | 'dia'
  | 'libre'
  | 'sueno'
  | 'pendientes'
  | 'cabe'
  | 'consejo-enfoque'
  | 'consejo-estres'
  | 'consejo-animo'
  | 'consejo-descanso'

/** Palabras de su trabajo: tu día, tu semana, tus tareas, tu descanso. Lo demás no le toca. */
const PRODUCTIVITY =
  /\b(?:tarea\w*|semana\w*|dia|dias|hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|agenda\w*|calendario|horario|pendiente\w*|sueno|dorm\w*|desvel\w*|estudi\w*|trabaj\w*|examen\w*|tiempo|hora|horas|productiv\w*|organiz\w*|saturad\w*|sobrecarg\w*|cansad\w*|estres\w*|enfoc\w*|concentr\w*|descans\w*|meta\w*|habito\w*|clase\w*|reunion\w*|junta\w*|entreg\w*|plan\w*|rutina\w*|procrastin\w*|motiv\w*|ocupad\w*|libre|cabe|alcanza|aura|aora|app|aplicacion|ayuda\w*|puedes|sigue|toca)\b/

/** Pedidos de algo que no es organizar ("dame una receta", "cuéntame un chiste"). */
const REQUEST_VERB = /^(?:dame|dime|cuentame|explicame|ensename|recomiendame|escribe\w*|traduce\w*|busca\w*|investiga\w*|haz\w*|que es|quien es|quien fue|como se hace|como hago|como se dice|canta\w*)\b/

const APP_WORDS = /\b(?:modo|tema|tono|color|colores|app|aplicacion|pantalla|apariencia|fondo|oscuro|claro|noche|dia)\b/
const CHANGE_ANY = /^(?:cambia\w*|pon\w*|pasa\w*|usa|activa|quiero|hazla|hazlo|deja\w*|me gustaria|prefiero)\b/

function looksLikeQuestion(text: string, folded: string): boolean {
  return (
    /^\s*¿|\?\s*$/.test(text) ||
    /^(?:que|como|cuanto|cuanta|cuantas|cuantos|cuando|donde|por que|para que|cual|cuales|quien|estoy|voy|tengo|me cabe|hay|puedo|deberia|crees|sabes|es bueno|esta bien)\b/.test(folded)
  )
}

/** La pregunta, si se contesta con los datos de la app; si no, null (la IA o "no me toca"). */
function answerIntent(text: string, folded: string, now: Date): VoiceIntent | null {
  const day = dayFromText(folded, now)
  const answer = (topic: AnswerTopic, withDay = false): VoiceIntent => ({
    kind: 'answer',
    topic,
    text,
    ...(withDay ? { dateISO: dayKey(day ? day.date : now) } : {}),
  })
  if (/\b(?:quien eres|como te llamas|que eres)\b/.test(folded)) return answer('quien')
  if (/\b(?:que puedes hacer|que sabes hacer|en que me (?:ayudas|puedes ayudar)|que haces|como funcionas|que te puedo (?:pedir|decir)|comandos)\b/.test(folded) || folded === 'ayuda') {
    return answer('ayuda')
  }
  if (/\b(?:me cabe|cabe|me da tiempo|alcanzo a|tengo tiempo (?:de|para))\b/.test(folded)) return answer('cabe')
  if (/\b(?:que pasa si|si me|que hago si|y si)\b.*\b(?:saturo|satura|sobrecargo|paso|alcanza|alcanzo|da tiempo)\b|\bque es la sobrecarga\b/.test(folded)) {
    return answer('sobrecarga')
  }
  if (/\b(?:que sigue|que me toca ahora|que hago ahora|que tengo ahora|siguiente tarea|que viene)\b/.test(folded)) return answer('siguiente')
  if (/\b(?:tiempo libre|horas libres|cuanto (?:tiempo )?(?:me queda|tengo libre)|tengo tiempo libre|estoy libre)\b/.test(folded)) {
    return answer('libre', true)
  }
  if (/\b(?:dormi|duermo|dormido|sueno|dormir|desvel\w*)\b/.test(folded)) return answer('sueno')
  if (/\b(?:pendientes|sin acomodar)\b/.test(folded) && !day) return answer('pendientes')
  if (/\b(?:que tengo|que hay|que me toca|cuantas tareas|como esta mi dia|como viene|como va mi dia|mi agenda)\b/.test(folded)) {
    return answer('dia', true)
  }
  if (/\b(?:concentr\w*|enfoc\w*|distra\w*)\b/.test(folded)) return answer('consejo-enfoque')
  if (/\b(?:estres\w*|ansie\w*|abrumad\w*|agobiad\w*|presion\w*)\b/.test(folded)) return answer('consejo-estres')
  if (/\b(?:procrastin\w*|flojera|no tengo ganas|motivac\w*|desmotiv\w*)\b/.test(folded)) return answer('consejo-animo')
  if (/\b(?:cansad\w*|agotad\w*|descans\w*)\b/.test(folded)) return answer('consejo-descanso')
  if (/\b(?:como voy|como estoy|estoy bien|voy bien|como va (?:mi |la )?semana|como me ves|saturad\w*|muy cargad\w*|ocupad\w*|sobrecargad\w*)\b/.test(folded)) {
    return answer('estado')
  }
  return null
}

/** "Límpiame mi semana", "borra todos los pendientes", "borra toda la semana y los pendientes". */
function clearIntent(folded: string): VoiceIntent | null {
  if (!/^(?:limpia|limpiame|borra|borrame|elimina|eliminame|quita|quitame|vacia|vaciame)\b/.test(folded)) return null
  const week = /\b(semana|calendario|agenda)\b/.test(folded)
  const pending = /\bpendientes\b/.test(folded)
  const everything = /\b(todo|todas las tareas|todas mis tareas)\b/.test(folded) && !week && !pending
  if (!week && !pending && !everything) {
    // "Borra la tarea del dentista": una sola, buscada por su título.
    const one = /^\w+\s+(?:la tarea\s+(?:de\s+|del\s+)?|lo de\s+|la\s+|el\s+)?(.+)$/.exec(folded)
    return one ? { kind: 'remove', query: one[1] } : null
  }
  return { kind: 'clear', week: week || everything, pending: pending || everything, ...(everything ? { all: true } : {}) }
}

/**
 * "Cambia la aplicación a tono azul", "modo día", "cámbiale a modo noche", "pon la app en claro".
 * El modo se reconoce en cualquier parte de una frase corta; el color, con un verbo de cambiar o
 * una palabra de la app (tono, color, tema…).
 */
function lookIntent(folded: string): VoiceIntent | null {
  const words = folded.split(' ').length
  if (words > 12) return null
  const changing = CHANGE_VERB.test(folded) || CHANGE_ANY.test(folded) || /^(?:modo|tono|color|tema)\b/.test(folded)
  const appish = /\b(?:app|aplicacion|pantalla|tema|todo)\b/.test(folded)
  if (/\bmodo\s+(?:de\s+)?(?:dia|claro|luz)\b|\btema claro\b|\b(?:en|a)\s+(?:claro|modo claro)$/.test(folded) && (changing || appish || words <= 4)) {
    return { kind: 'theme', theme: 'claro', say: 'Listo, modo día' }
  }
  if (/\bmodo\s+(?:de\s+)?(?:noche|oscuro)\b|\btema oscuro\b|\b(?:en|a)\s+(?:oscuro|modo oscuro)$/.test(folded) && (changing || appish || words <= 4)) {
    return { kind: 'theme', theme: 'oscuro', say: 'Listo, modo noche' }
  }
  if (/\bmodo\s+(?:automatico|del sistema|sistema)\b/.test(folded) && (changing || appish || words <= 4)) {
    return { kind: 'theme', theme: 'sistema', say: 'Listo, sigo el modo de tu sistema' }
  }
  if (/\b(tono|color|colores|estilo|tema|aplicacion|app|pantalla)\b/.test(folded) || changing) {
    const found = PALETTE_WORDS.find(([pattern]) => pattern.test(folded))
    // "Pon la tarea de pintar la casa de azul" no es cambiar el color de la app.
    if (found && !/\btarea\b/.test(folded)) return { kind: 'palette', palette: found[1], say: `Listo, en ${found[2]}` }
  }
  return null
}

function dayTarget(target: string, now: Date): VoiceIntent | null {
  if (!DAY_WORD.test(target) && !/^(?:dia)$/.test(target)) return null
  const at = (date: Date, say: string): VoiceIntent => ({ kind: 'navigate', to: `/dia/${dayKey(date)}`, say })
  if (/\bpasado manana\b/.test(target)) return at(addDays(startOfDay(now), 2), 'Así va pasado mañana')
  if (/\bmanana\b/.test(target)) return at(addDays(startOfDay(now), 1), 'Así va mañana')
  if (/^(?:dia|dia de hoy|hoy)$/.test(target) || /\b(?:de|del|para)\s+hoy$/.test(target)) return at(now, 'Así va tu día')
  const weekday = /\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.exec(target)
  if (weekday) {
    const found = dayFromText(`el ${weekday[1]}`, now)
    if (found) return at(found.date, `Así va el ${weekday[1].replace('miercoles', 'miércoles').replace('sabado', 'sábado')}`)
  }
  return null
}
