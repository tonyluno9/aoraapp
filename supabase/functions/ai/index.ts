/**
 * Edge Function `ai` (docs/04 §4). Orden exacto de §4.2:
 *   1. JWT y plan            2. bloqueo (403)          3. tamaño de texto y contexto (413)
 *   4. prefiltro de tema (422 + strike + cuenta en 'frase')
 *   5. límite por minuto, cuota y topes de costo (429)
 *   6. caché (si hay, se devuelve la unidad)           7. Haiku (8 s)
 *   8. stop_reason: refusal → 502; max_tokens → un reintento × 1.5
 *   9. validación de rangos (un reintento con los errores)
 *  10. escalamiento a Sonnet solo si hace falta y hay cuota
 *  11. off_topic del modelo → 422 + strike            12. ai_usage, caché y respuesta
 *  13. falla del proveedor → se devuelve la unidad y 503
 * Sin ANTHROPIC_API_KEY responde 503 ai_unavailable sin consumir cuota (docs/04 §12).
 */
import { requireUser } from '../_shared/auth.ts'
import { type ModelCall, ModelError, anthropicConfigured, callCost, callStructured, defaultModel, escalationModel, logUsage } from '../_shared/anthropic.ts'
import type { AIAction, AIFailure, AIModel, AIQuotaInfo, AIRequest, AISuccess } from '../_shared/contracts.ts'
import { AI_MAX_TEXT_CHARS } from '../_shared/contracts.ts'
import { z } from '../_shared/deps.ts'
import { HttpError, MESSAGES, fail, handler, json, readJson } from '../_shared/errors.ts'
import { log } from '../_shared/log.ts'
import { localDate, todayFromAgenda, trimAgenda } from '../_shared/logic/agenda.ts'
import { ACTION_BUDGETS, AI_MAX_BODY_BYTES, SONNET_TIMEOUT_MS, estimateTokens } from '../_shared/logic/budgets.ts'
import { aiCacheKey } from '../_shared/logic/cacheKey.ts'
import { addUsage, maxCallCost } from '../_shared/logic/cost.ts'
import { sha256Hex } from '../_shared/logic/crypto.ts'
import { prefilter } from '../_shared/logic/offTopic.ts'
import { type QuotaDecision, bucketFor, quotaFailure } from '../_shared/logic/quota.ts'
import { normalizeText } from '../_shared/logic/text.ts'
import { buildUserContent } from '../_shared/logic/userContent.ts'
import { checkResult, isOffTopic, isUseful, wantsEscalation } from '../_shared/logic/validate.ts'
import { SYSTEM_PROMPTS } from '../_shared/prompts/index.ts'
import { activeBlock, consumeQuota, recordAiCost, refundQuota, registerStrike } from '../_shared/quota.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'

const ACTIONS = ['interpret', 'estimate', 'analyze_day', 'replan', 'ask', 'profile_update', 'aura'] as const

const RequestSchema = z.object({
  action: z.enum(ACTIONS),
  text: z.string().max(4000).optional(),
  context: z.object({
    agenda: z.string().max(20_000),
    now: z.string().max(40),
    tz: z.string().max(64),
    locale: z.literal('es-MX'),
  }),
  parser: z
    .object({
      confidence: z.number(),
      reasons: z.array(z.string().max(40)).max(20),
      summary: z.array(z.string().max(300)).max(12).optional(),
    })
    .optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  options: z.object({ allowEscalation: z.boolean().optional(), wantSteps: z.boolean().optional() }).optional(),
})

const TEXT_REQUIRED: AIAction[] = ['interpret', 'replan', 'ask', 'profile_update', 'aura']
const OFF_TOPIC_MESSAGE = 'Solo puedo ayudarte con tu agenda: tareas, horarios, traslados y tu semana.'
const UNAVAILABLE_MESSAGE = 'No pude pensarlo con IA; revisa lo que entendí.'

function failure(req: Request, status: number, body: AIFailure): Response {
  return fail(req, status, body.error, body.message_es, {
    ...(body.retry_after_s !== undefined ? { retry_after_s: body.retry_after_s } : {}),
    ...(body.resets_at !== undefined ? { resets_at: body.resets_at } : {}),
  })
}

