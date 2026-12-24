/**
 * Edge Function `chat` (docs/20): un paso de la plática con Aura. Haiku recibe la agenda y las
 * herramientas; la app las ejecuta en el dispositivo y vuelve a llamar con los resultados hasta
 * que contesta. Orden:
 *   1. JWT y bloqueo        2. forma y tamaño        3. prefiltro de tema (primer paso)
 *   4. cuota: el primer paso gasta una de 'aura'; los demás traen un permiso firmado (no gastan
 *      otra, pero sí cuentan para el límite por minuto y los topes de costo)
 *   5. Haiku                6. costo, registro y respuesta
 */
import { ModelError, anthropic, anthropicConfigured, callCost, logUsage } from '../_shared/anthropic.ts'
import { requireUser } from '../_shared/auth.ts'
import { AI_MAX_TEXT_CHARS, AI_MODELS } from '../_shared/contracts.ts'
import { Anthropic, z } from '../_shared/deps.ts'
import { env } from '../_shared/env.ts'
import { HttpError, MESSAGES, fail, handler, json, readJson } from '../_shared/errors.ts'
import { log } from '../_shared/log.ts'
import {
  CHAT_MAX_BODY_BYTES, CHAT_MAX_STEPS, CHAT_MAX_TOKENS, CHAT_TIMEOUT_MS,
  type ChatBlock, type ChatRequest, type ChatSuccess,
  buildMessages, exchangesAreValid, signStep, verifyStep,
} from '../_shared/logic/chat.ts'
import { costUsd } from '../_shared/logic/cost.ts'
import { prefilter } from '../_shared/logic/offTopic.ts'
import { quotaFailure } from '../_shared/logic/quota.ts'
import { normalizeText } from '../_shared/logic/text.ts'
import { CHAT_SYSTEM, CHAT_TOOLS, CHAT_TOOL_NAMES } from '../_shared/prompts/chat.ts'
import { activeBlock, consumeQuota, recordAiCost, refundQuota } from '../_shared/quota.ts'

const Block = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().min(1).max(4000) }),
  z.object({ type: z.literal('tool_use'), id: z.string().min(1).max(80), name: z.string().max(40), input: z.record(z.string(), z.unknown()) }),
])

const Body = z.object({
  text: z.string().min(1).max(4000),
  context: z.object({
    agenda: z.string().max(16_000),
    memoria: z.string().max(6000).optional(),
    resumen: z.string().max(1200).optional(),
    platica: z.string().max(7000).optional(),
  }),
  exchanges: z
    .array(
      z.object({
        assistant: z.array(Block).min(1).max(20),
        results: z.array(z.object({ id: z.string().max(80), content: z.string().max(12_000), is_error: z.boolean().optional() })).min(1).max(20),
      }),
    )
    .max(CHAT_MAX_STEPS - 1),
  token: z.string().max(200).optional(),
})

const UNAVAILABLE = 'No pude pensarlo con IA; inténtalo otra vez en un momento.'

