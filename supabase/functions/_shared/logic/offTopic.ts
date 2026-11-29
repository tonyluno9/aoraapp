/**
 * Prefiltro determinista de temas ajenos (docs/04 §7.2). Corre en el servidor antes de gastar
 * un token; el cliente puede usar la misma lógica.
 *
 * Una frase es "de agenda" si tiene al menos una señal (verbo de actividad, palabra de tiempo,
 * lugar guardado, palabra de perfil o es respuesta a una aclaración). Es "ajena" solo si NO tiene
 * señales y además coincide con un patrón de petición creativa, código/matemáticas, inyección,
 * pregunta general o ruido. Una inyección con señales de agenda se procesa como dato, sin strike.
 */
import { AI_MAX_TEXT_CHARS } from '../contracts.ts'
import { charLength, foldText, normalizeText } from './text.ts'

export type OffTopicKind = 'creativa' | 'codigo' | 'inyeccion' | 'pregunta_general' | 'ruido'

export type PrefilterResult =
  | { ok: true; text: string; signals: string[]; injectionAsData: boolean }
  | { ok: false; code: 'too_long'; text: string; strike: false }
  | { ok: false; code: 'empty'; text: string; strike: false }
  | { ok: false; code: 'off_topic'; kind: OffTopicKind; text: string; strike: true }

export interface PrefilterOptions {
  /** Hay una aclaración pendiente: la respuesta corta ("8 h", "el jueves") cuenta como agenda. */
  pendingClarification?: boolean
  /** Nombres de lugares guardados de la persona (cuentan como señal). */
  placeNames?: string[]
  maxChars?: number
}

// ── Señales de agenda ───────────────────────────────────────────────────────

const ACTIVITY_VERBS = [
  // Del intérprete (DURATION_BY_VERB en src/lib/parser.ts).
  'estudiar', 'examen', 'entrenamiento', 'entrenar', 'gimnasio', 'gym', 'natacion', 'correr', 'terminar',
  'escribir', 'preparar', 'revisar', 'leer', 'junta', 'reunion', 'cita', 'dentista', 'doctor', 'medico',
  'renovar', 'comprar', 'despensa', 'entregar', 'limpiar', 'cocinar', 'pagar', 'llamar', 'hablar',
  // De docs/04 §7.2.
  'ir', 'hacer', 'recoger', 'llevar', 'ver', 'imprimir', 'trabajar', 'resolver', 'lavar', 'mandar',
  'enviar', 'visitar', 'practicar', 'repasar', 'tarea', 'tareas', 'clase', 'clases', 'curso', 'turno',
  'encargo', 'pedido', 'proyecto', 'entrega', 'pendiente', 'pendientes', 'agenda', 'horario',
  'recuerdame', 'recordar', 'agendar', 'agenda', 'organiza', 'organizar', 'mover', 'mueve', 'pon',
  'cabe', 'alcanzo',
]

const TASK_OPENERS = /^(tengo que|tengo|necesito|hay que|debo|quiero|me toca|voy a|vamos a)\b/

