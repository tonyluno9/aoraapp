import {
  analyzePhrase,
  hasCategoryKeyword,
  hasExplicitDuration,
  hasKnownDuration,
  normalizeText,
  type ParseContext,
  type ParsedTask,
  type PhraseAnalysis,
} from '../parser'
import { AI_CONFIDENCE_THRESHOLD } from '../../../supabase/functions/_shared/contracts.ts'

/**
 * Confianza del intérprete con los códigos de docs/04-ia.md §2.1. Usa `analyzePhrase` sin
 * cambiarlo y le suma las penalizaciones por fragmento. La confianza global es la mínima
 * de las tareas (una mal entendida basta para pedir ayuda).
 */

export type ConfidenceReason =
  | 'titulo_vacio'
  | 'duracion_desconocida'
  | 'tiempo_sin_interpretar'
  | 'restriccion_desconocida'
  | 'dominio_desconocido'
  | 'titulo_largo'
  | 'muchas_tareas'
  | 'secuencia'
  | 'alternativas'
  | 'negacion'
  | 'tiempo_coloquial'
  | 'categoria_por_defecto'
  | 'recurrencia_rara'
  /** Del intérprete: cantidades u horarios sin acomodar, frase vaga, frase muy larga. */
  | 'interprete_dudoso'

export const PENALTY: Record<Exclude<ConfidenceReason, 'restriccion_desconocida'>, number> = {
  titulo_vacio: 0.6,
  duracion_desconocida: 0.25,
  tiempo_sin_interpretar: 0.3,
  dominio_desconocido: 0.35,
  titulo_largo: 0.15,
  muchas_tareas: 0.1,
  secuencia: 0.2,
  alternativas: 0.3,
  negacion: 0.3,
  tiempo_coloquial: 0.2,
  categoria_por_defecto: 0.05,
  recurrencia_rara: 0.4,
  interprete_dudoso: 0.25,
}

/** Lo que conviene revisar en la tarjeta (se pinta en ámbar). */
export type ReviewField = 'title' | 'duration' | 'when' | 'category'

export const REVIEW_BY_REASON: Partial<Record<ConfidenceReason, ReviewField>> = {
  titulo_vacio: 'title',
  titulo_largo: 'title',
  duracion_desconocida: 'duration',
  dominio_desconocido: 'duration',
  tiempo_sin_interpretar: 'when',
  tiempo_coloquial: 'when',
  alternativas: 'when',
  secuencia: 'when',
  categoria_por_defecto: 'category',
}

export interface FragmentOutcome {
  taskId: string
  confidence: number
  reasons: ConfidenceReason[]
  review: ReviewField[]
}

export interface ParseOutcome {
  analysis: PhraseAnalysis
  tasks: ParsedTask[]
  /** 0 a 1 = mínimo de las confianzas por fragmento. */
  confidence: number
  reasons: ConfidenceReason[]
  /** Fuerza IA aunque la confianza sea alta. */
  unknownConstraint: boolean
  fragments: FragmentOutcome[]
}

const LEFTOVER_TIME =
  /\b(a las?|antes|despues|hasta|desde|entre|temprano|al rato|en la (manana|tarde|noche)|\d{1,2})\b/
const UNKNOWN_CONSTRAINT =
  /\b(no puedo|no me pongas|solo puedo|nada (antes|despues)|limite|se (me )?acaba|mecanico|taller|vacaciones|turno|de noche|no hay|sin (coche|carro|internet))\b/
const UNKNOWN_DOMAIN =
  /\b(encargo|pedido|impresion|imprimir|impresora|lavadora|secadora|horno|render|compilar|hornear|maquina)\b/
const SEQUENCE = /\b(luego|de ahi|despues de eso|mientras|en cuanto|antes de irme)\b/
const ALTERNATIVES = /\b(o el|o la|lo que me quede|cuando se pueda|el que sea)\b/
const COLLOQUIAL_TIME = /\b(horitas?|ratito|un rato|al rato|tempranito|en chinga)\b/
const RARE_RECURRENCE = /\b(cada (tercer|segundo|cuarto|ultimo)|cada \d+ (dias|semanas) excepto|dias habiles)\b/

function round(value: number): number {
  return Math.max(0, Math.min(1, Math.round(value * 100) / 100))
}

