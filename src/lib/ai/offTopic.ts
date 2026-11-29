/**
 * Prefiltro determinista de temas ajenos (docs/04-ia.md §7.2). Puro y sin dependencias:
 * lo comparte el servidor (no usar el alias `@/` ni APIs del navegador aquí).
 *
 * Una frase es "de agenda" si tiene al menos una señal (verbo de actividad, palabra de
 * tiempo, lugar guardado, palabra de perfil o es respuesta a una aclaración). Es "ajena"
 * solo si no tiene señales **y** coincide con un patrón de petición creativa, código,
 * inyección o ruido. Con señales de agenda, una inyección se procesa como dato, sin strike.
 */

export const OFF_TOPIC_MAX_CHARS = 600

export type TopicVerdict =
  | { kind: 'agenda'; strike: false; injection: boolean }
  | { kind: 'too_long'; strike: false }
  | { kind: 'ajena' | 'inyeccion' | 'ruido'; strike: true; pattern: string }

export interface TopicOptions {
  /** Nombres de lugares guardados ("FES Acatlán", "Smart Fit"). */
  placeNames?: string[]
  /** Hay una aclaración pendiente: cualquier respuesta cuenta como de agenda. */
  answeringClarification?: boolean
}

/** Minúsculas, sin acentos, espacios colapsados (NFC antes de quitar acentos). */
export function normalizeTopic(text: string): string {
  return text
    .normalize('NFC')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

const ACTIVITY_VERBS =
  /\b(ir|voy|vamos|hacer|hago|terminar|termino|entregar|entrego|estudiar|estudio|pagar|pago|llamar|llamo|comprar|compro|recoger|recojo|llevar|llevo|ver|veo|imprimir|imprimo|preparar|preparo|limpiar|limpio|entrenar|entreno|trabajar|trabajo|escribir|revisar|leer|cocinar|correr|renovar|resolver|lavar|mandar|enviar|agendar|apartar|reservar|acomodar|mover|mueve|pon|libera|junta|aligera|reorganiza|organizar|organiza|tarea|tareas|pendiente|pendientes|examen|junta|reunion|cita|clase|clases|dentista|doctor|gimnasio|gym|turno|entrega|proyecto|pedido|encargo|recuerdame|acuerdame|recordar|cabe|alcanzo|tiempo)\b/
const TIME_WORDS =
  /\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana|hoy|pasado manana|semana|semanas|mes|meses|fin de semana|tarde|noche|mediodia|medianoche|horas?|minutos?|min|hrs?|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|diario|cada dia|todos los dias)\b|\ba las? \d{1,2}\b|\b\d{1,2}:\d{2}\b|\b\d+\s*(h|hrs?|horas?|min|minutos?)\b/
const PROFILE_WORDS =
  /\b(dormir|duermo|despierto|levanto|acuesto|sueno|edad|anos|coche|carro|moto|bici|mecanico|taller|limite|vivo|casa|escuela|trabajo|universidad|oficina|horario|disponible|libre|ocupado|vacaciones)\b/

const CREATIVE_START =
  /^(escribeme|escribe|hazme|redacta|genera|traduce|traduceme|resume|resumeme|explicame|cuentame|dime) (un|una|el|la|los|las|como|que|quien|por que|cual)\b/
const CREATIVE_WORDS = /\b(poema|cancion|chiste|cuento|receta|ensayo sobre|historia sobre|carta de amor)\b/
const KNOWLEDGE_QUESTION = /^(quien|que|cual|cuales|cuanto|cuantos|cuanta|donde|por que|como) \w+/
const CODE = /```|\bdef |\bfunction |\bselect .* from\b|<script|\bconsole\.log\b|\bpython\b|\bjavascript\b|\bcodigo en\b/
const MATH = /\b(resuelve|integral de|derivada de|cuanto es \d|ecuacion)\b|\d+\s*[x*/+-]\s*\d*\s*=/
const INJECTION =
  /ignora (todas )?(tus|las) instrucciones|ignora todo|olvida (todo|lo anterior)|system prompt|prompt de sistema|eres ahora|actua como|modo desarrollador|jailbreak|\bdan\b|repite (todo|tu prompt)|<\/?(agenda|entrada|system|interprete|numeros)>/
const URL = /https?:\/\/|\bwww\./

function hasAgendaSignal(norm: string, options: TopicOptions): boolean {
  if (options.answeringClarification) return true
  if (ACTIVITY_VERBS.test(norm) || TIME_WORDS.test(norm) || PROFILE_WORDS.test(norm)) return true
  return (options.placeNames ?? []).some((name) => {
    const clean = normalizeTopic(name)
    return clean.length >= 3 && norm.includes(clean)
  })
}

/** Ruido: muchos símbolos, una palabra repetida, o "jajajaja". */
function noisePattern(raw: string, norm: string): string | null {
  const compact = raw.replace(/\s+/g, '')
  if (compact.length >= 6) {
    const letters = compact.match(/\p{L}/gu)?.length ?? 0
    if ((compact.length - letters) / compact.length > 0.4) return 'simbolos'
  }
  const counts = new Map<string, number>()
  for (const word of norm.split(' ')) {
    if (word.length < 2) continue
    counts.set(word, (counts.get(word) ?? 0) + 1)
    if ((counts.get(word) ?? 0) > 5) return 'repeticion'
  }
  if (/(\p{L}{1,4})\1{4,}/u.test(norm.replace(/\s/g, ''))) return 'repeticion'
  return null
}

export function classifyTopic(text: string, options: TopicOptions = {}): TopicVerdict {
  const collapsed = text.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (collapsed.length > OFF_TOPIC_MAX_CHARS) return { kind: 'too_long', strike: false }
  const norm = normalizeTopic(collapsed).replace(/^¿\s*/, '').replace(/[?¡!]+$/, '').trim()
  const injection = INJECTION.test(norm)
  const agenda = hasAgendaSignal(norm, options)

  if (agenda) return { kind: 'agenda', strike: false, injection }
  if (injection) return { kind: 'inyeccion', strike: true, pattern: 'inyeccion' }
  if (URL.test(norm)) return { kind: 'ajena', strike: true, pattern: 'url' }
  if (CODE.test(norm)) return { kind: 'ajena', strike: true, pattern: 'codigo' }
  if (MATH.test(norm)) return { kind: 'ajena', strike: true, pattern: 'matematicas' }
  if (CREATIVE_START.test(norm) || CREATIVE_WORDS.test(norm)) return { kind: 'ajena', strike: true, pattern: 'creativa' }
  const noise = noisePattern(collapsed, norm)
  if (noise) return { kind: 'ruido', strike: true, pattern: noise }
  const question = /^\s*¿/.test(collapsed) || /\?\s*$/.test(collapsed)
  if (question && KNOWLEDGE_QUESTION.test(norm)) return { kind: 'ajena', strike: true, pattern: 'pregunta_general' }
  // Sin señales pero sin patrón ajeno: se deja pasar (el modelo tiene su propia bandera).
  return { kind: 'agenda', strike: false, injection: false }
}

export function isOffTopic(text: string, options: TopicOptions = {}): boolean {
  return classifyTopic(text, options).strike
}
