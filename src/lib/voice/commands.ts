import { addDays, dayKey, startOfDay } from '../dates'
import { dayFromText } from '../parser'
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
  | { kind: 'clear'; week: boolean; pending: boolean }
  | { kind: 'undo' }
  /** "Marca como hecha la práctica de programación": `query` es el título como lo dijo. */
  | { kind: 'complete'; query: string }
  /** "Borra la tarea del dentista". */
  | { kind: 'remove'; query: string }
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

  const complete = /^(?:marca(?:me)?|pon(?:me)?|tacha(?:me)?)\s+(?:como\s+)?(?:hecha|hecho|terminada|terminado|lista|listo)\s+(?:la tarea\s+|la\s+|el\s+|lo de\s+)?(.+)$/.exec(folded) ??
    /^(?:ya\s+)?(?:termine|acabe|hice)\s+(?:la tarea\s+|la\s+|el\s+|lo de\s+)?(.+)$/.exec(folded)
  if (complete) return { kind: 'complete', query: complete[1] }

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

  if (isQuestion(text) || isReplanRequest(text) || /^que (tengo|hay|me toca)\b/.test(folded)) {
    return { kind: 'ask', text }
  }
  return { kind: 'capture', text }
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
  return { kind: 'clear', week: week || everything, pending: pending || everything }
}

/** "Cambia la aplicación a tono azul", "modo día", "pon el modo oscuro". */
function lookIntent(folded: string): VoiceIntent | null {
  const asked = CHANGE_VERB.test(folded) || /^(?:modo|tono|color|tema)\b/.test(folded)
  if (!asked) return null
  if (/\bmodo\s+(?:de\s+)?(?:dia|claro|luz)\b|\btema claro\b/.test(folded)) {
    return { kind: 'theme', theme: 'claro', say: 'Listo, modo día' }
  }
  if (/\bmodo\s+(?:de\s+)?(?:noche|oscuro)\b|\btema oscuro\b/.test(folded)) {
    return { kind: 'theme', theme: 'oscuro', say: 'Listo, modo noche' }
  }
  if (/\bmodo\s+(?:automatico|del sistema|sistema)\b/.test(folded)) {
    return { kind: 'theme', theme: 'sistema', say: 'Listo, sigo el modo de tu sistema' }
  }
  if (/\b(tono|color|colores|estilo|tema|aplicacion|app)\b/.test(folded) || CHANGE_VERB.test(folded)) {
    const found = PALETTE_WORDS.find(([words]) => words.test(folded))
    if (found) return { kind: 'palette', palette: found[1], say: `Listo, en ${found[2]}` }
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
