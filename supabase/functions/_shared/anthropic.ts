/**
 * Cliente de Claude (docs/04 §4.3) con el SDK oficial:
 *  - Haiku 5.5 (por defecto): client.messages.parse + zodOutputFormat, effort 'low', sin thinking
 *    explícito (adaptativo), sin temperature/top_p/top_k, sin prefill, sin tools.
 *  - Sonnet 5.5 (solo escalamiento): client.beta.messages.parse con el respaldo del servidor
 *    ante rechazos (betas: server-side-fallback-2026-07-01, fallbacks: 'default').
 * El system prompt va primero, congelado y con cache_control.
 */
import type { AIAction, AIModel } from './contracts.ts'
import { AI_MODELS } from './contracts.ts'
import { Anthropic, betaZodOutputFormat, zodOutputFormat } from './deps.ts'
import { env } from './env.ts'
import { log } from './log.ts'
import { type UsageLike, costUsd } from './logic/cost.ts'
import { OUTPUT_SCHEMAS, normalizeOutput } from './schemas/index.ts'
import { supabaseAdmin } from './supabaseAdmin.ts'

export const SONNET_BETAS = ['server-side-fallback-2026-07-01']

export function anthropicConfigured(): boolean {
  return Boolean(env('ANTHROPIC_API_KEY'))
}

export function defaultModel(): AIModel {
  const value = env('AI_MODEL_DEFAULT')
  return value === 'claude-sonnet-5-5' || value === 'claude-haiku-5-5' ? value : AI_MODELS.default
}

export function escalationModel(): AIModel {
  const value = env('AI_MODEL_ESCALATION')
  return value === 'claude-sonnet-5-5' || value === 'claude-haiku-5-5' ? value : AI_MODELS.escalation
}

const clients = new Map<number, InstanceType<typeof Anthropic>>()

export function anthropic(timeoutMs = 8_000): InstanceType<typeof Anthropic> {
  let client = clients.get(timeoutMs)
  if (!client) {
    client = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY'), timeout: timeoutMs, maxRetries: 1 })
    clients.set(timeoutMs, client)
  }
  return client
}

// Formatos de salida compilados una sola vez por proceso (no por petición).
const formats = new Map<string, unknown>()
function outputFormat(action: AIAction, beta: boolean) {
  const key = `${beta ? 'b' : 'm'}:${action}`
  let format = formats.get(key)
  if (!format) {
    const schema = OUTPUT_SCHEMAS[action]
    format = beta ? betaZodOutputFormat(schema) : zodOutputFormat(schema)
    formats.set(key, format)
  }
  return format
}

export interface ModelCall {
  /** Salida ya validada por el esquema, o null si no validó. */
  parsed: unknown | null
  stopReason: string | null
  /** Modelo que atendió (con fallback puede ser otro). */
  model: string
  usage: Required<{ [K in keyof UsageLike]: number }>
  latencyMs: number
  refusalCategory: string | null
}

export type ModelErrorKind = 'unavailable' | 'invalid'

/** Error del proveedor (5xx, tiempo, red, 429 del proveedor) o de formato. */
export class ModelError extends Error {
  constructor(readonly kind: ModelErrorKind, message: string, readonly status: number | null = null) {
    super(message)
    this.name = 'ModelError'
  }
}

function readUsage(usage: Record<string, unknown> | undefined): ModelCall['usage'] {
  const n = (key: string) => (typeof usage?.[key] === 'number' ? (usage[key] as number) : 0)
  return {
    input_tokens: n('input_tokens'),
    output_tokens: n('output_tokens'),
    cache_read_input_tokens: n('cache_read_input_tokens'),
    cache_creation_input_tokens: n('cache_creation_input_tokens'),
  }
}

/**
 * Una llamada con salida estructurada. No reintenta por formato (eso lo decide la función ai);
 * el SDK reintenta 1 vez errores de red/5xx (maxRetries: 1).
 */
