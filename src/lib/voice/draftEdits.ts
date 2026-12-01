import { dayFromText, timeFromText } from '@/lib/parser'
import { foldSpeech, parseDurationWords } from './commands'

/**
 * Cambios dichos en voz sobre las tareas que la hoja de captura propone, antes de guardarlas
 * (docs/09 §5.2): "cambia todas para el lunes", "quita la de TikTok", "la del dentista a las 5",
 * "la segunda dura una hora", "listo, guárdalas". Sin IA: lo que no entienda va a Haiku con la
 * frase original (lo decide la hoja).
 */

export interface EditableDraft {
  id: string
  title: string
}

export type DraftEdit =
  | { kind: 'confirm' }
  | { kind: 'cancel' }
  | { kind: 'remove'; ids: string[] }
  | { kind: 'pending'; ids: string[] }
  /** `day` sin `timeMin`: el planeador busca hueco ese día. `timeMin` sin `day`: el mismo día, a esa hora. */
  | { kind: 'move'; ids: string[]; day: Date | null; timeMin: number | null }
  | { kind: 'duration'; ids: string[]; minutes: number }
  | { kind: 'rename'; id: string; title: string }
  /** Lo que platica de la tarea ("tengo que sumarle las etiquetas para que se envíen solas"). */
  | { kind: 'notes'; id: string; text: string }
  | { kind: 'unknown' }

/**
 * "Está perfecto, ya guárdala", "sí, así están bien", "va, súbelas", "no, nada": todo lo que dice
 * es acuerdo o "guardar", sin nada que cambiar. Se mira palabra por palabra (no una frase fija):
 * si sobra una palabra que no es de acuerdo ("ponla a las 5"), es un cambio.
 */
const AGREE = new Set([
  'si', 'simon', 'sale', 'ok', 'okey', 'oki', 'va', 'vale', 'dale', 'claro', 'listo', 'lista', 'listos', 'listas',
  'perfecto', 'perfecta', 'perfectos', 'perfectas', 'bien', 'excelente', 'genial', 'super', 'chido', 'chida', 'padre',
  'correcto', 'exacto', 'adelante', 'hazlo', 'acuerdo', 'gusta', 'gustan', 'encanta', 'nada', 'ningun', 'ninguno',
  'guardala', 'guardalas', 'guardalo', 'guardalos', 'guarda', 'guardar', 'guardes', 'subela', 'subelas', 'sube',
  'agendala', 'agendalas', 'agenda', 'ponlas', 'confirmo', 'confirma', 'confirmalas', 'confirmala', 'aceptar', 'acepto',
])
/** Palabras que acompañan al acuerdo sin cambiar nada. */
const FILLER = new Set([
  'ya', 'no', 'muy', 'esta', 'estan', 'estas', 'asi', 'todo', 'todas', 'todos', 'eso', 'es', 'de', 'me', 'las', 'la',
  'lo', 'los', 'y', 'pues', 'bueno', 'entonces', 'por', 'favor', 'porfa', 'ahora', 'aura', 'oye', 'gracias', 'cambio',
  'cambios', 'queda', 'quedan', 'quedo', 'quedaron', 'deja', 'dejalo', 'dejalas', 'dejala', 'ahi', 'tal', 'cual', 'como',
  'mismo', 'el', 'que', 'tambien', 'perfectamente', 'super', 'mas', 'nadamas', 'nomas', 'eh', 'ah', 'mmm',
])

export function isConfirmation(folded: string): boolean {
  const words = folded.split(' ').filter(Boolean)
  if (!words.length || words.length > 12) return false
  return words.every((word) => AGREE.has(word) || FILLER.has(word)) && words.some((word) => AGREE.has(word))
}

const CANCEL = /^(?:cancela(?:lo|las)?|olvidalo|no (?:guardes|guardar|las guardes|la guardes) nada|no las guardes|no la guardes|descartal[ao]s?|descarta todo|ya no quiero nada)$/

const ORDINALS: Record<string, number> = {
  primera: 0, primer: 0, primero: 0, '1': 0,
  segunda: 1, segundo: 1, '2': 1,
  tercera: 2, tercer: 2, tercero: 2, '3': 2,
  cuarta: 3, cuarto: 3, '4': 3,
  quinta: 4, quinto: 4, '5': 4,
}