/** Penalizaciones de una tarea, sobre su fragmento original y su título limpio. */
export function scoreTask(task: ParsedTask, learned?: Record<string, number>): FragmentOutcome {
  const norm = normalizeText(task.raw)
  const title = normalizeText(task.title)
  const reasons: ConfidenceReason[] = []
  const explicitDuration = hasExplicitDuration(task.raw)

  const useful = title.replace(/[^a-z0-9ñ]/g, '')
  if (task.title === 'Tarea nueva' || useful.length < 2) reasons.push('titulo_vacio')
  const learnedHit = learned ? learned[title] !== undefined : false
  if (!explicitDuration && !hasKnownDuration(norm) && !learnedHit && task.attendance !== 'desatendida') {
    reasons.push('duracion_desconocida')
  }
  if (LEFTOVER_TIME.test(title)) reasons.push('tiempo_sin_interpretar')
  if (UNKNOWN_DOMAIN.test(norm) && !explicitDuration) {
    reasons.push('dominio_desconocido')
    if (!reasons.includes('duracion_desconocida')) reasons.push('duracion_desconocida')
  }
  if (title.split(/\s+/).filter(Boolean).length > 8) reasons.push('titulo_largo')
  if (SEQUENCE.test(norm)) reasons.push('secuencia')
  if (ALTERNATIVES.test(norm)) reasons.push('alternativas')
  if (/^no\s/.test(norm)) reasons.push('negacion')
  if (COLLOQUIAL_TIME.test(norm)) reasons.push('tiempo_coloquial')
  if (task.category === 'personal' && !hasCategoryKeyword(norm)) reasons.push('categoria_por_defecto')
  if (RARE_RECURRENCE.test(norm)) reasons.push('recurrencia_rara')
  if (UNKNOWN_CONSTRAINT.test(norm)) reasons.push('restriccion_desconocida')

  let confidence = 1
  for (const reason of reasons) {
    if (reason !== 'restriccion_desconocida') confidence -= PENALTY[reason]
  }
  const review = [...new Set(reasons.map((reason) => REVIEW_BY_REASON[reason]).filter(Boolean))] as ReviewField[]
  return { taskId: task.id, confidence: round(confidence), reasons, review }
}

/**
 * `parsePhraseWithConfidence` de docs/04 §2.1. `analysis` es el resultado de siempre del
 * intérprete (tareas y datos de perfil); encima van los códigos y la confianza.
 */
export function parsePhraseWithConfidence(
  text: string,
  now: Date = new Date(),
  ctx: ParseContext & { learnedDurations?: Record<string, number> } = {},
): ParseOutcome {
  const analysis = analyzePhrase(text, now, ctx)
  const fragments = analysis.tasks.map((task) => scoreTask(task, ctx.learnedDurations))
  const reasons = new Set<ConfidenceReason>()
  for (const fragment of fragments) for (const reason of fragment.reasons) reasons.add(reason)

  let confidence = fragments.length > 0 ? Math.min(...fragments.map((item) => item.confidence)) : 1
  if (analysis.tasks.length > 4) {
    reasons.add('muchas_tareas')
    confidence -= PENALTY.muchas_tareas
  }
  // Lo que el intérprete ya sabía que no entendió (cantidades sueltas, frase vaga o larga).
  if (analysis.needsAI && analysis.confidence < AI_CONFIDENCE_THRESHOLD && analysis.tasks.length > 0) {
    const doubtful = analysis.reasons.some((reason) => !reason.startsWith('No dijiste día'))
    if (doubtful) {
      reasons.add('interprete_dudoso')
      confidence = Math.min(confidence, analysis.confidence)
    }
  }

  // "Mi límite de Claude se acaba a las 3": se entiende, pero el sentido es ambiguo (§5.1).
  const resourceLimit = analysis.profileUpdates.some((update) => update.kind === 'limite-recurso')
  const unknownConstraint = reasons.has('restriccion_desconocida') || resourceLimit
  if (resourceLimit) reasons.add('restriccion_desconocida')

  return {
    analysis,
    tasks: analysis.tasks,
    confidence: round(confidence),
    reasons: [...reasons],
    unknownConstraint,
    fragments,
  }
}

/** ¿Se resuelve sin IA? Confianza ≥ 0.8 y sin restricción desconocida. */
export function resolvesLocally(outcome: ParseOutcome): boolean {
  return outcome.confidence >= AI_CONFIDENCE_THRESHOLD && !outcome.unknownConstraint
}

/** ¿La única duda es la duración de una sola tarea? Entonces basta `estimate`. */
export function onlyDurationDoubt(outcome: ParseOutcome): boolean {
  if (outcome.tasks.length !== 1 || outcome.unknownConstraint) return false
  const reasons = outcome.reasons.filter((reason) => reason !== 'categoria_por_defecto')
  return reasons.length === 1 && reasons[0] === 'duracion_desconocida'
}
