/**
 * Edge Function `horario`: lee la foto o el PDF de un horario de escuela o de trabajo con
 * Claude Haiku 5.5 (visión) y devuelve sus bloques fijos para la bienvenida.
 *
 * - POST { data (base64), media_type } con el JWT de la persona (en la bienvenida, una sesión
 *   anónima temporal). Respuesta: { ok, legible, blocks }.
 * - Cuota 'horario' por plan (3 al día sin cuenta o Gratis). Si la IA falla, se devuelve.
 * - No guarda el archivo ni lo que dice: solo se registran tokens y costo.
 */
import { requireUser } from '../_shared/auth.ts'
import { Anthropic, z, zodOutputFormat } from '../_shared/deps.ts'
import { env } from '../_shared/env.ts'
import { HttpError, MESSAGES, handler, json, readJson } from '../_shared/errors.ts'
import { errorInfo, log } from '../_shared/log.ts'
import { costUsd } from '../_shared/logic/cost.ts'
import {
  HORARIO_MAX_BASE64,
  HORARIO_MEDIA_TYPES,
  HORARIO_SYSTEM,
  type HorarioResult,
  cleanHorario,
} from '../_shared/logic/horario.ts'
import { consumeQuota, recordAiCost, refundQuota } from '../_shared/quota.ts'
import { anthropic, anthropicConfigured } from '../_shared/anthropic.ts'

const MODEL = 'claude-haiku-5-5'

const Body = z.object({
  data: z.string().min(16).max(HORARIO_MAX_BASE64),
  media_type: z.enum(HORARIO_MEDIA_TYPES),
})

// Sin campos opcionales ni nulos: el límite de la API es de 16 uniones por esquema.
const Output = z.object({
  legible: z.boolean(),
  blocks: z.array(
    z.object({
      label: z.string(),
      days: z.array(z.number().int()),
      start: z.string(),
      end: z.string(),
    }),
  ),
})

const format = zodOutputFormat(Output)

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
    const auth = await requireUser(req)
    const parsed = Body.safeParse(await readJson(req, HORARIO_MAX_BASE64 + 1024))
    if (!parsed.success) throw new HttpError(400, 'bad_request', 'Sube una foto (JPG o PNG) o un PDF de tu horario.')
    if (!anthropicConfigured()) throw new HttpError(503, 'not_configured', 'Leer horarios todavía no está disponible.')

    const quota = await consumeQuota(auth.id, 'horario', { req })
    if (!quota.ok) {
      throw new HttpError(429, 'quota_exceeded', 'Por hoy ya leí varios horarios. Ajústalo a mano o inténtalo mañana.', {
        resets_at: quota.resets_at ?? null,
        retry_after_s: quota.retry_after_s ?? null,
      })
    }

    const { data, media_type: mediaType } = parsed.data
    const file =
      mediaType === 'application/pdf'
        ? ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } } as const)
        : ({ type: 'image', source: { type: 'base64', media_type: mediaType, data } } as const)

    const started = Date.now()
    try {
      const response = await anthropic(25_000).messages.parse({
        model: MODEL,
        max_tokens: 3000,
        // Igual que en `ai`: sin thinking, Haiku responde completo y gasta menos.
        thinking: { type: 'disabled' },
        system: [{ type: 'text', text: HORARIO_SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: [file, { type: 'text', text: 'Lee este horario y devuelve sus bloques.' }] }],
        // deno-lint-ignore no-explicit-any
        output_config: { format: format as any, effort: 'low' },
      })
      const usage = response.usage as unknown as Record<string, number>
      const cost = costUsd(MODEL, usage)
      await recordAiCost(auth.id, cost)
      log('info', 'horario', { ms: Date.now() - started, input: usage.input_tokens, output: usage.output_tokens, cost_usd: cost })

      if (response.stop_reason === 'refusal' || !response.parsed_output) {
        await refundQuota(auth.id, 'horario')
        return json(req, 200, { ok: true, legible: false, blocks: [] })
      }
      const result = cleanHorario(response.parsed_output as HorarioResult)
      if (!result.legible) await refundQuota(auth.id, 'horario')
      return json(req, 200, { ok: true, ...result })
    } catch (error) {
      await refundQuota(auth.id, 'horario')
      log('warn', 'horario_failed', { ms: Date.now() - started, ...errorInfo(error), status: error instanceof Anthropic.APIError ? error.status : null })
      throw new HttpError(502, 'ai_unavailable', 'No pude leer el horario ahora. Ajústalo a mano o inténtalo en un momento.')
    }
  }),
)