/** Hoy en la zona de la persona; si el reloj del cliente está muy desfasado, manda el servidor. */
function todayFor(context: AIRequest['context']): string {
  const claimed = new Date(context.now)
  const now = new Date()
  const at = Number.isNaN(claimed.getTime()) || Math.abs(claimed.getTime() - now.getTime()) > 36 * 3_600_000 ? now : claimed
  let tz = 'America/Mexico_City'
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: context.tz })
    tz = context.tz
  } catch {
    // zona inválida: se usa la de México
  }
  return todayFromAgenda(context.agenda) ?? localDate(at, tz)
}

function placeNamesFromAgenda(agenda: string): string[] {
  const line = /^LUGARES (.+)$/m.exec(agenda)?.[1] ?? ''
  return line
    .split(/\s+(?=\w+=)/)
    .flatMap((entry) => {
      const match = /^\w+=([^(]+)(?:\(([^)]+)\))?/.exec(entry.trim())
      return match ? [match[1].trim(), match[2]?.trim() ?? ''] : []
    })
    .filter((name) => name.length >= 3)
}

function quotaInfo(decision: QuotaDecision, bucket: string, refunded = false): AIQuotaInfo {
  const remaining = typeof decision.remaining === 'number' ? decision.remaining + (refunded ? 1 : 0) : 0
  return { bucket: decision.bucket ?? bucket, remaining, resets_at: decision.resets_at ?? '' }
}

interface Attempt {
  call: ModelCall
  result: unknown | null
  errors: string[]
}

/**
 * Llama a un modelo con los reintentos de §4.2: max_tokens → uno con × 1.5; validación → uno con
 * los errores en el mensaje. Devuelve el último intento y el uso sumado.
 */