const ALL = /^(?:todas?|todo|todos|las dos|los dos|ambas|ambos|las tres|las tareas|todas las tareas|todo eso)$/

/** "la de TikTok", "lo del dentista", "la segunda", "todas" → ids. null: no se sabe cuál. */
export function resolveTargets(phrase: string, drafts: EditableDraft[]): string[] | null {
  let target = foldSpeech(phrase)
    .replace(/^(?:a |y )/, '')
    .replace(/^(?:la tarea|las tareas|el pendiente)\s+(?:de|del)\s+/, '')
    .replace(/^(?:la|lo|el|las|los)\s+(?:de|del|que)\s+/, '')
    .replace(/^(?:la|lo|el|las|los)\s+/, '')
    .trim()
  if (!target) return drafts.length === 1 ? [drafts[0].id] : null
  if (ALL.test(target)) return drafts.map((draft) => draft.id)
  const ordinal = /^(?:tarea\s+)?(primera|primer|primero|segunda|segundo|tercera|tercer|tercero|cuarta|cuarto|quinta|quinto|ultima|ultimo|[1-5])(?:\s+tarea)?$/.exec(target)
  if (ordinal) {
    const index = /^ultim/.test(ordinal[1]) ? drafts.length - 1 : ORDINALS[ordinal[1]]
    return drafts[index] ? [drafts[index].id] : null
  }
  // Por palabras del título: gana la que más comparte.
  const words = target.split(' ').filter((word) => word.length >= 3 && !/^(?:que|para|con|una|uno|esa|ese|esta|este)$/.test(word))
  if (!words.length) return null
  let best: { id: string; score: number } | null = null
  for (const draft of drafts) {
    const title = foldSpeech(draft.title)
    const hits = words.filter((word) => title.includes(word) || title.includes(word.replace(/s$/, ''))).length
    if (hits === 0 || hits * 2 < words.length) continue
    if (!best || hits > best.score) best = { id: draft.id, score: hits }
  }
  return best ? [best.id] : null
}

/** Dónde empieza el "cuándo" dentro de lo que sigue al verbo ("la de TikTok | para el lunes"). */
const WHEN_START =
  /\s(?:para|al|pa|a las?|a la|en la|por la|hoy|manana|pasado manana|temprano|(?:el )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)|(?:el )?(?:proximo|siguiente)|(?:la )?(?:proxima|siguiente) semana|en la (?:manana|tarde|noche))\b/

function splitWhen(rest: string): { target: string; when: string } {
  const padded = ` ${rest}`
  const match = WHEN_START.exec(padded)
  if (!match) return { target: rest, when: '' }
  return { target: padded.slice(0, match.index).trim(), when: padded.slice(match.index).trim() }
}

/** El verbo dice a cuáles: "cámbialas" son todas; "cámbiala" es la única (si hay una). */
function pronounTargets(verb: string, drafts: EditableDraft[]): string[] | null {
  if (/(?:las|los)$/.test(verb)) return drafts.map((draft) => draft.id)
  if (/(?:la|lo)$/.test(verb) && drafts.length === 1) return [drafts[0].id]
  return null
}

const LEAD_IN_WORDS =
  /^(?:(?:oye|aura|y|este|pues|mejor|bueno|entonces|si|ok|okey|va|vale|dale|sale|claro|perfecto|perfecta|bien|muy bien|esta bien|estan bien|todo bien|pero|no|ah|eh|nada mas|solo|nomas)\s+)+/

/** "No era eso", "me entendiste mal", "olvídalo": lo propuesto no sirve. */
const REDIRECT =
  /^(?:(?:no|oye|aura|perdon|espera)[, ]+)*(?:no era eso|no es eso|eso no es|eso no|no me referia a eso|no me referia a esto|no quise decir eso|no era lo que (?:quise|queria|pedi|dije)|no es lo que (?:quiero|queria|pedi|dije)|me entendiste mal|entendiste mal|no me entendiste|olvidalo|olvida eso|olvida lo anterior|olvida todo|descarta eso|borra eso|mejor otra cosa)\b[, ]*(.*)$/