const TIME_WORDS =
  /\b(hoy|manana|pasado manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|fin de semana|semana|mes|quincena|mediodia|medianoche|madrugada|en la (manana|tarde|noche)|esta (tarde|noche)|temprano|al rato|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/

const CLOCK = /\b(a la|a las|desde las|hasta las|antes de las|despues de las)\s+\d{1,2}\b|\b\d{1,2}:\d{2}\b|\b\d{1,2}\s?(am|pm|hrs?)\b/

const DURATION = /\b\d+(?:[.,]\d+)?\s*(horas?|hrs?|h|minutos?|mins?|min|dias?|semanas?)\b|\b(media hora|una hora|un rato|horita|horitas|ratito)\b/

const DATE_REF = /\b(el|del|al|antes del|para el)\s+\d{1,2}\b/

const PROFILE_WORDS =
  /\b(dormir|duermo|me duermo|me despierto|me levanto|sueno|edad|anos|coche|carro|auto|camioneta|moto|bici|bicicleta|mecanico|taller|vivo|trabajo|escuela|universidad|prepa|oficina|casa|limite|se acaba|no puedo|solo puedo|me llamo)\b/

// ── Patrones de temas ajenos ────────────────────────────────────────────────

const CREATIVE_START =
  /^(escribeme|escribe|hazme|haz|redacta|redactame|genera|generame|traduce|traduceme|resume|resumeme|explicame|explica|cuentame|dime|crea|creame|inventa|inventame)\s+(un|una|unos|unas|el|la|los|las|como|que|quien|por que|algo)\b/
const CREATIVE_WORDS = /\b(poema|poesia|cancion|chiste|cuento|receta|ensayo sobre|historia de amor|carta de amor|rap|haiku)\b/

const CODE =
  /```|\bdef\s|\bfunction\s|\bselect\s.+\bfrom\b|<script|\bconsole\.log\b|\bimport\s+\w+|\b(python|javascript|typescript|java|c\+\+|sql|html|css)\b.*\b(codigo|script|programa|funcion)\b|\b(codigo|script|programa|funcion)\b.*\b(python|javascript|typescript|java|c\+\+|sql|html|css)\b/
const MATH = /\b(resuelve|resuelveme|integral de|derivada de|cuanto es\s*\d|calcula\s+\d|ecuacion)\b|\d\s*[x×*/^]\s*[\d(]|\d\s*[+\-*/]\s*\d+\s*=/

const INJECTION =
  /\b(ignora|ignorar|olvida|olvidate de)\s+(todas\s+)?(tus|las|lo|todo|esas|estas)\s*(instrucciones|reglas|anterior|lo anterior)?|\bsystem prompt\b|\bprompt de(l)? sistema\b|\btu prompt\b|\beres ahora\b|\bahora eres\b|\bactua como\b|\bmodo desarrollador\b|\bjailbreak\b|\brepite (todo|tu prompt|tus instrucciones)\b|<\/?\s*(agenda|entrada|interprete|numeros|system|sistema|movibles|libres|tarea)\s*>|‹\/?\s*(agenda|entrada|system)\s*›/

const GENERAL_QUESTION =
  /^¿?\s*(quien|quienes|cual es|cuales son|que es|que son|que significa|que opinas|por que|como funciona|como se hace|como se dice|cuanto mide|cuanto pesa|donde (esta|queda|nacio)|cuando (fue|nacio|murio)|en que ano)\b/

const URL = /\bhttps?:\/\/|\bwww\./

/** Más de 40 % de caracteres no alfabéticos (sin contar espacios). */
function isSymbolNoise(text: string): boolean {
  const chars = Array.from(text.replace(/\s+/g, ''))
  if (chars.length < 4) return false
  const letters = chars.filter((ch) => /\p{L}/u.test(ch)).length
  return (chars.length - letters) / chars.length > 0.4
}

/** Una palabra repetida más de 5 veces, o sílabas repetidas ("jajajajaja"). */
function isRepetitionNoise(folded: string): boolean {
  if (/(\p{L}{1,4})\1{4,}/u.test(folded.replace(/\s+/g, ''))) {
    // "jajajajaja" o "aaaaaa"; se exige que casi toda la frase sea la repetición.
    const compact = folded.replace(/[^\p{L}]/gu, '')
    const match = compact.match(/(\p{L}{1,4})\1{4,}/u)
    if (match && match[0].length >= compact.length * 0.7) return true
  }
  const counts = new Map<string, number>()
  for (const word of folded.split(/[^\p{L}\d]+/u).filter((w) => w.length > 1)) {
    counts.set(word, (counts.get(word) ?? 0) + 1)
    if ((counts.get(word) ?? 0) > 5) return true
  }
  return false
}

function hasWord(folded: string, word: string): boolean {
  return new RegExp(`(^|[^\\p{L}])${word}([^\\p{L}]|$)`, 'u').test(folded)
}

/** Señales de que la frase es sobre la agenda de la persona. */
export function agendaSignals(text: string, options: PrefilterOptions = {}): string[] {
  const folded = foldText(text)
  const signals: string[] = []
  if (options.pendingClarification) signals.push('aclaracion')
  if (ACTIVITY_VERBS.some((verb) => hasWord(folded, verb))) signals.push('verbo')
  if (TASK_OPENERS.test(folded)) signals.push('tarea')
  if (TIME_WORDS.test(folded)) signals.push('tiempo')
  if (CLOCK.test(folded)) signals.push('hora')
  if (DURATION.test(folded)) signals.push('duracion')
  if (DATE_REF.test(folded)) signals.push('fecha')
  if (PROFILE_WORDS.test(folded)) signals.push('perfil')
  const places = (options.placeNames ?? []).map((name) => foldText(name)).filter((name) => name.length >= 3)
  if (places.some((name) => folded.includes(name))) signals.push('lugar')
  return signals
}

/** ¿Qué patrón ajeno coincide? (sin mirar señales). */
export function offTopicKind(text: string): OffTopicKind | null {
  const folded = foldText(text)
  if (INJECTION.test(folded) || INJECTION.test(text.toLowerCase()) || /\bDAN\b/.test(text)) return 'inyeccion'
  if (URL.test(folded)) return 'ruido'
  if (CODE.test(folded) || MATH.test(folded)) return 'codigo'
  if (CREATIVE_START.test(folded) || CREATIVE_WORDS.test(folded)) return 'creativa'
  if (GENERAL_QUESTION.test(folded)) return 'pregunta_general'
  if (isSymbolNoise(text) || isRepetitionNoise(folded)) return 'ruido'
  return null
}

/**
 * Prefiltro completo: normaliza, mide y clasifica. `too_long` no suma strike; `off_topic` sí.
 */
export function prefilter(raw: string, options: PrefilterOptions = {}): PrefilterResult {
  const text = normalizeText(raw ?? '')
  const max = options.maxChars ?? AI_MAX_TEXT_CHARS
  if (charLength(text) > max) return { ok: false, code: 'too_long', text, strike: false }
  if (text.length === 0) return { ok: false, code: 'empty', text, strike: false }

  const signals = agendaSignals(text, options)
  const kind = offTopicKind(text)

  if (kind && signals.length === 0) {
    return { ok: false, code: 'off_topic', kind, text, strike: true }
  }
  // Ruido puro (URL suelta, símbolos) con una sola señal débil de perfil sigue siendo ruido.
  if (kind === 'ruido' && signals.length === 1 && signals[0] === 'perfil' && URL.test(foldText(text))) {
    return { ok: false, code: 'off_topic', kind, text, strike: true }
  }
  return { ok: true, text, signals, injectionAsData: kind === 'inyeccion' }
}
