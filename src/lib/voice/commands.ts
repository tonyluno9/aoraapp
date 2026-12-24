import { addDays, dayKey, startOfDay } from '../dates'
import { analyzePhrase, dayFromText, timeFromText } from '../parser'
import type { Category, NudgeLevel, ProfileUpdate, TransportModeId } from '../types'
import { isQuestion } from '../ai/askRules'
import { REARRANGE_EXISTING, isReplanRequest } from '../ai/replanRules'
import type { PaletteId } from '../palettes'
import type { ThemePreference } from '../theme'
import { detectPreset, type PresetAnswers, type PresetId } from '../presets'
import { detectCatalog } from '../presetCatalog'
import type { AppOrder } from './orders'
import { viewDayRoute } from './viewDay'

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
  | {
      kind: 'clear'
      week: boolean
      pending: boolean
      /** "Borra todas las tareas": antes de borrar pregunta si también las pasadas. */
      all?: boolean
      dateISO?: string
      /** Todas las que vienen (cualquier fecha) y las pendientes. */
      future?: boolean
      /** También las que ya pasaron (hechas o no). */
      past?: boolean
    }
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
  | {
      kind: 'move'
      query: string
      dateISO: string | null
      timeMin: number | null
      /** "En la tarde": se busca hueco en esa parte del día (no una hora fija). */
      part?: DayPart
      /** "Después del entrenamiento": empieza cuando termina eso. */
      after?: string
      /** "Pon la lavadora mañana": si no hay tarea con ese nombre, es algo nuevo que anotar. */
      captureIfMissing?: string
    }
  /** "Pospón el examen una hora", "recórrela 30 minutos". */
  | { kind: 'postpone'; query: string; minutes: number }
  /** "Recuérdame el dentista 30 minutos antes", "cambia el recordatorio del examen a 10 minutos". */
  | { kind: 'reminder'; query: string; minutes: number }
  /** "Cambia el nombre del examen a Examen final". */
  | { kind: 'rename'; query: string; title: string }
  /** Una pregunta que se contesta sin IA con los datos de la app (src/lib/voice/answers.ts). */
  | { kind: 'answer'; topic: AnswerTopic; dateISO?: string; part?: DayPart; text: string }
  /** Algo que no es de su trabajo ("dame una receta"): lo dice y recuerda qué sí hace. */
  | { kind: 'offtopic' }
  /** Solo decir algo (el respaldo cuando Haiku no está: "No encontré «turno»…"). */
  | { kind: 'say'; text: string }
  /** "Apaga la voz", "háblame": que conteste en voz alta o no. */
  | { kind: 'voice-replies'; on: boolean }
  /** "Recórreme todo una hora": lo que queda de ese día, N minutos más tarde. */
  | { kind: 'shift'; minutes: number; dateISO: string }
  /** "Hoy me levanto a las 10", "hoy no puedo después de las 6": cambia el día y re-acomoda. */
  | { kind: 'day-change'; updates: ProfileUpdate[] }
  /** "Acomódame hoy": lo de ese día que ya pasó o se encima va a sus horas libres. */
  | { kind: 'tidy-day'; dateISO: string }
  /** "Quiero ir al gym 3 veces por semana": una meta que avanza sola (src/lib/goals.ts). */
  | { kind: 'goal'; text: string; days?: number[]; preferredMin?: number }
  /** "Recomiéndame una hora para ir al gimnasio" (src/lib/recommend.ts, docs/18). */
  | { kind: 'recommend'; activity: string; days?: number[]; count?: number }
  /** "Solo esta semana": agenda las sesiones que recomendó Aura. */
  | { kind: 'add-sessions'; title: string; category: Category; durationMin: number; slots: string[] }
  /** Respuesta a "¿en qué vas a ir al gimnasio?" (docs/06 §1b). */
  | { kind: 'trip-mode'; placeId: string; mode: TransportModeId }
  /** "Quiero empezar a ir al gimnasio": la conversación del preset (docs/19), con lo ya contestado. */
  | { kind: 'preset'; preset: PresetId; answers: PresetAnswers }
  /** Una orden de la app que solo escribe Haiku (editar tareas, ajustes, metas, lugares: orders.ts). */
  | { kind: 'app'; order: AppOrder }
  /** Varias órdenes que se hacen juntas (lo que confirmaste con "sí"). */
  | { kind: 'batch'; intents: VoiceIntent[] }
  /** Lo que confirmaste de un cambio grande de Aura (src/lib/chat/agent.ts). */
  | { kind: 'do'; run: () => Promise<string> }
  /** "¿Cómo voy con mis metas?". */
  | { kind: 'goals' }
  /** "Avísame menos", "no me avises", "avísame más": qué tanto avisa Aura por su cuenta. */
  | { kind: 'nudges'; level: NudgeLevel }
  /**
   * Reorganizar lo que ya tiene con IA ("regrésalas a hoy y ponlas cuando esté disponible").
   * `updates`: lo del día que se aplica antes ("me levanto a las 10").
   */
  | { kind: 'replan'; text: string; updates: ProfileUpdate[]; fromISO?: string; toISO?: string; fromCandidates?: string[] }
  /** "Mueve todas las tareas del martes a hoy": todo un día a otro, a la misma hora. */
  | { kind: 'move-day'; fromISO: string; toISO: string }
  /** No está claro qué quiere: pregunta con dos o tres opciones. */
  | { kind: 'clarify'; question: string; options: Array<{ label: string; intent: VoiceIntent }> }
  /**
   * Las reglas no lo entendieron: se le pregunta a Haiku (src/lib/voice/auraAI.ts). Si la IA no
   * está disponible (sin internet, sin cuota, modo local), se hace `fallback`.
   */
  | {
      kind: 'ai'
      text: string
      fallback: VoiceIntent
      /** Lo que entendieron las reglas cuando Haiku solo lo revisa: sin IA se hace esto. */
      fallbacks?: VoiceIntent[]
    }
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
  // Lo que sigue, con sus acentos: lo que viene después de su nombre en el original. Se busca
  // palabra por palabra (contar palabras del texto doblado falla con "10:00", que se parte en dos).
  const original = text.replace(/\s+/g, ' ').trim().split(' ')
  const at = original.findIndex((word, index) => index <= 3 && /^(?:aura|aora|ahura|laura)$/.test(foldSpeech(word)))
  const rest = at === -1 || !match[1] ? '' : original.slice(at + 1).join(' ')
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
  { to: '/metas', say: 'Aquí están tus metas', words: /\b(metas|objetivos)\b/ },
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
  { to: '/resumen', say: 'Aquí está tu resumen', words: /\b(tablero)\b/ },
  { to: '/hoy', say: 'Aquí está el chat', words: /\b(inicio|pantalla principal|principio|chat|platica|conversacion)\b/ },
]

