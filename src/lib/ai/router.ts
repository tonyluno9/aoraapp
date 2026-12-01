import type {
  AIAction,
  AIContext,
  AIModel,
  AIParserHint,
  AIQuotaInfo,
  AskResult,
  EstimateResult,
  InterpretResult,
  ProfileUpdateResult,
  ReplanResult,
} from '../../../supabase/functions/_shared/contracts.ts'
import { AI_MAX_TEXT_CHARS } from '../../../supabase/functions/_shared/contracts.ts'
import type { Availability, DayConstraint, Place, Profile, Resource, SleepLog, Task, TransportMode } from '../types'
import type { ParsedTask, PhraseAnalysis } from '../parser'
import { formatDuration } from '../dates'
import type { PlanContext } from '../scheduler'
import { CLOUD_ENABLED } from '../cloud/mode'
import { classifyTopic, type TopicVerdict } from './offTopic'
import {
  onlyDurationDoubt,
  parsePhraseWithConfidence,
  resolvesLocally,
  type ParseOutcome,
  type ReviewField,
} from './confidence'
import { applyProfileRules, type ProfileRulesResult } from './profileRules'
import { REARRANGE_EXISTING, isReplanRequest, parseReplan, applyReplan, type ParsedReplan, type ReplanOutcome, type ReplanState } from './replanRules'
import { answerAsk, freeSlotsText, isQuestion, parseAsk, verifyProposal, type AskProposal, type AskQuery } from './askRules'
import { buildCompactAgenda, type CompactAgenda } from './compactAgenda'
import { AI_ERROR_MESSAGES, callAI, failureMessage, type AIClientErrorCode, type AIClientFailure, type AICallResult } from './client'
import { applyEstimate, interpretToCapture, profileFactsToUpdates } from './interpret'
import { BUCKET_OF, checkQuota, useAIStatus } from './status'

/**
 * Enrutador "¿hace falta IA?" (docs/04-ia.md §2). Primero reglas, luego Haiku; el servidor
 * decide si escala a Sonnet. Si la IA falla, no hay cuota, no hay sesión o estamos en modo
 * local, siempre queda el resultado del intérprete local con los campos dudosos en ámbar.
 */

// ── Decisión (pura) ──────────────────────────────────────────────────────────

/** Frases de perfil que las reglas no entienden ("esta semana trabajo de noche"). */
const PROFILE_HINT =
  /\b(trabajo de (noche|dia|madrugada)|salgo del trabajo|entro a trabajar|entro al trabajo|me dedico a|soy (estudiante|enfermer[oa]|doctor[a]?|maestr[oa]|mesero|mesera|chofer|disenador[a]?))\b/

export type RouteDecision =
  | { kind: 'blocked'; reason: 'too_long' | 'off_topic'; verdict: TopicVerdict }
  | { kind: 'ask'; local: AskQuery | null }
  | { kind: 'replan'; local: ParsedReplan | null }
  | {
      kind: 'capture'
      profile: ProfileRulesResult
      outcome: ParseOutcome | null
      /** null = sin IA. */
      ai: null | 'interpret' | 'estimate' | 'profile_update'
      /**
       * Las reglas ya lo entendieron y Haiku solo lo revisa (título, día, hora, duración): se
       * muestra lo de las reglas al instante y, si Haiku no puede (sin red, sin cuota, modo
       * local), se queda así sin avisos. Ver docs/04 §2.
       */
      review?: boolean
    }

export interface DecideOptions {
  now?: Date
  places?: Place[]
  resources?: Resource[]
  answeringClarification?: boolean
  learnedDurations?: Record<string, number>
  /** Lo que se resuelve con reglas no pasa por la revisión de Haiku (vista previa al instante). */
  localOnly?: boolean
}

