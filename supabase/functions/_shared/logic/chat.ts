/**
 * Lógica pura de la función `chat` (docs/20): tipos del contrato con la app, el permiso firmado
 * para seguir un mismo turno y cómo se arman los mensajes. Sin dependencias externas.
 */
import { bytesToBase64Url, hmacSha256, timingSafeEqual } from './crypto.ts'

/** Llamadas al modelo por mensaje de la persona (consultar, actuar, corregir, contestar). */
export const CHAT_MAX_STEPS = 6
/** Cuánto vale el permiso para el siguiente paso. */
export const CHAT_TOKEN_TTL_MS = 120_000
export const CHAT_MAX_BODY_BYTES = 64 * 1024
export const CHAT_MAX_TOKENS = 2000
export const CHAT_TIMEOUT_MS = 20_000

export type ChatBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }

export interface ChatToolResult {
  id: string
  content: string
  is_error?: boolean
}

export interface ChatExchange {
  assistant: ChatBlock[]
  results: ChatToolResult[]
}

export interface ChatContext {
  agenda: string
  memoria?: string
  resumen?: string
  platica?: string
}

export interface ChatRequest {
  text: string
  context: ChatContext
  exchanges: ChatExchange[]
  /** Desde el segundo paso: el permiso que dio el paso anterior. */
  token?: string
}

export interface ChatSuccess {
  ok: true
  content: ChatBlock[]
  stop: 'tool_use' | 'end_turn' | 'max_tokens' | 'refusal'
  /** Para seguir este mismo turno sin gastar otra unidad de cuota. */
  token: string | null
  quota?: { bucket: string; remaining: number; resets_at: string }
}

/** Permiso para el paso `step` de este turno: `step.exp.firma`. */
export async function signStep(secret: string, userId: string, step: number, now: number): Promise<string> {
  const exp = now + CHAT_TOKEN_TTL_MS
  const signature = bytesToBase64Url(await hmacSha256(secret, `chat|${userId}|${step}|${exp}`))
  return `${step}.${exp}.${signature}`
}

/** El paso que autoriza el permiso, o null si es falso, venció o es de otra persona. */
export async function verifyStep(secret: string, userId: string, token: string, now: number): Promise<number | null> {
  const [rawStep, rawExp, signature, extra] = token.split('.')
  if (!rawStep || !rawExp || !signature || extra !== undefined) return null
  const step = Number(rawStep)
  const exp = Number(rawExp)
  if (!Number.isInteger(step) || step < 1 || step >= CHAT_MAX_STEPS || !Number.isFinite(exp) || exp < now) return null
  const expected = bytesToBase64Url(await hmacSha256(secret, `chat|${userId}|${step}|${exp}`))
  return timingSafeEqual(signature, expected) ? step : null
}

/** Quita las etiquetas propias que alguien meta en sus datos, para que no cierren un bloque. */
const plain = (text: string) => text.replace(/<\/?(?:agenda|memoria|resumen|platica|mensaje)>/gi, '')

const section = (tag: string, text: string | undefined) => (text?.trim() ? `<${tag}>\n${plain(text.trim())}\n</${tag}>` : '')

export function firstMessage(text: string, context: ChatContext): string {
  return [
    section('memoria', context.memoria),
    section('resumen', context.resumen),
    section('agenda', context.agenda),
    section('platica', context.platica),
    section('mensaje', text),
  ]
    .filter(Boolean)
    .join('\n\n')
}

type Cache = { cache_control?: { type: 'ephemeral' } }
export type ChatMessageParam =
  | { role: 'user'; content: Array<({ type: 'text'; text: string } | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }) & Cache> }
  | { role: 'assistant'; content: ChatBlock[] }

/**
 * Los mensajes del turno: el contexto y, por cada paso anterior, lo que pidió el modelo y lo que
 * contestó la app (todos los resultados juntos). El último lleva la marca de caché, así el
 * siguiente paso paga la agenda a la décima parte.
 */
export function buildMessages(request: Pick<ChatRequest, 'text' | 'context' | 'exchanges'>): ChatMessageParam[] {
  const messages: ChatMessageParam[] = [{ role: 'user', content: [{ type: 'text', text: firstMessage(request.text, request.context) }] }]
  for (const exchange of request.exchanges) {
    messages.push({ role: 'assistant', content: exchange.assistant })
    messages.push({
      role: 'user',
      content: exchange.results.map((result) => ({
        type: 'tool_result' as const,
        tool_use_id: result.id,
        content: result.content,
        ...(result.is_error ? { is_error: true } : {}),
      })),
    })
  }
  const last = messages[messages.length - 1]
  if (last.role === 'user') last.content[last.content.length - 1].cache_control = { type: 'ephemeral' }
  return messages
}

/** ¿Cada herramienta pedida tiene su resultado, y al revés? Si no, la API rechaza la petición. */
export function exchangesAreValid(exchanges: ChatExchange[], toolNames: string[]): boolean {
  return exchanges.every((exchange) => {
    const calls = exchange.assistant.filter((block): block is Extract<ChatBlock, { type: 'tool_use' }> => block.type === 'tool_use')
    if (!calls.length || calls.length !== exchange.results.length) return false
    if (calls.some((call) => !toolNames.includes(call.name))) return false
    const ids = new Set(calls.map((call) => call.id))
    return ids.size === calls.length && exchange.results.every((result) => ids.has(result.id)) && new Set(exchange.results.map((r) => r.id)).size === ids.size
  })
}