/** Verbos de "llévame a": si la frase empieza así, es para moverse, no una tarea. */
const NAV_VERB =
  /^(?:muestrame|muestra|ensename|abre|abreme|abrir|quiero ver|ver|pon|ponme|mostrar|mira|dame|(?:ve|vete|vamos|llevame|regresa|vuelve|ir)(?: al| a)?)\b\s*/

const STOP_RE = /^(?:deja de escuchar|ya no escuches|no me escuches|apagate|apaga la escucha|para de escuchar|silencio)$/
const CANCEL_RE = /^(?:nada|cancela|cancelar|olvidalo|olvida eso|no|ya no|ninguno|nada mas|mejor no|ya no quiero nada|no importa|dejalo asi|dejalo|olvidate|asi dejalo|no gracias)$/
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

/**
 * Lo que el dictado suele escribir mal en los pedidos ("muévelas" → "muelas", "acomódalas" →
 * "acomo a las", "pásalas para hoy" → "pasa las para hoy"). Solo toca formas que no son otra cosa.
 */
export function fixDictation(folded: string): string {
  return folded
    .replace(/\bmuelas\b/g, 'muevelas')
    // "Quiero que muevas…", "¿puedes mover…?": la orden directa.
    .replace(/^(?:(?:oye|aura)\s+)?(?:quiero que|necesito que|me puedes|puedes|podrias|me podrias)\s+(muevas|mover|pases|pasar|cambies|cambiar|recorras|recorrer)\b/, (_, verb: string) =>
      verb.startsWith('muev') || verb === 'mover' ? 'mueve' : verb.startsWith('pas') ? 'pasa' : verb.startsWith('cambi') ? 'cambia' : 'recorre',
    )
    .replace(/\bacomo(?:da)? a las\b/g, 'acomodalas')
    .replace(/\bacomoda las\b(?! tareas)/g, 'acomodalas')
    .replace(
      /\b(mueve|pasa|regresa|devuelve|cambia|pon|deja|manda|lleva)\s+(las|los)\b(?=\s+(?:para|a|al|hacia|en|todas|todos|hoy|manana|pasado|lunes|martes|miercoles|jueves|viernes|sabado|domingo|despues)\b)/g,
      '$1$2',
    )
}