/**
 * ¿Se sale de la revisión? Devuelve lo que pidió en su lugar ("no era eso, muéstrame mi semana" →
 * "muéstrame mi semana"; "olvídalo" → ""), o null si no es eso.
 */
export function parseRedirect(text: string): { rest: string } | null {
  const original = text.replace(/\s+/g, ' ').trim()
  const match = REDIRECT.exec(foldSpeech(original))
  if (!match) return null
  const restFolded = match[1].replace(/^(?:(?:y|pero|mejor|en realidad|lo que quiero es|lo que queria es|quise decir|me referia a)\s+)+/, '').trim()
  if (!restFolded) return { rest: '' }
  // Lo que pidió, con sus acentos: las mismas últimas palabras del original.
  const count = restFolded.split(' ').length
  return { rest: original.split(' ').slice(-count).join(' ').replace(/^[,.\s]+/, '') }
}

export function parseDraftEdit(text: string, drafts: EditableDraft[], now: Date = new Date()): DraftEdit {
  const original = text.replace(/\s+/g, ' ').trim()
  const heard = foldSpeech(original)
  if (!heard) return { kind: 'unknown' }
  if (CANCEL.test(heard)) return { kind: 'cancel' }
  if (isConfirmation(heard)) return { kind: 'confirm' }
  // "Perfecto, pero quita la de TikTok", "no, mejor la segunda a las 5": el acuerdo de entrada no
  // es parte del cambio.
  const folded = heard.replace(LEAD_IN_WORDS, '').trim()
  if (!folded) return { kind: 'unknown' }

  // Nombre: "cambia el nombre de la de TikTok a Paquetes de TikTok", "la segunda se llama Gym".
  const rename =
    /^(?:cambia(?:le)?|pon(?:le)?)\s+(?:el )?(?:nombre|titulo)\s+(?:de|a)\s+(.+?)\s+(?:a|por|como)\s+(.+)$/.exec(folded) ??
    /^(?:renombra)\s+(.+?)\s+(?:a|como)\s+(.+)$/.exec(folded) ??
    /^(.+?)\s+(?:se llama|que se llame|llamala)\s+(.+)$/.exec(folded)
  if (rename) {
    const ids = resolveTargets(rename[1], drafts)
    // El título nuevo, con sus acentos y mayúsculas: las mismas últimas palabras del original.
    const count = rename[2].split(' ').length
    const title = original.split(' ').slice(-count).join(' ').replace(/[.,]$/, '')
    if (ids?.length === 1 && title) return { kind: 'rename', id: ids[0], title: title.charAt(0).toUpperCase() + title.slice(1) }
  }

  // Quitar: "quita la de TikTok", "borra la segunda", "ya no pongas lo del gym".
  const remove = /^(?:quita(?:la|lo|las|los)?|borra(?:la|lo|las|los)?|elimina(?:la|lo|las|los)?|saca(?:la|lo|las|los)?|ya no (?:quiero|pongas))\b\s*(.*)$/.exec(folded)
  if (remove) {
    const verb = folded.split(' ')[0]
    const ids = remove[1] ? resolveTargets(remove[1], drafts) : pronounTargets(verb, drafts)
    if (ids?.length) return { kind: 'remove', ids }
  }

  // A pendientes: "manda la de TikTok a pendientes", "déjalas sin hora".
  const pending = /^(?:manda|pasa|deja|pon|mueve)(?:la|lo|las|los)?\s*(.*?)\s*(?:a|en|para) pendientes$|^(?:deja|pon)(?:la|lo|las|los)?\s*(.*?)\s*sin hora$/.exec(folded)
  if (pending) {
    const verb = folded.split(' ')[0]
    const phrase = pending[1] ?? pending[2] ?? ''
    const ids = phrase ? resolveTargets(phrase, drafts) : pronounTargets(verb, drafts)
    if (ids?.length) return { kind: 'pending', ids }
  }

  // Duración: "la segunda dura una hora", "ponle media hora a la de TikTok".
  const durationA = /^(.+?)\s+(?:dura|va a durar|tarda|son|que dure|que tarde)\s+(.+)$/.exec(folded)
  const durationB = /^(?:ponle|dale)\s+(.+?)\s+(?:a|al)\s+(.+)$/.exec(folded)
  for (const [targetText, amount] of [
    durationA ? [durationA[1], durationA[2]] : null,
    durationB ? [durationB[2], durationB[1]] : null,
  ].filter((pair): pair is string[] => pair !== null)) {
    const minutes = parseDurationWords(amount)
    const ids = resolveTargets(targetText, drafts)
    if (minutes && ids?.length) return { kind: 'duration', ids, minutes: minutes.minutes }
  }

  // Mover: "cambia todas para el lunes", "muévelas al martes en la tarde", "la del dentista a las 5".
  const move = /^(?:cambia|mueve|pasa|pon|ponme|recorre|deja|agenda|programa|manda|cambialas|muevelas|pasalas|ponlas|recorrelas|dejalas|cambiala|muevela|pasala|ponla|recorrela|dejala|cambialo|muevelo|pasalo|ponlo)\b\s*(.*)$/.exec(folded)
  const rest = move ? move[1] : folded
  const { target, when } = splitWhen(rest)
  if (when) {
    const day = dayFromText(when, now)?.date ?? null
    const timeMin = timeFromText(when)
    if (day || timeMin !== null) {
      const verb = move ? folded.split(' ')[0] : ''
      const ids = target ? resolveTargets(target, drafts) : (pronounTargets(verb, drafts) ?? (drafts.length === 1 ? [drafts[0].id] : null))
      if (ids?.length) return { kind: 'move', ids, day, timeMin }
    }
  }

  // Descripción dicha: "en la descripción pon que…", "agrégale de nota que…", "la descripción es…".
  const described =
    /^(?:(?:agrega|agregale|pon|ponle|anota|anotale|escribe|escribele|mete|metele)\s+(?:en\s+|de\s+|como\s+)?(?:la\s+)?(?:descripcion|nota|notas|detalle|detalles)\s*(?:que\s+)?|(?:la\s+)?(?:descripcion|nota)\s+(?:es|dice|seria|va a ser)\s+(?:que\s+)?|(?:de\s+)?(?:descripcion|nota)\s+)(.+)$/.exec(folded) ??
    /^(?:en\s+)?(?:la\s+)?(?:descripcion|nota|notas)\s+(?:pon|ponle|agrega|anota|escribe)\s+(?:que\s+)?(.+)$/.exec(folded)
  if (described && drafts.length >= 1) {
    const ids = drafts.length === 1 ? [drafts[0].id] : null
    if (ids) return { kind: 'notes', id: ids[0], text: tailOf(original, described[1]) }
  }

  // Con una sola tarea, lo que platica sin pedir un cambio es su descripción: Aura le dijo
  // "cuéntame más sobre la tarea". Si suena a cambio (hora, día, nombre…), lo decide Haiku.
  if (drafts.length === 1 && folded.split(' ').length >= 3 && !SOUNDS_LIKE_CHANGE.test(folded)) {
    return { kind: 'notes', id: drafts[0].id, text: tailOf(original, folded) }
  }

  return { kind: 'unknown' }
}