export async function callStructured(params: {
  action: AIAction
  model: AIModel
  system: string
  userContent: string
  maxTokens: number
  timeoutMs: number
}): Promise<ModelCall> {
  const started = Date.now()
  const client = anthropic(params.timeoutMs)
  const system = [{ type: 'text' as const, text: params.system, cache_control: { type: 'ephemeral' as const } }]
  const messages = [{ role: 'user' as const, content: params.userContent }]
  const isSonnet = params.model === 'claude-sonnet-5-5'
  try {
    // deno-lint-ignore no-explicit-any
    let response: any
    if (isSonnet) {
      response = await client.beta.messages.parse({
        model: params.model,
        max_tokens: params.maxTokens,
        system,
        messages,
        betas: SONNET_BETAS,
        fallbacks: 'default',
        // deno-lint-ignore no-explicit-any
        output_config: { format: outputFormat(params.action, true) as any, effort: 'low' },
      })
    } else {
      response = await client.messages.parse({
        model: params.model,
        max_tokens: params.maxTokens,
        // Sin "thinking": con él, Haiku gastaba todo max_tokens pensando y no respondía
        // (stop_reason max_tokens). Apagado responde completo y gasta menos (probado 2026-11-29).
        thinking: { type: 'disabled' },
        system,
        messages,
        // deno-lint-ignore no-explicit-any
        output_config: { format: outputFormat(params.action, false) as any, effort: 'low' },
      })
    }
    return {
      parsed: normalizeOutput(params.action, response.parsed_output ?? null),
      stopReason: response.stop_reason ?? null,
      model: typeof response.model === 'string' ? response.model : params.model,
      usage: readUsage(response.usage as Record<string, unknown> | undefined),
      latencyMs: Date.now() - started,
      refusalCategory: response.stop_details?.category ?? null,
    }
  } catch (error) {
    if (error instanceof Anthropic.APIError) {
      const status = typeof error.status === 'number' ? error.status : null
      // 400 = petición mal formada de nuestro lado: se registra como inválida, no como caída.
      if (status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429) {
        log('error', 'anthropic_4xx', { status, action: params.action })
        throw new ModelError('invalid', `HTTP ${status}`, status)
      }
      throw new ModelError('unavailable', `HTTP ${status ?? 'red'}`, status)
    }
    // Errores de parseo/validación del SDK (salida que no cumple el esquema). Un JSON cortado
    // ("Unterminated string", "Unexpected end") es en realidad un max_tokens: así se reintenta con más.
    const message = error instanceof Error ? error.message : String(error)
    const truncated = /as JSON|Unterminated|Unexpected end/i.test(message)
    log('warn', 'anthropic_parse', { action: params.action, name: error instanceof Error ? error.name : 'unknown', truncated })
    return {
      parsed: null,
      stopReason: truncated ? 'max_tokens' : 'parse_error',
      model: params.model,
      usage: readUsage(undefined),
      latencyMs: Date.now() - started,
      refusalCategory: null,
    }
  }
}

export type UsageStatus = 'ok' | 'cache' | 'error' | 'off_topic' | 'quota' | 'rate_limited' | 'blocked' | 'refusal' | 'invalid' | 'cost_cap'

/** Inserta una fila en ai_usage (sin texto de la persona). */
export async function logUsage(row: {
  userId: string | null
  action: string
  model: string | null
  status: UsageStatus
  usage?: UsageLike
  costUsd?: number
  latencyMs?: number
  escalated?: boolean
  batch?: boolean
  parserConfidence?: number | null
}): Promise<void> {
  const { error } = await supabaseAdmin()
    .from('ai_usage')
    .insert({
      user_id: row.userId,
      action: row.action,
      model: row.model,
      status: row.status,
      input_tokens: row.usage?.input_tokens ?? 0,
      output_tokens: row.usage?.output_tokens ?? 0,
      cache_read_tokens: row.usage?.cache_read_input_tokens ?? 0,
      cache_write_tokens: row.usage?.cache_creation_input_tokens ?? 0,
      cost_usd: row.costUsd ?? 0,
      latency_ms: row.latencyMs ?? null,
      escalated: row.escalated ?? false,
      batch: row.batch ?? false,
      parser_confidence: typeof row.parserConfidence === 'number' ? Math.max(0, Math.min(1, row.parserConfidence)) : null,
    })
  if (error) log('warn', 'ai_usage_insert', { message: error.message })
}

/** Costo de una llamada con el modelo que de verdad atendió. */
export function callCost(call: Pick<ModelCall, 'model' | 'usage'>, batch = false): number {
  return costUsd(call.model, call.usage, { batch })
}