export function decideRoute(text: string, options: DecideOptions = {}): RouteDecision {
  const now = options.now ?? new Date()
  const verdict = classifyTopic(text, {
    placeNames: options.places?.map((place) => place.name),
    answeringClarification: options.answeringClarification,
  })
  if (verdict.kind === 'too_long') return { kind: 'blocked', reason: 'too_long', verdict }
  if (verdict.strike) return { kind: 'blocked', reason: 'off_topic', verdict }

  if (!options.answeringClarification && isQuestion(text)) {
    return { kind: 'ask', local: parseAsk(text, now) }
  }
  if (!options.answeringClarification && isReplanRequest(text)) {
    const parsed = parseReplan(text)
    // Una frase de captura con "pon…" ("pon la lavadora") no es reorganización: solo cuenta
    // si se reconoció una regla o si habla de la semana.
    if (parsed || /\b(semana|todo lo|mis tareas|mi agenda|mi horario)\b/.test(text.toLowerCase()) || REARRANGE_EXISTING.test(normalize(text))) {
      return { kind: 'replan', local: parsed?.complete ? parsed : null }
    }
  }

  const profile = applyProfileRules(text, now, options.places ?? [])
  if (profile.rest.length === 0) return { kind: 'capture', profile, outcome: null, ai: null }

  const outcome = parsePhraseWithConfidence(profile.rest, now, {
    places: options.places,
    resources: options.resources,
    learnedDurations: options.learnedDurations,
  })
  if (options.answeringClarification) return { kind: 'capture', profile, outcome, ai: 'interpret' }
  // Una frase de perfil que las reglas no entendieron ("esta semana trabajo de noche").
  const profileHint = PROFILE_HINT.test(normalize(profile.rest))
  if (profileHint && outcome.tasks.length <= 2 && outcome.analysis.profileUpdates.length === 0) {
    return { kind: 'capture', profile, outcome, ai: 'profile_update' }
  }
  // Varias tareas en una frase: Haiku las revisa siempre (pedido del dueño). El dictado junta,
  // parte mal o cambia palabras ("entrar mi reporte", "junta" → "justa"), y una tarea sola el
  // intérprete la saca bien, pero varias no. Cuesta poco; sin IA queda el resultado local.
  if (outcome.tasks.length >= 2) return { kind: 'capture', profile, outcome, ai: 'interpret' }
  // Una sola tarea que las reglas entendieron también la revisa Haiku (pedido del dueño, como
  // Muse): las reglas se quedan con frases como "agrega una tarea que sea…" en el título o
  // le dan otro sentido. Se ve al instante lo de las reglas y Haiku lo corrige si hace falta.
  // Sin tareas (solo un dato del perfil que las reglas ya entendieron) no hay nada que revisar.
  if (resolvesLocally(outcome)) {
    const review = !options.localOnly && outcome.tasks.length > 0
    return { kind: 'capture', profile, outcome, ai: review ? 'interpret' : null, ...(review ? { review } : {}) }
  }
  return { kind: 'capture', profile, outcome, ai: onlyDurationDoubt(outcome) ? 'estimate' : 'interpret' }
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** ¿La decisión necesita IA? */
export function needsAI(decision: RouteDecision): AIAction | null {
  if (decision.kind === 'ask') return decision.local ? null : 'ask'
  if (decision.kind === 'replan') return decision.local ? null : 'replan'
  if (decision.kind === 'capture') return decision.ai
  return null
}

// ── Contexto ─────────────────────────────────────────────────────────────────

export interface RouterState {
  tasks: Task[]
  availability: Availability
  profile: Profile
  places: Place[]
  transport: TransportMode[]
  resources: Resource[]
  dayConstraints: DayConstraint[]
  sleepLogs: SleepLog[]
}

export function buildContext(
  state: RouterState,
  now: Date,
  action: AIAction,
  travelLookup?: Map<string, number>,
): { context: AIContext; agenda: CompactAgenda } {
  const agenda = buildCompactAgenda({ ...state, now, travelLookup }, action)
  return {
    agenda,
    context: {
      agenda: agenda.text,
      now: now.toISOString(),
      tz: state.profile.timezone || 'America/Mexico_City',
      locale: 'es-MX',
    },
  }
}

function parserHint(outcome: ParseOutcome | null): AIParserHint | undefined {
  if (!outcome) return undefined
  return {
    confidence: outcome.confidence,
    reasons: outcome.reasons,
    summary: outcome.tasks.slice(0, 8).map((task) => {
      const when = task.scheduledAt ? 'con hora' : task.deadline ? 'con fecha' : 'sin fecha'
      return `"${task.title.slice(0, 60)}" → ${formatDuration(task.durationMin)} ${when}`
    }),
  }
}

// ── Dependencias (inyectables en pruebas) ────────────────────────────────────

export interface RouterDeps {
  state: RouterState
  now?: Date
  /** Contexto del planeador (`planContextFrom`) para simular preguntas y reorganizaciones. */
  planContext: PlanContext
  travelLookup?: Map<string, number>
  call?: typeof callAI
  /** Sin esto se usa `CLOUD_ENABLED` (modo local = sin IA). */
  aiAvailable?: boolean
  signal?: AbortSignal
}

/** Si la IA no se puede usar, por qué (antes de llamar). */
function precheck(action: AIAction, deps: RouterDeps): AIClientFailure | null {
  const available = deps.aiAvailable ?? CLOUD_ENABLED
  if (!available) return { ok: false, error: 'local_mode', message_es: AI_ERROR_MESSAGES.local_mode }
  const quota = checkQuota(action, useAIStatus.getState(), deps.now ?? new Date())
  if (!quota.ok) {
    const failure: AIClientFailure = { ok: false, error: quota.reason, message_es: '', resets_at: quota.resetsAt }
    failure.message_es = failureMessage(failure)
    return failure
  }
  return null
}

/** Guarda lo que dijo el servidor de la cuota o del bloqueo. */
function remember<A extends AIAction>(action: A, response: AICallResult<A>): AIQuotaInfo | null {
  const status = useAIStatus.getState()
  if (response.ok) {
    status.recordQuota(response.quota)
    return response.quota
  }
  if (response.error === 'quota_exceeded' || response.error === 'cost_cap') {
    status.recordExhausted(BUCKET_OF[action], response.resets_at)
  }
  if (response.error === 'blocked') status.recordBlocked(response.retry_after_s)
  return null
}

// ── Captura ──────────────────────────────────────────────────────────────────

export type CaptureBadge = 'sin_ia' | 'con_ia' | 'revisar'

export interface CaptureOutcome {
  decision: RouteDecision
  analysis: PhraseAnalysis
  /** Tarea → la que va antes. */
  afterIds: Record<string, string>
  /** Campos en ámbar por tarea. */
  review: Record<string, ReviewField[]>
  badge: CaptureBadge
  /** Nota corta para la persona ("La IA no está disponible en modo local"). */
  notice: string | null
  clarification: { question: string; options: string[] } | null
  quota: AIQuotaInfo | null
  /** La frase no se procesó (fuera de tema o demasiado larga). */
  blocked: { reason: 'off_topic' | 'too_long' | AIClientErrorCode; message: string } | null
  /** Si la frase era pregunta o reorganización, lo que respondió el asistente. */
  assistant: AssistantOutcome | null
  model: AIModel | null
  usedAI: boolean
  failure: AIClientFailure | null
}

function emptyAnalysis(): PhraseAnalysis {
  return { tasks: [], profileUpdates: [], confidence: 1, reasons: [], needsAI: false }
}

/** Resultado local: reglas de perfil + intérprete, con los campos dudosos marcados. */
function localCapture(decision: Extract<RouteDecision, { kind: 'capture' }>): Pick<CaptureOutcome, 'analysis' | 'review'> {
  const analysis = decision.outcome?.analysis ?? emptyAnalysis()
  const review: Record<string, ReviewField[]> = {}
  for (const fragment of decision.outcome?.fragments ?? []) review[fragment.taskId] = fragment.review
  return {
    analysis: {
      ...analysis,
      profileUpdates: [...decision.profile.updates, ...analysis.profileUpdates],
    },
    review,
  }
}

export interface CaptureOptions {
  /** Respuesta a una aclaración de la IA: se manda junto con la frase original. */
  clarification?: { question: string; answer: string; original: string }
  /** Solo las reglas: la vista previa que se ve mientras Haiku revisa. */
  localOnly?: boolean
}

const WEEKDAY_NAME = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

/**
 * "El sábado no puedo, tengo torneo": la regla se queda con "el sábado no puedo" y a Haiku le
 * llega "tengo torneo" sin el día (y pregunta cuándo). Se le pega el día de lo que se quitó.
 */
function withDayHint(rest: string, updates: Array<{ kind: string; date?: string }>): string {
  const dated = updates.find((update) => (update.kind === 'bloqueo-dia' || update.kind === 'disponibilidad-dia') && update.date)
  if (!dated?.date || /\b(?:hoy|ma[nñ]ana|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\b/i.test(rest)) return rest
  const day = new Date(`${dated.date}T12:00:00`)
  return `${rest} (el ${WEEKDAY_NAME[day.getDay()]} ${day.getDate()})`
}

export async function routeCapture(text: string, deps: RouterDeps, options: CaptureOptions = {}): Promise<CaptureOutcome> {
  const now = deps.now ?? new Date()
  const answering = Boolean(options.clarification)
  const decision = decideRoute(answering ? options.clarification!.original : text, {
    now,
    places: deps.state.places,
    resources: deps.state.resources,
    answeringClarification: answering,
    localOnly: options.localOnly,
  })

  const base: CaptureOutcome = {
    decision,
    analysis: emptyAnalysis(),
    afterIds: {},
    review: {},
    badge: 'sin_ia',
    notice: null,
    clarification: null,
    quota: null,
    blocked: null,
    assistant: null,
    model: null,
    usedAI: false,
    failure: null,
  }

  if (decision.kind === 'blocked') {
    const message = decision.reason === 'too_long' ? AI_ERROR_MESSAGES.too_long : AI_ERROR_MESSAGES.off_topic
    return { ...base, blocked: { reason: decision.reason, message } }
  }
  if (decision.kind === 'ask' || decision.kind === 'replan') {
    const assistant = await runAssistantDecision(text, decision, deps)
    return { ...base, assistant, badge: assistant.source === 'ia' ? 'con_ia' : 'sin_ia', quota: assistant.quota ?? null }
  }

  const local = localCapture(decision)
  const action = decision.ai
  if (!action) return { ...base, ...local }

  const unavailable = precheck(action, deps)
  // Si solo era revisar lo que las reglas ya entendieron, sin Haiku se queda así, sin avisos.
  if (unavailable && decision.review) return { ...base, ...local }
  if (unavailable) {
    return { ...base, ...local, badge: 'revisar', notice: unavailable.message_es, failure: unavailable }
  }

  const sourceText = answering
    ? `${options.clarification!.original}\nRespuesta a "${options.clarification!.question}": ${options.clarification!.answer}`.slice(0, AI_MAX_TEXT_CHARS)
    : withDayHint(decision.profile.rest || text, decision.profile.updates)
  const call = deps.call ?? callAI
  const { context, agenda } = buildContext(deps.state, now, action, deps.travelLookup)

  if (action === 'estimate') {
    const task = decision.outcome!.tasks[0]
    const response = await call(
      {
        action: 'estimate',
        text: task.title,
        context: { ...context, agenda: '' },
        payload: { title: task.title, category: task.category },
        options: { allowEscalation: false },
      },
      { signal: deps.signal },
    )
    const quota = remember('estimate', response)
    if (!response.ok) {
      return { ...base, ...local, badge: 'revisar', notice: response.message_es, failure: response }
    }
    const result = response.result as EstimateResult
    if (result.off_topic) {
      return { ...base, blocked: { reason: 'off_topic', message: AI_ERROR_MESSAGES.off_topic }, quota, usedAI: true }
    }
    const refined = applyEstimate(task, result)
    return {
      ...base,
      analysis: { ...local.analysis, tasks: [refined, ...local.analysis.tasks.slice(1)] },
      review: { ...local.review, [refined.id]: ['duration'] },
      badge: 'con_ia',
      notice: `Estimé ${formatDuration(refined.durationMin)}; ajústalo si no es así.`,
      quota,
      model: response.model,
      usedAI: true,
    }
  }

  if (action === 'profile_update') {
    const response = await call(
      { action: 'profile_update', text: sourceText, context: { ...context, agenda: '' } },
      { signal: deps.signal },
    )
    const quota = remember('profile_update', response)
    if (!response.ok) return { ...base, ...local, badge: 'revisar', notice: response.message_es, failure: response }
    const result = response.result as ProfileUpdateResult
    if (result.off_topic) {
      return { ...base, blocked: { reason: 'off_topic', message: AI_ERROR_MESSAGES.off_topic }, quota, usedAI: true }
    }
    const updates = profileFactsToUpdates(result, now)
    return {
      ...base,
      analysis: { ...local.analysis, profileUpdates: [...decision.profile.updates, ...updates] },
      review: local.review,
      badge: 'con_ia',
      notice: updates.length === 0 ? 'No pude actualizar tu perfil con eso; hazlo en Perfil.' : null,
      quota,
      model: response.model,
      usedAI: true,
    }
  }

  const response = await call(
    {
      action: 'interpret',
      text: sourceText,
      context,
      parser: parserHint(decision.outcome),
      payload: answering ? { clarification: options.clarification!.question, answer: options.clarification!.answer } : undefined,
      options: { allowEscalation: true },
    },
    { signal: deps.signal },
  )
  const quota = remember('interpret', response)
  if (!response.ok && decision.review) return { ...base, ...local, quota }
  if (!response.ok) {
    if (response.error === 'off_topic') {
      return { ...base, blocked: { reason: 'off_topic', message: response.message_es }, failure: response }
    }
    return { ...base, ...local, badge: 'revisar', notice: response.message_es, failure: response }
  }
  const converted = interpretToCapture(response.result as InterpretResult, {
    now,
    places: deps.state.places,
    resources: deps.state.resources,
    codes: agenda,
    raw: text,
  })
  // Una revisión que no trae tareas (se fue de tema o solo pregunta algo) deja lo que entendieron
  // las reglas: ya eran claras, así que no se le pregunta nada a la persona.
  if (decision.review && (converted.offTopic || converted.tasks.length === 0)) {
    return { ...base, ...local, quota, model: response.model, usedAI: true }
  }
  if (decision.review) converted.clarification = null
  // El nombre con que dijiste un lugar ya guardado ("la Facultad de Ingeniería" → tu Escuela)
  // lo vieron las reglas; Haiku devuelve solo el código, así que el apodo se conserva.
  const spoken = new Map((decision.outcome?.tasks ?? []).flatMap((task) => (task.placeId && task.placeAlias ? [[task.placeId, task.placeAlias] as const] : [])))
  for (const task of converted.tasks) {
    if (task.placeId && !task.placeAlias && spoken.has(task.placeId)) task.placeAlias = spoken.get(task.placeId)
  }
  if (converted.offTopic) {
    return { ...base, blocked: { reason: 'off_topic', message: AI_ERROR_MESSAGES.off_topic }, quota, usedAI: true }
  }
  // Si la IA no devolvió nada útil, se queda lo del intérprete local.
  if (converted.tasks.length === 0 && converted.profileUpdates.length === 0 && !converted.clarification) {
    return { ...base, ...local, badge: 'revisar', notice: 'La IA no encontró nada nuevo; revisa lo que entendí.', quota, usedAI: true }
  }
  return {
    ...base,
    analysis: {
      tasks: converted.tasks,
      profileUpdates: [...decision.profile.updates, ...converted.profileUpdates],
      confidence: 1,
      reasons: [],
      needsAI: false,
    },
    afterIds: converted.afterIds,
    review: converted.review,
    badge: 'con_ia',
    clarification: converted.clarification,
    quota,
    model: response.model,
    usedAI: true,
  }
}

// ── Preguntas y reorganizaciones ─────────────────────────────────────────────

export type AssistantOutcome =
  | {
      kind: 'ask'
      source: 'reglas' | 'ia'
      answer: string
      fits: boolean | null
      proposal: AskProposal | null
      notice?: string
      quota?: AIQuotaInfo | null
    }
  | {
      kind: 'replan'
      source: 'reglas' | 'ia'
      outcome: ReplanOutcome | null
      clarification?: string | null
      notice?: string
      quota?: AIQuotaInfo | null
    }
  | { kind: 'blocked'; source: 'reglas'; message: string; quota?: null }
  | { kind: 'none'; source: 'reglas'; message: string; quota?: null }

function replanState(state: RouterState): ReplanState {
  return {
    tasks: state.tasks,
    availability: state.availability,
    profile: state.profile,
    places: state.places,
    transport: state.transport,
    resources: state.resources,
    dayConstraints: state.dayConstraints,
  }
}

const REPLAN_FALLBACK = "No entendí la preferencia; prueba con 'lo de la escuela en la mañana' o 'deja libre el viernes'."
const ASK_FALLBACK = "No entendí la pregunta. Prueba: '¿me cabe el cine el jueves?'"

async function runAssistantDecision(
  text: string,
  decision: Extract<RouteDecision, { kind: 'ask' | 'replan' }>,
  deps: RouterDeps,
): Promise<AssistantOutcome> {
  const now = deps.now ?? new Date()
  const call = deps.call ?? callAI

  if (decision.kind === 'ask') {
    if (decision.local) {
      const local = answerAsk(decision.local, deps.state.tasks, { ...deps.planContext, now })
      return { kind: 'ask', ...local }
    }
    const unavailable = precheck('ask', deps)
    if (unavailable) {
      return { kind: 'ask', source: 'reglas', answer: ASK_FALLBACK, fits: null, proposal: null, notice: unavailable.message_es }
    }
    const { context, agenda } = buildContext(deps.state, now, 'ask', deps.travelLookup)
    const response = await call(
      {
        action: 'ask',
        text,
        context,
        payload: { free_slots: freeSlotsText(text, deps.state.tasks, { ...deps.planContext, now }) },
      },
      { signal: deps.signal },
    )
    const quota = remember('ask', response)
    if (!response.ok) {
      return { kind: 'ask', source: 'reglas', answer: ASK_FALLBACK, fits: null, proposal: null, notice: response.message_es }
    }
    const result = response.result as AskResult
    if (result.off_topic) return { kind: 'blocked', source: 'reglas', message: AI_ERROR_MESSAGES.off_topic }
    let proposal: AskProposal | null = null
    let notice: string | undefined
    if (result.proposal) {
      const day = result.proposal.day
      const time = result.proposal.time ?? '09:00'
      const at = new Date(`${day}T${time.padStart(5, '0')}:00`)
      if (!Number.isNaN(at.getTime())) {
        const candidate: AskProposal = {
          title: result.proposal.title.slice(0, 120),
          scheduledAt: at.toISOString(),
          durationMin: Math.max(5, Math.min(1440, Math.round(result.proposal.duration_min))),
        }
        const placeId = result.proposal.place ? agenda.placeCodes[result.proposal.place] : undefined
        if (placeId) candidate.placeId = placeId
        // La IA nunca decide sola que algo cabe: se revisa con el motor.
        const check = verifyProposal(candidate, deps.state.tasks, deps.planContext)
        if (check.ok) proposal = candidate
        else notice = `Revisé la propuesta y no cabe: ${check.reason.replace(/^Ojo: /, '')}`
      }
    }
    return {
      kind: 'ask',
      source: 'ia',
      answer: result.needs_more_info ? `${result.answer} ${result.needs_more_info}`.trim() : result.answer,
      fits: proposal ? result.fits : result.fits === true ? null : result.fits,
      proposal,
      notice,
      quota,
    }
  }

  // Reorganizar.
  if (decision.local) {
    const outcome = applyReplan(replanState(deps.state), decision.local.rules, now)
    return { kind: 'replan', source: 'reglas', outcome }
  }
  const unavailable = precheck('replan', deps)
  if (unavailable) {
    return { kind: 'replan', source: 'reglas', outcome: null, notice: `${REPLAN_FALLBACK} ${unavailable.message_es}` }
  }
  // Movibles con id corto (m1…): menos tokens y nada de ids internos.
  const movable = deps.state.tasks
    .filter((task) => !task.locked && task.status !== 'completada' && task.scheduledAt && new Date(task.scheduledAt) >= now)
    .slice(0, 60)
  const shortIds = new Map(movable.map((task, index) => [`m${index + 1}`, task.id]))
  const { context, agenda } = buildContext(deps.state, now, 'replan', deps.travelLookup)
  const codeOfPlace = new Map(Object.entries(agenda.placeCodes).map(([code, id]) => [id, code]))
  const lines = movable.map((task, index) =>
    [
      `m${index + 1}`,
      task.title.replace(/[|<>]/g, ' ').slice(0, 40),
      `${task.durationMin}m`,
      task.deadline ? task.deadline.slice(0, 10) : '-',
      task.category,
      (task.placeId && codeOfPlace.get(task.placeId)) || '-',
    ].join('|'),
  )
  const response = await call(
    { action: 'replan', text, context, payload: { movable: lines.join('\n') }, options: { allowEscalation: true } },
    { signal: deps.signal },
  )
  const quota = remember('replan', response)
  if (!response.ok) {
    return { kind: 'replan', source: 'reglas', outcome: null, notice: `${REPLAN_FALLBACK} ${response.message_es}`, quota }
  }
  const result = response.result as ReplanResult
  if (result.off_topic) return { kind: 'blocked', source: 'reglas', message: AI_ERROR_MESSAGES.off_topic }
  if (result.rules.length === 0 && result.moves.length === 0) {
    return { kind: 'replan', source: 'ia', outcome: null, clarification: result.clarification, notice: result.clarification ? undefined : REPLAN_FALLBACK, quota }
  }
  const moves = result.moves
    .map((move) => ({ ...move, id: shortIds.get(move.id) ?? '' }))
    .filter((move) => move.id)
  const outcome = applyReplan(replanState(deps.state), result.rules, now, moves)
  if (result.explanation) outcome.explanation = `${result.explanation.slice(0, 200)} ${outcome.changes.length > 0 ? `Moví ${outcome.changes.length}.` : ''}`.trim()
  return { kind: 'replan', source: 'ia', outcome, clarification: result.clarification, quota }
}

/** Entrada del asistente de la semana: pregunta o reorganización (o captura si no es ninguna). */
export async function runAssistant(text: string, deps: RouterDeps): Promise<AssistantOutcome> {
  const decision = decideRoute(text, { now: deps.now, places: deps.state.places, resources: deps.state.resources })
  if (decision.kind === 'blocked') {
    return {
      kind: 'blocked',
      source: 'reglas',
      message: decision.reason === 'too_long' ? AI_ERROR_MESSAGES.too_long : AI_ERROR_MESSAGES.off_topic,
    }
  }
  if (decision.kind === 'capture') {
    // Puede ser una reorganización que no empieza con un verbo conocido: se intenta como replan.
    if (decision.outcome && !resolvesLocally(decision.outcome)) {
      return runAssistantDecision(text, { kind: 'replan', local: null }, deps)
    }
    return {
      kind: 'none',
      source: 'reglas',
      message: 'Eso parece una tarea nueva: agrégala con el botón de capturar.',
    }
  }
  return runAssistantDecision(text, decision, deps)
}

/** La tarea de una propuesta, lista para el store. */
export function proposalToTask(proposal: AskProposal): Omit<Task, 'id'> {
  return {
    title: proposal.title,
    category: 'personal',
    priority: 'media',
    status: 'programada',
    durationMin: proposal.durationMin,
    scheduledAt: proposal.scheduledAt,
    deadline: null,
    locked: false,
    source: 'texto',
    ...(proposal.placeId ? { placeId: proposal.placeId } : {}),
  }
}

export type { ParsedTask }