/** Palabras de un cambio a la tarea (no de su descripción). */
const SOUNDS_LIKE_CHANGE =
  /^(?:cuanto|cuantas|cuantos|cuando|donde|cual|quien|por que|muestra\w*|abre\w*|ensena\w*|dime|llevame|ve|vete|no)\b|\b(?:hora|horas|minutos?|dia|hoy|manana|pasado|lunes|martes|miercoles|jueves|viernes|sabado|domingo|semana|mes|temprano|tarde|noche|cambia\w*|mueve\w*|muevel\w*|recorre\w*|ponla|ponlo|ponlas|quita\w*|borra\w*|elimina\w*|titulo|nombre|llama|llamala|categoria|dura|duracion|tarda|antes|despues|otra tarea|otra cosa|tambien agrega|agrega otra|agregame|recuerdame|pendientes|calendario|guarda\w*|cancela\w*|repite|cada|diario|diaria)\b/

/** El final del original (con sus acentos) que corresponde a lo doblado, con mayúscula. */
function tailOf(original: string, folded: string): string {
  const count = folded.split(' ').filter(Boolean).length
  const text = original.split(' ').slice(-count).join(' ').replace(/^[,.:\s]+/, '').trim()
  return text.charAt(0).toLocaleUpperCase('es-MX') + text.slice(1)
}