/** La firma de los pasos usa un secreto que ya existe; el prefijo `chat|` la separa de lo demás. */
function stepSecret(): string {
  return env('OAUTH_STATE_SECRET') || env('CRON_SECRET') || ''
}

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
    const auth = await requireUser(req)
    const block = await activeBlock(auth.id)
    if (block) {
      return fail(req, 403, 'blocked', 'La IA está en pausa unos minutos. El resto de la app funciona normal.', {
        retry_after_s: Math.max(1, Math.ceil((new Date(block.until).getTime() - Date.now()) / 1000)),
        resets_at: block.until,
      })
    }
    const secret = stepSecret()
    if (!anthropicConfigured() || !secret) return fail(req, 503, 'ai_unavailable', UNAVAILABLE)

    const parsed = Body.safeParse(await readJson(req, CHAT_MAX_BODY_BYTES))
    if (!parsed.success) return fail(req, 400, 'bad_request', MESSAGES.bad_request)
    const body = parsed.data as ChatRequest
    const text = normalizeText(body.text)
    if (!text) return fail(req, 400, 'bad_request', MESSAGES.bad_request)
    if (Array.from(text).length > AI_MAX_TEXT_CHARS) {
      return fail(req, 413, 'too_long', 'Es mucho texto de una vez. Dímelo en partes.')
    }
    if (!exchangesAreValid(body.exchanges, CHAT_TOOL_NAMES)) return fail(req, 400, 'bad_request', MESSAGES.bad_request)

    // El permiso dice qué paso toca; tiene que coincidir con lo que ya se hizo en este turno.
    let step = 0
    if (body.exchanges.length > 0) {
      const allowed = body.token ? await verifyStep(secret, auth.id, body.token, Date.now()) : null
      if (allowed === null || allowed !== body.exchanges.length) return fail(req, 400, 'bad_request', MESSAGES.bad_request)
      step = allowed
    }

    if (step === 0) {
      // Con plática reciente, un "sí" o "el jueves" contesta algo: no es ajeno al tema.
      const pre = prefilter(text, { pendingClarification: Boolean(body.context.platica) })
      if (!pre.ok && pre.code === 'off_topic') {
        return fail(req, 422, 'off_topic', 'Eso no me toca: te ayudo a organizar tu día, tus tareas y tus metas.')
      }
    }

    const model = AI_MODELS.default
    const estimatedCost = costUsd(model, { input_tokens: 9000, output_tokens: CHAT_MAX_TOKENS })
    const decision = await consumeQuota(auth.id, 'aura', { estimatedCost, req })
    if (!decision.ok) {
      const failure = quotaFailure(decision)
      // A media plática, que se haya acabado la bolsa del día no corta lo que ya pagó.
      if (step === 0 || failure.error !== 'quota_exceeded') {
        await logUsage({
          userId: auth.id, action: 'chat', model: null,
          status: failure.error === 'rate_limited' ? 'rate_limited' : failure.error === 'cost_cap' ? 'cost_cap' : 'quota',
        })
        return fail(req, 429, failure.error, failure.message_es, {
          ...(typeof decision.retry_after_s === 'number' ? { retry_after_s: decision.retry_after_s } : {}),
          ...(decision.resets_at ? { resets_at: decision.resets_at } : {}),
        })
      }
    } else if (step > 0) {
      await refundQuota(auth.id, 'aura')
    }

    const started = Date.now()
    // deno-lint-ignore no-explicit-any
    let response: any
    try {
      response = await anthropic(CHAT_TIMEOUT_MS).messages.create({
        model,
        max_tokens: CHAT_MAX_TOKENS,
        // Sin pensar en voz baja: con ello Haiku se acababa max_tokens (ver _shared/anthropic.ts).
        thinking: { type: 'disabled' },
        system: [{ type: 'text', text: CHAT_SYSTEM, cache_control: { type: 'ephemeral' } }],
        // deno-lint-ignore no-explicit-any
        tools: CHAT_TOOLS as any,
        // En el último paso ya no puede pedir más: tiene que contestar.
        ...(step === CHAT_MAX_STEPS - 1 ? { tool_choice: { type: 'none' as const } } : {}),
        // deno-lint-ignore no-explicit-any
        messages: buildMessages({ ...body, text }) as any,
        output_config: { effort: 'medium' },
      })
    } catch (error) {
      if (step === 0) await refundQuota(auth.id, 'aura')
      const status = error instanceof Anthropic.APIError && typeof error.status === 'number' ? error.status : null
      log('warn', 'chat_provider_error', { status, step, name: error instanceof ModelError ? error.kind : 'api' })
      await logUsage({ userId: auth.id, action: 'chat', model, status: 'error', latencyMs: Date.now() - started })
      return fail(req, 503, 'ai_unavailable', UNAVAILABLE)
    }

    const raw = (response.usage ?? {}) as Record<string, unknown>
    const n = (key: string) => (typeof raw[key] === 'number' ? (raw[key] as number) : 0)
    const usage = {
      input_tokens: n('input_tokens'),
      output_tokens: n('output_tokens'),
      cache_read_input_tokens: n('cache_read_input_tokens'),
      cache_creation_input_tokens: n('cache_creation_input_tokens'),
    }
    const cost = callCost({ model: typeof response.model === 'string' ? response.model : model, usage })
    await recordAiCost(auth.id, cost)
    const refused = response.stop_reason === 'refusal'
    await logUsage({
      userId: auth.id, action: 'chat', model, status: refused ? 'refusal' : 'ok', usage, costUsd: cost, latencyMs: Date.now() - started,
    })
    if (refused) {
      if (step === 0) await refundQuota(auth.id, 'aura')
      return fail(req, 502, 'refusal', UNAVAILABLE)
    }

    const content: ChatBlock[] = []
    for (const item of (response.content ?? []) as Array<Record<string, unknown>>) {
      if (item.type === 'text' && typeof item.text === 'string' && item.text.trim()) content.push({ type: 'text', text: item.text })
      if (item.type === 'tool_use') {
        content.push({ type: 'tool_use', id: String(item.id), name: String(item.name), input: (item.input ?? {}) as Record<string, unknown> })
      }
    }
    const stop: ChatSuccess['stop'] = response.stop_reason === 'tool_use' ? 'tool_use' : response.stop_reason === 'max_tokens' ? 'max_tokens' : 'end_turn'
    const next = step + 1
    const success: ChatSuccess = {
      ok: true,
      content,
      stop,
      token: stop === 'tool_use' && next < CHAT_MAX_STEPS ? await signStep(secret, auth.id, next, Date.now()) : null,
      ...(step === 0 && typeof decision.remaining === 'number'
        ? { quota: { bucket: 'aura', remaining: decision.remaining, resets_at: decision.resets_at ?? '' } }
        : {}),
    }
    return json(req, 200, success)
  }),
)