export function parseVoiceCommand(raw: string, now: Date = new Date()): VoiceIntent {
  const text = raw.replace(/\s+/g, ' ').trim()
  const folded = fixDictation(foldSpeech(text))
  if (!folded) return { kind: 'empty' }
  if (STOP_RE.test(folded)) return { kind: 'stop' }
  if (CANCEL_RE.test(folded)) return { kind: 'cancel' }
  if (UNDO_RE.test(folded)) return { kind: 'undo' }
  // "Agrega a pendientes que…", "pon en mi lista…": se anota (no se abre la pantalla de pendientes).
  // Va la frase entera: el intérprete limpia el título y, sin día, le da hora en esta semana.
  if (LIST_ADD.test(folded)) return { kind: 'capture', text }
  // "Muéstrame ayer", "ahora abre el lunes pasado", "el martes de esta semana" (viewDay.ts).
  const view = viewDayRoute(folded, now)
  if (view) return { kind: 'navigate', ...view }
  // "Quiero empezar a ir al gimnasio": Aura pregunta lo que falta y arma la rutina (docs/19).
  const preset = detectPreset(text) ?? detectCatalog(text)
  if (preset) return { kind: 'preset', ...preset }

  const clear = clearIntent(folded, now)
  if (clear) return clear

  const look = lookIntent(folded)
  if (look) return look

  const moveDay = moveDayIntent(folded, now)
  if (moveDay) return moveDay

  const tidy = tidyDayIntent(folded, now)
  if (tidy) return tidy

  const everyday = everydayIntent(text, folded, now)
  if (everyday) return everyday

  const edit = renameIntent(text) ?? reminderIntent(folded) ?? postponeIntent(folded) ?? moveIntent(folded, now, text)
  // "Mueve todo para el viernes": "todo" no es una tarea que se llame así. Lo entiende Haiku con
  // la agenda a la vista, en lugar de contestar "no encontré todo".
  if (edit && 'query' in edit && /^(?:todo|todas|todos)\b/.test(foldSpeech(edit.query))) return { kind: 'ai', text, fallback: { kind: 'ask', text } }
  if (edit) return edit

  const complete = /^(?:marca(?:me|la|lo)?|pon(?:me|la|lo)?|tacha(?:me|la|lo)?)\s+(?:como\s+)?(?:hecha|hecho|terminada|terminado|lista|listo)\s*(?:la tarea\s+|la\s+|el\s+|lo de\s+)?(.*)$/.exec(folded) ??
    /^(?:ya\s+)?(?:termine|acabe|hice)\s+(?:la tarea\s+|la\s+|el\s+|lo de\s+)?(.+)$/.exec(folded) ??
    // "marca Comprar despensa como hecha": así lo escribe Haiku (docs/04 §2b).
    /^(?:marca|tacha)\s+(?:la tarea\s+)?(.+?)\s+como\s+(?:hecha|hecho|terminada|terminado|lista|listo)$/.exec(folded)
  if (complete) return { kind: 'complete', query: complete[1].trim() }

  // "Las tareas de hoy regrésalas a hoy y ponlas en un horario en que esté disponible": habla de
  // tareas que ya tiene, así que no es anotar algo nuevo. Lo del día ("me levanto a las 10") se
  // aplica aquí; lo demás lo reorganiza el asistente de la semana con IA.
  if (REARRANGE_EXISTING.test(folded) && !looksLikeQuestion(text, folded)) {
    // A dónde y de dónde ("no las cambies para el martes, regrésalas a hoy"), sin IA.
    const days = rearrangeDays(folded, now)
    // "Hoy me levanto a las 10": el día va junto a "me levanto"; si no lo dice, es el día a donde
    // las lleva (la frase se parte en comas y el "hoy" puede quedar lejos).
    const wake = /\b(?:(hoy|pasado manana|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\s+)?me\s+(?:levanto|despierto|voy\s+a\s+(?:levantar|despertar))\s+(?:como\s+)?a\s+las?\s+[^,.;]+/.exec(
      folded.replace(/\b(?:de|en|por)\s+la\s+manana\b/g, 'DLM'),
    )
    let updates: ProfileUpdate[] = []
    if (wake) {
      const clause = wake[0].replace(/^\S+\s+(?=me\s)/, '').replace(/DLM/g, 'de la manana')
      const dayWord = wake[1] ?? (days?.toISO ? null : 'hoy')
      const parsed = analyzePhrase(dayWord ? `${dayWord} ${clause}` : clause, now).profileUpdates
      updates = parsed
        .map((update): ProfileUpdate =>
          update.kind === 'disponibilidad-dia' && !wake[1] && days?.toISO ? { ...update, date: days.toISO } : update,
        )
        .filter((update) => update.kind === 'disponibilidad-dia' || update.kind === 'bloqueo-dia')
      // Sin día y en presente ("me levanto a las 10") pero llevándolas a un día: es de ese día.
      if (!updates.length && days?.toISO) {
        const wakeMin = parsed.find((update): update is Extract<ProfileUpdate, { kind: 'despertar' }> => update.kind === 'despertar')
        if (wakeMin) updates = [{ kind: 'disponibilidad-dia', date: days.toISO, startMin: wakeMin.wakeMin }]
      }
    }
    return { kind: 'replan', text, updates, ...(days ?? {}) }
  }

  // "Hoy me levanto a las 10", "hoy no puedo después de las 6", "el sábado no puedo": cambia el
  // día y lo que quedó fuera se vuelve a acomodar, sin abrir la hoja (src/lib/dayChange.ts).
  const dayChange = dayChangeIntent(text, now)
  if (dayChange) return dayChange

  // "Recuerda que Nova es mi tienda", "ten en cuenta que estudio mejor de noche", "olvida lo de
  // mi hermano": algo que Aura debe saber (o dejar de saber), no una tarea. Lo decide Haiku con
  // lo que ya sabe (docs/09 §4.4b); sin IA no se anota como tarea.
  if (MEMORY_START.test(folded)) {
    return { kind: 'ai', text, fallback: { kind: 'say', text: 'Para recordarlo necesito conexión. Dímelo otra vez en un momento.' } }
  }

  // Metas (docs/17 §3.3): "quiero ir al gym 3 veces por semana", "mi meta es leer diario",
  // "meta: aprobar cálculo para el 12 de diciembre". Y "¿cómo voy con mis metas?".
  if (GOALS_STATUS.test(folded)) return { kind: 'goals' }
  // "Recomiéndame una hora para ir al gimnasio", "¿a qué hora me conviene correr?" (docs/18).
  const recommend = recommendIntent(folded)
  if (recommend) return recommend
  // "¿Qué hiciste?", "lo que cambiaste": el registro de Aura (docs/17 §3.4).
  if (WHAT_DID_YOU_DO.test(folded)) return { kind: 'navigate', to: '/aura', say: 'Aquí está todo lo que hice' }
  const nudges = NUDGE_WORDS.find((item) => item.pattern.test(folded))
  if (nudges) return { kind: 'nudges', level: nudges.level }
  if (GOAL_START.test(folded) || (GOAL_WANT.test(folded) && GOAL_RHYTHM.test(folded))) return { kind: 'goal', text }

  // "Recuérdame que…", "tengo que…", "hay que…", "apunta…": es algo que anotar, sin preguntar.
  // Si empieza con una orden ("mueve lo que tengo que hacer…"), no.
  const order = ORDER_START.test(folded)
  if (CAPTURE_INTENT.test(folded) || (!order && CAPTURE_ANYWHERE.test(folded))) return { kind: 'capture', text: captureText(text) }

  // Una orden sobre la agenda que las reglas no entendieron ("acomoda todo mi día que ya se me
  // hizo tarde"): la decide Haiku con la agenda a la vista. Sin IA, Aura dice que no entendió;
  // nunca la anota como una tarea que se llame así.
  if (order && !looksLikeQuestion(text, folded)) return { kind: 'ai', text, fallback: { kind: 'unknown' } }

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

/**
 * Órdenes sobre lo que ya tiene: con estos verbos al principio (en imperativo, no en infinitivo:
 * "organiza mi día" es una orden, "organizar el cuarto" una tarea) no se anota una tarea nueva
 * sin que Haiku lo decida.
 */
const ORDER_START =
  /^(?:(?:oye|aura|porfa|por favor|bueno|a ver|ahora)\s+)*(?:(?:acomoda|reacomoda|organiza|reorganiza|ordena|arregla|mueve|borra|elimina|cancela|reprograma|reagenda|pospon|aplaza|recorre|despeja|libera|vacia|regresa|devuelve|adelanta|atrasa)(?:me|te|la|las|lo|los|le|les|mel[ao]s?)?|pasa(?:me|las|los)?\s+(?:todo|todas|todos|las|los|mis)|cambia(?:me|las|los)?\s+(?:todo|todas|todos|mis))\b/

/** Pedir una hora recomendada: "recomiéndame una hora para…", "¿a qué hora me conviene…?". */
const RECOMMEND =
  /\b(?:recomiendame|recomienda(?:me)?|sugiereme|sugiere(?:me)?|aconsejame)\b.*\b(?:hora|horario|horarios|momento|dias?)\b|\b(?:a que hora|que hora|que horario|que dias?)\s+(?:me conviene|es mejor|seria mejor|puedo|podria|deberia|me queda|me recomiendas|me sugieres)\b/
const RECOMMEND_DAYS: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 }

function recommendIntent(folded: string): VoiceIntent | null {
  if (!RECOMMEND.test(folded)) return null
  const days = Array.from(
    new Set([...folded.matchAll(/\b(lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)\b/g)].map((match) => RECOMMEND_DAYS[match[1].replace(/s$/, '')] ?? RECOMMEND_DAYS[match[1]])),
  ).filter((day) => day !== undefined)
  const countMatch = /\b(\d+|una|dos|tres|cuatro|cinco|seis)\s+(?:veces|dias)\b/.exec(folded)
  const words: Record<string, number> = { una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 }
  const count = countMatch ? (/^\d+$/.test(countMatch[1]) ? Number(countMatch[1]) : words[countMatch[1]]) : undefined
  const activity = folded
    .replace(/^(?:(?:oye|aura|bueno|porfa)\s+)*/, '')
    .replace(/\b(?:recomiendame|recomienda(?:me)?|sugiereme|sugiere(?:me)?|aconsejame|dime)\s+(?:una |un |la mejor |el mejor |que |a que |los mejores |las mejores )?(?:horarios|horario|horas|hora|momentos|momento|dias|dia)\b(?:\s+(?:para|de|en que|en))?/g, ' ')
    .replace(/\b(?:a que hora|que hora|que horario|que dias?)\s+(?:me conviene|es mejor|seria mejor|puedo|podria|deberia|me queda bien|me queda|me recomiendas|me sugieres)\b/g, ' ')
    .replace(/\b(?:quiero|quisiera|me gustaria|voy a)\s+(?:empezar a |comenzar a |ponerme a )?/g, ' ')
    .replace(/\b(?:el |los |las )?(?:lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)\b/g, ' ')
    .replace(/\b(?:\d+|una|dos|tres|cuatro|cinco|seis)\s+(?:veces|dias)(?:\s+(?:a la|por|cada|en la|a|x|de la)\s+semana)?\b/g, ' ')
    .replace(/\b(?:estos dias|esta semana|en la semana|para ir|por favor|porfa)\b/g, ' ')
    .replace(/\b(?:y|para|de)\s*$/g, ' ')
    .replace(/^\s*(?:y|para|de|a)\b/, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+(?:y|para|de|a)$/, '')
    // "…ir al gimnasio, recomiéndame una hora para ir": el "ir" del final sobra.
    .replace(/\s+(?:ir|hacerlo|ir a hacerlo)$/, '')
  if (activity.length < 3) return null
  return { kind: 'recommend', activity, ...(days.length ? { days } : {}), ...(count ? { count } : {}) }
}

const WHAT_DID_YOU_DO =
  /^(?:(?:oye|aura)\s+)*(?:que (?:hiciste|has hecho|cambiaste|moviste)|(?:muestrame |dime |ensename )?lo que (?:hiciste|has hecho|cambiaste|moviste)|(?:muestrame |abre )?tu (?:registro|actividad))\b/
/** Qué tanto avisa Aura por su cuenta (docs/17 §3.4). */
const NUDGE_WORDS: Array<{ pattern: RegExp; level: NudgeLevel }> = [
  { pattern: /^(?:ya )?no me (?:avises|mandes avisos|mandes notificaciones)(?: nada| por tu cuenta)?$|^(?:apaga|quita|desactiva) (?:tus |los )?avisos(?: de aura)?$/, level: 'apagado' },
  { pattern: /^(?:avisame|avisame un poco|mandame) (?:menos|poquito|menos avisos)$|^(?:menos avisos|avisame poco)$/, level: 'poco' },
  { pattern: /^(?:avisame|mandame) (?:mas|mas seguido|mas avisos)$|^(?:mas avisos|avisame todo)$/, level: 'mucho' },
  { pattern: /^(?:prende|enciende|activa|vuelve a poner) (?:tus |los )?avisos(?: de aura)?$|^avisame normal$/, level: 'normal' },
]

/** "Mi meta es…", "nueva meta", "meta: …", "quiero aprobar…", "me propongo…". */
const GOAL_START =
  /^(?:(?:oye|aura|bueno|porfa|por favor)\s+)*(?:mi meta es|mi objetivo es|tengo (?:la|como) meta|nueva meta|meta\b|ponme (?:como |una )?meta|me propongo|quiero lograr|quiero (?:aprobar|aprender|bajar de peso|dejar de|prepararme para))\b/
/** "Quiero…", "voy a…", "quiero empezar a…" con un ritmo: entonces es meta, no una tarea. */
const GOAL_WANT = /^(?:(?:oye|aura|bueno)\s+)*(?:quiero|voy a|quisiera|me gustaria|tengo que)\b/
const GOAL_RHYTHM = /\b(?:\d+|una|dos|tres|cuatro|cinco|seis|siete)\s+(?:veces|dias)\s+(?:a la|por|cada|en la|a|x|de la)\s+semana\b|\b(?:todos los dias|diario|diariamente|cada dia|entre semana)\b/
const GOALS_STATUS = /\b(?:como voy|como van|que tal voy|que tal van|mi avance|mis avances)\b.*\bmetas?\b|^(?:mis metas|muestrame mis metas|ver mis metas|abre mis metas)$/

/** Datos para que Aura los recuerde u olvide (no "recuérdame…", que es una tarea). */
const MEMORY_START =
  /^(?:(?:oye|aura|porfa|por favor)\s+)*(?:(?:recuerda|acuerdate|ten en cuenta|toma en cuenta|que no se te olvide|no se te olvide|apuntate|guarda)\s+(?:que|de que)\b|(?:olvida|olvidate|ya no recuerdes)\b|(?:aprende|aprendete)\s+que\b)/

/** ¿Es una orden sobre la agenda y no algo que anotar? (la hoja de captura se la pasa a Aura). */
export function isAgendaOrder(text: string): boolean {
  const folded = fixDictation(foldSpeech(text))
  // "Recuerda que Nova es mi tienda" tampoco es una tarea: es para la memoria de Aura.
  return ORDER_START.test(folded) || MEMORY_START.test(folded)
}

/** "Agrega a (mis) pendientes que…", "pon en mi lista…": anotar, con algo después. */
const LIST_ADD =
  /^(?:(?:oye|aura|porfa|por favor)\s+)*(?:agreg\w*|anad\w*|anot\w*|apunt\w*|pon\w*|mete\w*|guarda\w*)\s+(?:a|en)\s+(?:mis\s+|los\s+|mi\s+|la\s+)?(?:pendientes|lista|tareas)\b(?:\s+de\s+(?:pendientes|tareas|cosas))?\s+(?:que\s+)?\S/

/** Pedidos de anotar algo: "recuérdame que…", "tengo que…", "apunta…", "no se me olvide…". */
const CAPTURE_INTENT =
  /^(?:recuerdame|recordarme|acuerdame|recordatorio\s+(?:de|para)|no se me olvide|que no se me olvide|no olvides|no me dejes olvidar|tengo que|tengo pendiente|hay que|debo|necesito|ocupo|anota\w*|apunta\w*|agrega\w*|anade\w*|agenda\w*|crea\w*\s+(?:una|un)\s+(?:tarea|recordatorio|pendiente|cita|evento)|nueva tarea|tarea|pendiente|(?:pon|ponme|ponle)\s+(?:una|un)\s+(?:tarea|recordatorio|pendiente|cita|evento)|quiero\s+(?:hacer|ir|ver|estudiar|terminar|entregar|llamar|comprar|pagar|limpiar|leer|escribir|practicar)|voy a|tengo\s+(?:cita|junta|reunion|examen|clase|clases|partido|entrega|dentista|doctor|consulta))\b/

/**
 * Quita la frase de mando para que el título quede limpio: "recuérdame que tengo que hacer el
 * inventario de Nova" → "Hacer el inventario de Nova". Se repite porque se encadenan.
 */
const COMMAND_PREFIX =
  /^(?:(?:oye|aura|porfa|por favor)[,\s]+)*(?:(?:agr[eé]ga(?:me)?(?:lo)?|a[nñ]ade(?:me)?|an[oó]ta(?:me|lo)?|ap[uú]nta(?:me|lo)?|p[oó]n(?:me|lo)?|m[eé]te(?:me|lo)?|gu[aá]rda(?:me|lo)?)\s+(?:a|en)\s+(?:mis\s+|los\s+|mi\s+|la\s+)?(?:pendientes|lista(?:\s+de\s+(?:pendientes|tareas|cosas))?|tareas)(?:\s+que)?|recu[eé]rdame(?:\s+que)?|recordarme(?:\s+que)?|acu[eé]rdame(?:\s+que)?|(?:que\s+)?no\s+se\s+me\s+olvide(?:\s+que)?|no\s+olvides(?:\s+que)?|an[oó]ta(?:me|lo)?(?:\s+que)?|ap[uú]nta(?:me|lo)?(?:\s+que)?|agr[eé]ga(?:me)?(?:\s+(?:una|un)\s+(?:tarea|pendiente|recordatorio))?(?:\s+(?:de|para|que))?|a[nñ]ade(?:\s+(?:una|un)\s+(?:tarea|pendiente))?(?:\s+(?:de|para|que))?|(?:pon|ponme|ponle)\s+(?:una|un)\s+(?:tarea|pendiente|recordatorio)(?:\s+(?:de|para|que))?|cr[eé]a(?:me)?\s+(?:una|un)\s+(?:nueva\s+|nuevo\s+)?(?:tarea|pendiente|recordatorio)(?:\s+(?:de|para|que))?|(?:cr[eé]a(?:me)?\s+)?(?:una\s+)?nueva\s+tarea(?:\s+(?:de|para|que))?|tengo\s+que|hay\s+que|debo|necesito)[,:\s]+/i

/**
 * Lo que une el mando con el nombre de la tarea: "agrega una tarea que sea checar los
 * clickers", "…que se llame…", "…que diga…", "…llamada…", "…con el nombre de…".
 */
const NAME_LINK =
  /^(?:que\s+)?(?:sea|diga|dice|se\s+llame|se\s+titule|llamad[ao]|titulad[ao]|con\s+(?:el\s+)?(?:nombre|t[ií]tulo)(?:\s+de)?|de\s+nombre)[,:\s]+/i

export function captureText(text: string): string {
  let out = text.trim()
  for (let i = 0; i < 3; i += 1) {
    const next = out.replace(COMMAND_PREFIX, '')
    if (next === out || !next.trim()) break
    const linked = next.replace(NAME_LINK, '')
    out = linked.trim() ? linked : next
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
  /^(?:muestra\w*|ensena\w*|abre\w*|ve|vete|vamos|llevame|regresa|vuelve|cambia\w*|pon\w*|pasa\w*|usa|activa|borra\w*|elimina\w*|quita\w*|limpia\w*|vacia\w*|mueve\w*|muevela|muevelo|recorre\w*|reprograma\w*|reagenda\w*|pospon\w*|aplaza\w*|adelanta\w*|atrasa\w*|marca\w*|tacha\w*|recuerda\w*|avisa\w*|renombra\w*|deshaz\w*|anota\w*|agrega\w*|agenda\w*|apunta\w*|modo|color|tema|tono|que|como|cuanto|cuantas|dime|deja)\b/

const SPLIT_RE = /\s*,?\s+(?:y luego|y después|y despues|luego|después|despues|y también|y tambien|también|tambien|y)\s+/i

/**
 * Una frase puede traer varios pedidos ("cambia a modo día y muéstrame mi semana"). Se parte en
 * "y", "luego", "también", pero solo si cada pedido empieza con su verbo: "el viernes entrego el
 * reporte y el martes voy al dentista" sigue siendo una sola captura, y "blanco y negro" un color.
 */
export function parseVoiceCommands(raw: string, now: Date = new Date()): VoiceIntent[] {
  const text = raw.replace(/\s+/g, ' ').trim()
  const whole = parseVoiceCommand(text, now)
  // Una reorganización ("regrésalas a hoy y ponlas cuando esté disponible") es un solo pedido:
  // partida, cada trozo pierde lo que dice el otro.
  if (whole.kind === 'replan' || whole.kind === 'move-day' || whole.kind === 'tidy-day') return [whole]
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
  /^(?:mueve|muevela|muevelo|mueveme|pasa|pasala|pasalo|pasame|recorre|recorrela|recorrelo|recorreme|reprograma|reprogramala|reprogramalo|reagenda|reagendala|reagendalo|cambia|cambiala|cambialo|cambiame|adelanta|adelantala|adelantalo|lleva|llevala|llevalo|manda|mandala|mandalo|agenda|agendala|agendalo|programa|programala|programalo|ponla|ponlo|pon|ponme|deja|dejala|dejalo)\s+/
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
const ALL_OF_DAY = '(?:todas (?:mis |las )?tareas|todos (?:mis |los )?pendientes|todo lo|todo|todas|lo)'
const MOVE_DAY_VERB = '(?:mueve|muevelas|muevelo|pasa|pasalas|pasalo|cambia|cambialas|cambialo|recorre|recorrelas|manda|mandalas|pon|ponlas|ponme|lleva|llevalas)'
const MOVE_DAY = [
  // "Mueve todas las tareas del martes para hoy lunes a la misma hora", "pasa todo lo del martes al lunes".
  new RegExp(`^${MOVE_DAY_VERB}(?:me)?\\s+${ALL_OF_DAY}\\s+(?:que tengo\\s+)?(?:de|del|para)\\s+(?:el\\s+)?(.+?)\\s+(?:para|al|a|hacia)\\s+(?:el\\s+)?(.+)$`),
  // "Todas las tareas del martes muévelas para hoy".
  new RegExp(`^${ALL_OF_DAY}\\s+(?:de|del)\\s+(?:el\\s+)?(.+?)\\s+${MOVE_DAY_VERB}\\s+(?:para|al|a|hacia)\\s+(?:el\\s+)?(.+)$`),
]

/** "Todo", "todas", "todos" (no "todo el día" de una tarea: ese no es un día completo que mover). */
const ALL_WORD = /\b(?:todo|todas|todos)\b(?! el dia\b)/
const DAY_NAME = '(?:pasado manana|hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)'
const MOVE_ALL_TARGET = new RegExp(`\\b(?:para|al|a|hacia)\\s+(?:el\\s+)?(?:dia\\s+)?(${DAY_NAME}(?:\\s+${DAY_NAME})?)\\b`)
const MOVE_ALL_SOURCE = new RegExp(`\\b${DAY_NAME}\\b`)

function moveDayOf(fromText: string, toText: string, now: Date): VoiceIntent | null {
  // "Hoy lunes a la misma hora": el día es lo que dice primero; lo demás no cambia nada.
  const from = dayFromText(fromText, now)
  const to = dayFromText(toText.replace(/\b(?:a la misma hora|misma hora|igual)\b/g, ' '), now)
  if (!from || !to) return null
  const fromISO = dayKey(from.date)
  // "Al lunes" dicho un lunes es hoy (salvo "el próximo lunes"): mover a la semana que viene
  // algo de esta semana casi nunca es lo que se quiere.
  const sameWeekdayAsToday = dayKey(to.date) === dayKey(addDays(startOfDay(now), 7)) && !/\b(?:proximo|siguiente|que viene)\b/.test(toText)
  const toISO = sameWeekdayAsToday ? dayKey(now) : dayKey(to.date)
  if (fromISO === toISO) return null
  return { kind: 'move-day', fromISO, toISO }
}

/**
 * "Acomódame hoy lunes", "acomoda mi día", "organízame mañana", "reacomoda el martes", "acomoda
 * mis tareas de hoy": reacomodar lo de ese día que ya pasó o se encima (sin IA). "La semana" sigue
 * yendo al asistente de la semana.
 */
const TIDY_DAY = new RegExp(
  `^(?:acomoda|reacomoda|organiza|reorganiza|ordena|arregla|planea|planifica)(?:me|lo|melo)?\\s+(?:todo\\s+)?(?:lo\\s+)?(?:de\\s+|del\\s+)?(?:mi\\s+|mis\\s+|el\\s+|la\\s+)?(?:(?:dia|agenda|horario|tareas|pendientes)(?:\\s+(?:de|del|para))?\\s*)?(?:el\\s+)?(?:dia\\s+(?:de\\s+)?)?(${DAY_NAME}(?:\\s+${DAY_NAME})?)?$`,
)

function tidyDayIntent(folded: string, now: Date): VoiceIntent | null {
  const match = TIDY_DAY.exec(folded.replace(/\s+(?:por favor|porfa|porfavor)$/, '').trim())
  if (!match) return null
  // Sin día ("acomoda mi día") es hoy; "mis tareas" sin día también.
  if (!match[1] && !/\b(?:dia|agenda|horario|tareas|pendientes)\b/.test(folded)) return null
  const day = match[1] ? dayFromText(match[1], now) : null
  if (match[1] && !day) return null
  return { kind: 'tidy-day', dateISO: dayKey(day ? day.date : now) }
}

function moveDayIntent(folded: string, now: Date): VoiceIntent | null {
  for (const pattern of MOVE_DAY) {
    const match = pattern.exec(folded)
    if (!match) continue
    const intent = moveDayOf(match[1], match[2], now)
    if (intent) return intent
  }
  // Como lo dice la gente, en cualquier orden: "mueve todo el martes para hoy", "pasa todo lo que
  // tengo el martes a hoy", "mueve todo para hoy lunes lo del martes". Con "todo" y un verbo de
  // mover, el día después de "para/al" es a dónde y el otro día dicho es de dónde.
  if (!new RegExp(`^${MOVE_DAY_VERB}(?:me)?\\b`).test(folded) || !ALL_WORD.test(folded)) return null
  const target = MOVE_ALL_TARGET.exec(folded)
  if (!target) return null
  const rest = `${folded.slice(0, target.index)} ${folded.slice(target.index + target[0].length)}`
  const source = MOVE_ALL_SOURCE.exec(rest)
  return source ? moveDayOf(source[0], target[1], now) : null
}

function moveIntent(folded: string, now: Date, text: string = folded): VoiceIntent | null {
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
    // "Pon una tarea…", "ponme un recordatorio…": con "un/una" es algo nuevo, no una que ya existe.
    if (/^pon(?:me)?$/.test(verbWord) && /^(?:una?|unos|unas)\b/.test(words.slice(0, index).join(' '))) return null
    // "En la tarde" sin "a las…" no es una hora fija: se busca hueco en esa parte del día.
    const partMatch = /\b(?:en|por) la (manana|tarde|noche)\b/.exec(target)
    const vague = partMatch && !/\ba las?\s/.test(target)
    const after = /\bdespues (?:del?|de la) (.+)$/.exec(target)?.[1]?.trim()
    return {
      kind: 'move',
      query,
      dateISO: day ? dayKey(day.date) : null,
      timeMin: vague ? null : time,
      ...(vague ? { part: partMatch[1] as DayPart } : {}),
      ...(after ? { after } : {}),
      // "Pon…" también es como se pide algo nuevo ("pon la lavadora mañana").
      ...(/^pon(?:me)?$/.test(verbWord) ? { captureIfMissing: captureText(text.replace(/^\s*pon(?:me)?\s+/i, '')) } : {}),
    }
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

/** "¿Cómo está mi tarde?": la parte del día de la que pregunta. */
export type DayPart = 'manana' | 'tarde' | 'noche'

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
  | 'cuando'
  | 'fecha'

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

const REARRANGE_DAY = '(?:pasado manana|hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)(?:\\s+(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo))?'
/** A dónde: "regrésalas a hoy lunes", "pásalas al jueves", "ponlas para mañana", "acomódalas hoy". */
const REARRANGE_TO = new RegExp(
  `\\b(?:regresa|devuelve|pasa|pon|mueve|lleva|manda|cambia|deja|acomoda|reacomoda)(?:me)?(?:las|los)\\s+(?:todas\\s+|todos\\s+)?(?:(?:a|al|para|hacia|en)\\s+)?(?:el\\s+)?(${REARRANGE_DAY})\\b`,
)
const ANY_DAY = new RegExp(`\\b(${REARRANGE_DAY})\\b`, 'g')
/** De dónde (donde quedaron mal): "no las cambies para el martes", "las que pasaste al martes". */
const REARRANGE_FROM = new RegExp(
  `\\b(?:no (?:me )?(?:las|los) (?:cambies|muevas|pases|pongas|mandes|dejes) (?:para|a|al|en)|(?:las|los) que (?:pasaste|moviste|mandaste|cambiaste|pusiste) (?:para|a|al))\\s+(?:el\\s+)?(${REARRANGE_DAY})\\b`,
)

/**
 * A dónde las lleva y de qué días podrían venir. El de origen exacto lo elige Aura con las
 * tareas (el día mencionado que de verdad tiene tareas): al dictar se dice "las que eran para el
 * lunes para martes, perdón, muévelas para hoy" y solo los datos dicen cuál es.
 */
function rearrangeDays(folded: string, now: Date): { toISO: string; fromISO?: string; fromCandidates: string[] } | null {
  const clean = folded.replace(/\b(?:de|en|por)\s+la\s+manana\b/g, ' ')
  const to = REARRANGE_TO.exec(clean)
  if (!to) return null
  const toDay = dayFromText(to[1], now)
  if (!toDay) return null
  const toISO = dayKey(toDay.date)
  const from = REARRANGE_FROM.exec(clean)
  const fromDay = from ? dayFromText(from[1], now) : null
  const fromISO = fromDay ? dayKey(fromDay.date) : undefined
  const fromCandidates = [...clean.matchAll(ANY_DAY)]
    .map((match) => dayFromText(match[1], now))
    .filter((day): day is NonNullable<typeof day> => day !== null)
    .map((day) => dayKey(day.date))
    .filter((iso, index, list) => iso !== toISO && list.indexOf(iso) === index)
  return { toISO, ...(fromISO && fromISO !== toISO ? { fromISO } : {}), fromCandidates }
}

const DAY_NAME_RE = '(hoy|manana|pasado manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)'

/**
 * Lo que la gente dice a diario y antes se iba a Haiku o se anotaba como tarea (pruebas con
 * personas): cancelar algo, "mejor el viernes", "ahora es a las 11", "¿tengo algo el sábado?",
 * "¿cuándo es el examen?", "¿qué hago primero?", "no me pongas nada el domingo", "apaga la voz",
 * "gracias", "muéstrame el mes", "recórreme todo una hora". Sin IA.
 */
function everydayIntent(text: string, folded: string, now: Date): VoiceIntent | null {
  // Cancelar: "cancela la cita del doctor", "ya no voy a ir al gimnasio", "se canceló la junta".
  const cancel =
    /^(?:cancela(?:me|la|lo)?|ya no (?:voy a ir|voy|tengo|hay|va a haber|habra)|se cancelo|ya se cancelo)\s+(?:a la\s+|al\s+|a\s+|la\s+|el\s+|lo de\s+|mi\s+)?(.+)$/.exec(folded)
  if (cancel && cancel[1].split(' ').length <= 8) return { kind: 'remove', query: cancel[1].replace(/^(?:la|el|los|las)\s+/, '') }

  // "El gimnasio ya no, mejor el viernes", "la junta ahora es a las 11", "el examen se cambió al lunes".
  const switchTo =
    /^(?:el |la |los |las |lo de |mi )?(.+?),?\s+(?:ya no,?\s+)?(?:mejor|ahora es|ahora va|ahora sera|se cambio|se movio|se paso|cambio)\s+(?:para\s+)?(.+)$/.exec(folded)
  if (switchTo) {
    const when = switchTo[2]
    const day = dayFromText(when, now)
    const time = timeFromText(when)
    if ((day || time !== null) && switchTo[1].split(' ').length <= 6) {
      return { kind: 'move', query: switchTo[1].trim(), dateISO: day ? dayKey(day.date) : null, timeMin: time }
    }
  }

  // Preguntas cortas que se contestan con sus datos.
  const anything = new RegExp(`^(?:tengo|hay)\\s+(?:algo|pendientes|tareas|que hacer)\\s+(?:el\\s+|para el\\s+|para\\s+)?${DAY_NAME_RE}\\b`).exec(folded)
  if (anything) {
    const day = dayFromText(anything[1], now)
    if (day) return { kind: 'answer', topic: 'dia', dateISO: dayKey(day.date), text }
  }
  if (/^(?:que hago primero|por donde empiezo|que hago ahorita|que hago ahora|con que empiezo)\b/.test(folded)) {
    return { kind: 'answer', topic: 'siguiente', text }
  }
  if (
    /^(?:(?:oye|aura|revisame|revisa|dime|checame|checa|fijate)\s+)*(?:cuando es|a que hora es|a que hora tengo|cuando tengo|a que hora me toca|cuando me toca|que dias? (?:de la semana )?(?:tengo|me toca|voy a|voy al?))\b/.test(folded)
  ) {
    return { kind: 'answer', topic: 'cuando', text }
  }
  if (/^(?:que dia es hoy|que fecha es hoy|que fecha es|a cuanto estamos|que dia es)$/.test(folded)) {
    return { kind: 'answer', topic: 'fecha', text }
  }

  // "No me pongas nada el domingo", "quiero descansar el domingo", "déjame libre el sábado".
  const rest = new RegExp(
    `^(?:no me pongas nada|no me agendes nada|quiero descansar|dejame libre|deja libre|quiero el dia libre|quiero libre)\\s+(?:todo\\s+)?(?:el\\s+)?${DAY_NAME_RE}\\b`,
  ).exec(folded)
  if (rest) {
    const day = dayFromText(rest[1], now)
    if (day) return { kind: 'day-change', updates: [{ kind: 'bloqueo-dia', date: dayKey(day.date) }] }
  }

  // Voz de Aura.
  if (/^(?:apaga la voz|ya no hables|no me hables|no hables|silencio|callate|ya callate|sin voz)$/.test(folded)) return { kind: 'voice-replies', on: false }
  if (/^(?:prende la voz|activa la voz|hablame|habla en voz alta|contestame en voz alta|con voz)$/.test(folded)) return { kind: 'voice-replies', on: true }

  // Cortesía.
  if (/^(?:gracias|muchas gracias|gracias aura|mil gracias|te lo agradezco|perfecto gracias|ok gracias)$/.test(folded)) {
    return { kind: 'say', text: 'De nada. Aquí estoy cuando me necesites.' }
  }

  // "Muéstrame el mes", "el calendario del mes".
  if (/^(?:muestrame|ensename|abre|ver|quiero ver)?\s*(?:el |mi )?(?:mes|calendario del mes|vista de mes|mes completo)$/.test(folded)) {
    return { kind: 'navigate', to: '/semana?vista=mes', say: 'Aquí está tu mes' }
  }

  // "Recórreme todo una hora", "atrasa todo media hora".
  const shift = /^(?:recorre|recorreme|atrasa|atrasame|pospon|posponme|retrasa|mueve)\s+(?:todo|todas las tareas|todo lo de hoy|lo de hoy|mi dia)\s+(.+)$/.exec(folded)
  if (shift) {
    const duration = parseDurationWords(shift[1])
    if (duration) return { kind: 'shift', minutes: duration.minutes, dateISO: dayKey(now) }
  }
  return null
}

/** Solo cambios de un día, sin tareas nuevas (con tareas, va a la hoja de captura). */
function dayChangeIntent(text: string, now: Date): VoiceIntent | null {
  if (looksLikeQuestion(text, foldSpeech(text))) return null
  const analysis = analyzePhrase(text, now)
  const updates = analysis.profileUpdates
  if (analysis.tasks.length || !updates.length) return null
  if (!updates.every((update) => update.kind === 'disponibilidad-dia' || update.kind === 'bloqueo-dia')) return null
  return { kind: 'day-change', updates }
}

/**
 * Un consejo (estrés, enfoque, ánimo, descanso) lo da Haiku con los datos de su semana: sabe que
 * el examen es el jueves. Sin IA, el consejo de siempre.
 */
function advice(local: VoiceIntent): VoiceIntent {
  return local.kind === 'answer' ? { kind: 'ai', text: local.text, fallback: local } : local
}

/** La pregunta, si se contesta con los datos de la app; si no, null (la IA o "no me toca"). */
function answerIntent(text: string, folded: string, now: Date): VoiceIntent | null {
  // "Mi mañana", "la tarde", "esta noche": una parte del día. "Mi mañana" no es "mañana" (el día
  // siguiente), así que se quita antes de buscar el día ("mañana en la tarde" sí es el día siguiente).
  const partMatch = /\b(?:mi|la|esta|en la|por la)\s+(manana|tarde|noche)\b/.exec(folded)
  const part = partMatch ? (partMatch[1] as DayPart) : undefined
  const day = dayFromText(partMatch ? folded.replace(partMatch[0], ' ') : folded, now)
  const answer = (topic: AnswerTopic, withDay = false): VoiceIntent => ({
    kind: 'answer',
    topic,
    text,
    ...(withDay ? { dateISO: dayKey(day ? day.date : now) } : {}),
    ...(withDay && part ? { part } : {}),
  })
  if (/\b(?:quien eres|como te llamas|que eres)\b/.test(folded)) return answer('quien')
  if (/\b(?:que puedes hacer|que sabes hacer|en que me (?:ayudas|puedes ayudar)|que haces|como funcionas|que te puedo (?:pedir|decir)|comandos)\b/.test(folded) || folded === 'ayuda') {
    return answer('ayuda')
  }
  if (/\b(?:me cabe|cabe|me da tiempo|alcanzo a|tengo tiempo (?:de|para))\b/.test(folded)) return answer('cabe', true)
  if (/\b(?:que pasa si|si me|que hago si|y si)\b.*\b(?:saturo|satura|sobrecargo|paso|alcanza|alcanzo|da tiempo)\b|\bque es la sobrecarga\b/.test(folded)) {
    return answer('sobrecarga')
  }
  if (/\b(?:que sigue|que me toca ahora|que hago ahora|que tengo ahora|siguiente tarea|que viene)\b/.test(folded)) return answer('siguiente')
  if (/\b(?:tiempo libre|horas libres|cuanto (?:tiempo )?(?:me queda|tengo libre)|tengo tiempo libre|estoy libre)\b/.test(folded)) {
    return answer('libre', true)
  }
  if (/\b(?:dormi|duermo|dormido|sueno|dormir|desvel\w*)\b/.test(folded)) return answer('sueno')
  if (/\b(?:pendientes|sin acomodar)\b/.test(folded) && !day) return answer('pendientes')
  // "¿Qué pendientes tengo para hoy?", "¿qué tareas tengo el jueves?": las de ese día.
  if (/\b(?:pendientes|tareas|cosas)\b/.test(folded) && day) return answer('dia', true)
  if (/\b(?:que tengo|que hay|que me toca|cuantas tareas|como esta mi dia|como viene|como va mi dia|mi agenda)\b/.test(folded)) {
    return answer('dia', true)
  }
  // "¿Cómo está mi tarde?", "¿cómo viene mi mañana?", "¿qué tal la noche?".
  if (part && /\b(?:como|que tal)\b/.test(folded)) return answer('dia', true)
  if (/\b(?:concentr\w*|enfoc\w*|distra\w*)\b/.test(folded)) return advice(answer('consejo-enfoque'))
  if (/\b(?:estres\w*|ansie\w*|abrumad\w*|agobiad\w*|presion\w*)\b/.test(folded)) return advice(answer('consejo-estres'))
  if (/\b(?:procrastin\w*|flojera|no tengo ganas|motivac\w*|desmotiv\w*)\b/.test(folded)) return advice(answer('consejo-animo'))
  if (/\b(?:cansad\w*|agotad\w*|descans\w*)\b/.test(folded)) return advice(answer('consejo-descanso'))
  if (/\b(?:como voy|como estoy|estoy bien|voy bien|como va (?:mi |la )?semana|como me ves|saturad\w*|muy cargad\w*|ocupad\w*|sobrecargad\w*)\b/.test(folded)) {
    return answer('estado')
  }
  return null
}

/** "Límpiame mi semana", "borra todos los pendientes", "borra toda la semana y los pendientes". */
function clearIntent(folded: string, now: Date = new Date()): VoiceIntent | null {
  if (!/^(?:limpia|limpiame|borra|borrame|elimina|eliminame|quita|quitame|vacia|vaciame)\b/.test(folded)) return null
  // "Borra todo lo de hoy", "limpia mi día de mañana", "quita todas las tareas del viernes": solo
  // ese día. (Antes "todo" borraba la semana y los pendientes.)
  const dayScope = /\b(?:todo lo|todas las tareas|todas mis tareas|todo|mi dia)\s+(?:de|del|para)?\s*(?:el\s+)?(hoy|manana|pasado manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.exec(folded)
  if (dayScope) {
    const day = dayFromText(dayScope[1], now)
    if (day) return { kind: 'clear', week: false, pending: false, dateISO: dayKey(day.date) }
  }
  const week = /\b(semana|calendario|agenda)\b/.test(folded)
  const pending = /\bpendientes\b/.test(folded)
  const everything = /\b(todo|todas las tareas|todas mis tareas)\b/.test(folded) && !week && !pending
  if (!week && !pending && !everything) {
    // "Borra la tarea del dentista": una sola, buscada por su título.
    const one = /^\w+\s+(?:la tarea\s+(?:de\s+|del\s+)?|lo de\s+|la\s+|el\s+)?(.+)$/.exec(folded)
    return one ? { kind: 'remove', query: one[1] } : null
  }
  // "Borra todas, también las pasadas" / "solo las que vienen": ya dijo cuáles.
  const saysPast = /\b(?:tambien|incluso|hasta|con todo y)\s+las?\s+(?:pasadas|viejas|anteriores|hechas|de antes)\b|\b(?:absolutamente|desde cero|todo todo|todas todas)\b/.test(folded)
  const saysFuture = /\b(?:solo|nada mas|nomas)\s+las?\s+(?:que vienen|futuras|siguientes|proximas|que faltan)\b/.test(folded)
  if (everything) {
    return {
      kind: 'clear', week: true, pending: true, all: true,
      ...(saysFuture ? { future: true, past: false } : saysPast && /\b(?:pasadas|viejas|anteriores|hechas|de antes)\b/.test(folded) ? { future: true, past: true } : {}),
    }
  }
  return { kind: 'clear', week, pending }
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

/**
 * Aura funciona con Haiku (docs/04 §2b): todo lo que hay que entender (anotar, recordar, mover,
 * borrar, metas, preguntas…) lo decide Haiku con la agenda a la vista, y lo traduce a órdenes que
 * la app sabe hacer. Las reglas solo hacen lo instantáneo y sin duda (callar, cancelar, deshacer,
 * colores, abrir pantallas, contestar una pregunta que Aura ya hizo) y son el respaldo cuando no
 * hay IA (modo local, sin red, sin cuota): entonces se hace lo que entendieron.
 * Más adelante, lo que demostremos que las reglas hacen perfecto se agrega a esta lista.
 */
export const INSTANT_KINDS = new Set<VoiceIntent['kind']>([
  'stop', 'cancel', 'undo', 'empty', 'navigate', 'palette', 'theme', 'voice-replies', 'nudges', 'goals',
  'clarify', 'trip-mode', 'preset', 'ai',
])

const PRESET_MAX_WORDS = 9

export function throughAura(intents: VoiceIntent[], text: string, aiAvailable: boolean): VoiceIntent[] {
  if (!aiAvailable || !text.trim()) return intents
  // Un preset contesta "quiero ir al gimnasio"; si en el mismo mensaje viene más ("voy a la escuela
  // de 8 a 12, lavar ropa y quiero ir al gym"), lo entiende Aura completo.
  const long = text.trim().split(/\s+/).length > PRESET_MAX_WORDS
  if (intents.every((intent) => INSTANT_KINDS.has(intent.kind) && !(long && intent.kind === 'preset'))) return intents
  // Sin IA o si Haiku no lo traduce a nada: lo que entendieron las reglas.
  return [{ kind: 'ai', text, fallback: { kind: 'unknown' }, fallbacks: intents.filter((intent) => intent.kind !== 'ai') }]
}

/** Antes solo revisaba los cambios; ahora todo lo que no es instantáneo va a Haiku. */
export const withAIReview = throughAura