async function runModel(params: {
  action: AIAction
  model: AIModel
  baseContent: Parameters<typeof buildUserContent>[1]
  validation: Parameters<typeof checkResult>[2]
  timeoutMs: number
}): Promise<{ attempt: Attempt; usage: ModelCall['usage']; latencyMs: number; refusal: boolean; maxTokensTwice: boolean }> {
  const budget = ACTION_BUDGETS[params.action]
  let maxTokens = budget.maxTokens
  let usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  let latencyMs = 0
  let validationErrors: string[] | undefined
  let maxTokensRetried = false
  let validationRetried = false

  for (let round = 0; round < 3; round++) {
    const call = await callStructured({
      action: params.action,
      model: params.model,
      system: SYSTEM_PROMPTS[params.action],
      userContent: buildUserContent(params.action, { ...params.baseContent, validationErrors }),
      maxTokens,
      timeoutMs: params.timeoutMs,
    })
    usage = addUsage(usage, call.usage)
    latencyMs += call.latencyMs

    if (call.stopReason === 'refusal') {
      return { attempt: { call, result: null, errors: [] }, usage, latencyMs, refusal: true, maxTokensTwice: false }
    }
    if (call.stopReason === 'max_tokens') {
      if (maxTokensRetried) {
        return { attempt: { call, result: null, errors: ['max_tokens'] }, usage, latencyMs, refusal: false, maxTokensTwice: true }
      }
      maxTokensRetried = true
      maxTokens = Math.ceil(budget.maxTokens * 1.5)
      continue
    }
    if (call.parsed === null) {
      // El esquema no validó: cuenta como error de validación.
      if (validationRetried) return { attempt: { call, result: null, errors: ['schema'] }, usage, latencyMs, refusal: false, maxTokensTwice: false }
      validationRetried = true
      validationErrors = ['La respuesta no cumplió el esquema JSON.']
      continue
    }
    const checked = checkResult(params.action, call.parsed, params.validation)
    if (checked.errors.length === 0 || isOffTopic(call.parsed)) {
      return { attempt: { call, result: checked.value, errors: [] }, usage, latencyMs, refusal: false, maxTokensTwice: false }
    }
    if (validationRetried) {
      return { attempt: { call, result: checked.value, errors: checked.errors }, usage, latencyMs, refusal: false, maxTokensTwice: false }
    }
    validationRetried = true
    validationErrors = checked.errors
  }
  throw new ModelError('invalid', 'sin resultado')
}

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)

    // 1. JWT y plan.
    const auth = await requireUser(req)

    // 2. Bloqueo temporal.
    const block = await activeBlock(auth.id)
    if (block) {
      await logUsage({ userId: auth.id, action: 'blocked', model: null, status: 'blocked' })
      return failure(req, 403, {
        ok: false,
        error: 'blocked',
        message_es:
          block.reason === 'revision'
            ? 'La IA está en pausa en tu cuenta mientras la revisamos. El resto de la app funciona normal.'
            : 'La IA está en pausa unos minutos. El resto de la app funciona normal.',
        retry_after_s: Math.max(1, Math.ceil((new Date(block.until).getTime() - Date.now()) / 1000)),
        resets_at: block.until,
      })
    }

    // Sin llave: la app sigue con el intérprete, sin consumir cuota.
    if (!anthropicConfigured()) {
      return failure(req, 503, { ok: false, error: 'ai_unavailable', message_es: UNAVAILABLE_MESSAGE })
    }

    const parsedBody = RequestSchema.safeParse(await readJson(req, AI_MAX_BODY_BYTES))
    if (!parsedBody.success) return failure(req, 400, { ok: false, error: 'bad_request', message_es: MESSAGES.bad_request })
    const body = parsedBody.data as AIRequest
    const action = body.action
    const budget = ACTION_BUDGETS[action]
    const payload = body.payload ?? {}
    // La app manda { clarification, answer } cuando la persona contesta una pregunta de la IA.
    const answeringClarification =
      payload.answering_clarification === true || (typeof payload.answer === 'string' && payload.answer.length > 0)

    // 3. Texto (≤ 600 tras NFC y espacios) y contexto (se recorta al máximo de la acción).
    const rawText =
      action === 'estimate' ? String(typeof payload.title === 'string' ? payload.title : body.text ?? '') : body.text ?? ''
    const text = normalizeText(rawText)
    if (TEXT_REQUIRED.includes(action) && text.length === 0) {
      return failure(req, 400, { ok: false, error: 'bad_request', message_es: MESSAGES.bad_request })
    }
    if (Array.from(text).length > AI_MAX_TEXT_CHARS) {
      return failure(req, 413, { ok: false, error: 'too_long', message_es: 'Es mucho texto de una vez. Dímelo en partes.' })
    }
    const usesAgenda = action !== 'estimate' && action !== 'profile_update'
    const agenda = usesAgenda ? trimAgenda(body.context.agenda, budget.maxContextChars) : ''
    const today = todayFor(body.context)
    const baseContent = {
      agenda,
      text,
      parser: body.parser,
      payload: action === 'estimate' ? { ...payload, title: text, want_steps: body.options?.wantSteps === true } : payload,
      today: `${today}`,
    }
    if (estimateTokens(buildUserContent(action, baseContent)) > budget.maxInputTokens) {
      return failure(req, 413, { ok: false, error: 'too_long', message_es: 'Tu agenda de esta semana es muy larga para analizarla de una vez.' })
    }

    // 4. Prefiltro de tema: cuenta en 'frase' y suma strike.
    if (text.length > 0) {
      const pre = prefilter(text, {
        pendingClarification: answeringClarification,
        placeNames: placeNamesFromAgenda(body.context.agenda),
      })
      if (!pre.ok && pre.code === 'off_topic') {
        // A Aura se le habla de todo: lo que no le toca lo contesta la app sin castigar a nadie.
        if (action === 'aura') {
          return failure(req, 422, { ok: false, error: 'off_topic', message_es: OFF_TOPIC_MESSAGE })
        }
        await consumeQuota(auth.id, 'frase', { req })
        const blockedUntil = await registerStrike(auth.id, `prefiltro_${pre.kind}`)
        await logUsage({ userId: auth.id, action, model: null, status: 'off_topic', parserConfidence: body.parser?.confidence })
        return failure(req, 422, {
          ok: false,
          error: 'off_topic',
          message_es: OFF_TOPIC_MESSAGE,
          ...(blockedUntil ? { resets_at: blockedUntil } : {}),
        })
      }
    }

    // 5. Límite por minuto, cuota de la bolsa y topes de costo.
    const model = defaultModel()
    const bucket = bucketFor(action)
    const decision = await consumeQuota(auth.id, action, { estimatedCost: maxCallCost(action, model), req })
    if (!decision.ok) {
      const quotaError = quotaFailure(decision)
      await logUsage({
        userId: auth.id,
        action,
        model: null,
        status: quotaError.error === 'rate_limited' ? 'rate_limited' : quotaError.error === 'cost_cap' ? 'cost_cap' : 'quota',
      })
      return failure(req, 429, {
        ok: false,
        error: quotaError.error,
        message_es: quotaError.message_es,
        ...(typeof decision.retry_after_s === 'number' ? { retry_after_s: decision.retry_after_s } : {}),
        ...(decision.resets_at ? { resets_at: decision.resets_at } : {}),
      })
    }

    // 6. Caché: no castiga (se devuelve la unidad).
    const payloadDigest =
      action === 'analyze_day' || action === 'replan' || action === 'ask' || action === 'aura'
        ? await sha256Hex(JSON.stringify([payload.numbers ?? null, payload.movable ?? null, payload.free_slots ?? null, payload.state ?? null, payload.memory ?? null, payload.history ?? null, payload.summary ?? null, payload.to_summarize ?? null]))
        : undefined
    const baseKey = await aiCacheKey({
      action,
      model,
      text,
      agenda,
      title: text,
      category: typeof payload.category === 'string' ? payload.category : undefined,
      payloadDigest,
    })
    const cacheKey = budget.globalCache ? baseKey : await sha256Hex(`${auth.id}|${baseKey}`)
    const admin = supabaseAdmin()
    const cacheQuery = admin.from('ai_cache').select('response, model, hits').eq('key', cacheKey).gt('expires_at', new Date().toISOString())
    const { data: cached } = await (budget.globalCache ? cacheQuery.is('user_id', null) : cacheQuery.eq('user_id', auth.id)).maybeSingle()
    if (cached?.response) {
      await refundQuota(auth.id, action)
      await admin.from('ai_cache').update({ hits: ((cached.hits as number) ?? 0) + 1 }).eq('key', cacheKey)
      await logUsage({ userId: auth.id, action, model: cached.model as string, status: 'cache', parserConfidence: body.parser?.confidence })
      const success: AISuccess = {
        ok: true,
        action,
        model: cached.model as AIModel,
        cached: true,
        escalated: Boolean((cached.response as { escalated?: boolean }).escalated),
        result: (cached.response as { result: unknown }).result,
        usage: { input_tokens: 0, output_tokens: 0, cost_usd: 0 },
        quota: quotaInfo(decision, bucket, true),
      }
      return json(req, 200, success)
    }

    const validation = {
      today,
      numbersText: typeof payload.numbers === 'string' ? payload.numbers : JSON.stringify(payload.numbers ?? ''),
      movableIds: Array.isArray(payload.movable)
        ? (payload.movable as unknown[]).map((line) => String(line).split('|')[0]).filter(Boolean)
        : undefined,
    }

    // 7–9. Haiku con sus reintentos.
    let haiku: Awaited<ReturnType<typeof runModel>>
    try {
      haiku = await runModel({ action, model, baseContent, validation, timeoutMs: budget.timeoutMs })
    } catch (error) {
      // 13. Falla del proveedor.
      await refundQuota(auth.id, action)
      await logUsage({ userId: auth.id, action, model, status: error instanceof ModelError && error.kind === 'invalid' ? 'invalid' : 'error' })
      log('warn', 'ai_provider_error', { action, status: error instanceof ModelError ? error.status : null })
      return failure(req, 503, { ok: false, error: 'ai_unavailable', message_es: UNAVAILABLE_MESSAGE })
    }
    let finalCall = haiku.attempt.call
    let finalResult = haiku.attempt.result
    let finalErrors = haiku.attempt.errors
    const haikuCost = callCost({ model: finalCall.model, usage: haiku.usage })
    await recordAiCost(auth.id, haikuCost)
    await logUsage({
      userId: auth.id,
      action,
      model: finalCall.model,
      status: haiku.refusal ? 'refusal' : finalResult === null || finalErrors.length > 0 ? 'invalid' : isOffTopic(finalResult) ? 'off_topic' : 'ok',
      usage: haiku.usage,
      costUsd: haikuCost,
      latencyMs: haiku.latencyMs,
      parserConfidence: body.parser?.confidence,
    })
    let totalUsage = haiku.usage
    let totalCost = haikuCost
    let escalated = false

    // 8. Haiku no tiene respaldo del servidor: un rechazo cae al intérprete.
    if (haiku.refusal) {
      await refundQuota(auth.id, action)
      return failure(req, 502, { ok: false, error: 'refusal', message_es: UNAVAILABLE_MESSAGE })
    }

    // 10. Escalamiento: pidió escalar, o la salida falló la validación dos veces.
    const failedTwice = finalResult === null || finalErrors.length > 0
    const actionAllows =
      budget.escalation === 'yes' ||
      (budget.escalation === 'steps_over_8h' &&
        body.options?.wantSteps === true &&
        typeof (finalResult as { duration_min?: number } | null)?.duration_min === 'number' &&
        ((finalResult as { duration_min: number }).duration_min > 480))
    const wants = (finalResult !== null && wantsEscalation(finalResult)) || failedTwice
    if (actionAllows && wants && body.options?.allowEscalation !== false && !isOffTopic(finalResult)) {
      const sonnetModel = escalationModel()
      const escalationDecision = await consumeQuota(auth.id, 'escalation', { estimatedCost: maxCallCost(action, sonnetModel), req })
      if (escalationDecision.ok) {
        try {
          const sonnet = await runModel({ action, model: sonnetModel, baseContent, validation, timeoutMs: SONNET_TIMEOUT_MS })
          const sonnetCost = callCost({ model: sonnet.attempt.call.model, usage: sonnet.usage })
          await recordAiCost(auth.id, sonnetCost)
          await logUsage({
            userId: auth.id,
            action,
            model: sonnet.attempt.call.model,
            status: sonnet.refusal ? 'refusal' : sonnet.attempt.result === null || sonnet.attempt.errors.length > 0 ? 'invalid' : 'ok',
            usage: sonnet.usage,
            costUsd: sonnetCost,
            latencyMs: sonnet.latencyMs,
            escalated: true,
            parserConfidence: body.parser?.confidence,
          })
          totalUsage = addUsage(totalUsage, sonnet.usage)
          totalCost += sonnetCost
          if (!sonnet.refusal && sonnet.attempt.result !== null && sonnet.attempt.errors.length === 0) {
            finalCall = sonnet.attempt.call
            finalResult = sonnet.attempt.result
            finalErrors = []
            escalated = true
          } else {
            await refundQuota(auth.id, 'escalation')
          }
        } catch {
          await refundQuota(auth.id, 'escalation')
          await logUsage({ userId: auth.id, action, model: sonnetModel, status: 'error', escalated: true })
        }
      }
    }

    // Sin salida válida (ni de Haiku ni de Sonnet): se devuelve la unidad.
    if (finalResult === null || (finalErrors.length > 0 && !isUseful(action, finalResult))) {
      await refundQuota(auth.id, action)
      return failure(req, 502, { ok: false, error: 'invalid_output', message_es: UNAVAILABLE_MESSAGE })
    }

    // 11. El modelo dijo que es ajeno: sin tareas, strike y 422 (la frase sí cuenta).
    if (isOffTopic(finalResult)) {
      const blockedUntil = await registerStrike(auth.id, 'modelo_off_topic')
      return failure(req, 422, { ok: false, error: 'off_topic', message_es: OFF_TOPIC_MESSAGE, ...(blockedUntil ? { resets_at: blockedUntil } : {}) })
    }

    // Si la persona ya contestó una pregunta, no se vuelve a preguntar: cada pregunta gasta cuota.
    if (action === 'interpret' && answeringClarification && finalResult && typeof finalResult === 'object') {
      finalResult = { ...(finalResult as Record<string, unknown>), clarification: null, clarification_options: [] }
    }

    // Una frase solo cuenta si la IA sacó algo útil.
    const useful = isUseful(action, finalResult)
    if (!useful) await refundQuota(auth.id, action)

    // 12. Caché y respuesta.
    if (useful && budget.cacheTtlSeconds > 0) {
      await admin.from('ai_cache').upsert({
        key: cacheKey,
        user_id: budget.globalCache ? null : auth.id,
        action,
        model: finalCall.model,
        response: { result: finalResult, escalated },
        hits: 0,
        expires_at: new Date(Date.now() + budget.cacheTtlSeconds * 1000).toISOString(),
      })
    }

    const success: AISuccess = {
      ok: true,
      action,
      model: (finalCall.model === 'claude-sonnet-5-5' ? 'claude-sonnet-5-5' : escalated ? escalationModel() : model) as AIModel,
      cached: false,
      escalated,
      result: finalResult,
      usage: {
        input_tokens: totalUsage.input_tokens + totalUsage.cache_read_input_tokens + totalUsage.cache_creation_input_tokens,
        output_tokens: totalUsage.output_tokens,
        cost_usd: Math.round(totalCost * 1e8) / 1e8,
      },
      quota: quotaInfo(decision, bucket, !useful),
    }
    return json(req, 200, success)
  }),
)
