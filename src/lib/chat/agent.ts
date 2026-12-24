import type { ChatBlock, ChatContext, ChatExchange, ChatRequest, ChatSuccess } from '../../../supabase/functions/_shared/logic/chat.ts'
import { useAppStore } from '@/store/useAppStore'
import { chatHistory, useChatStore } from '@/store/useChatStore'
import { AI_ERROR_MESSAGES, failureMessage, normalizeForAI, type AIClientErrorCode } from '../ai/client'
import { checkQuota, useAIStatus } from '../ai/status'
import { AI_MAX_TEXT_CHARS } from '../../../supabase/functions/_shared/contracts.ts'
import { CLOUD_ENABLED, SUPABASE_ANON_KEY, devHeaders, functionsUrl } from '../cloud/mode'
import { getAccessToken } from '../cloud/supabase'
import { learnedSummary } from '../learning'
import { memoryLines } from '../memory'
import { Handles, describeAgenda } from './agentState'
import { confirmationFor, runTool, WORKING, type ToolContext } from './tools'

/**
 * Aura con herramientas (docs/20): manda el mensaje con la agenda, hace lo que el modelo pide,
 * le regresa cómo quedó y repite hasta que contesta. Las herramientas corren aquí, en el
 * dispositivo. Nunca lanza.
 */

export type AgentOutcome =
  /** Contestó (y quizá cambió cosas). */
  | { kind: 'done'; text: string; link?: string; open?: string }
  /** Hizo una pregunta con opciones. */
  | { kind: 'ask'; question: string; options: string[] }
  /** Un cambio grande: `run` lo hace si dice que sí. */
  | { kind: 'confirm'; question: string; run: () => Promise<string> }
  /** No se pudo ni empezar (sin nube, sin cuota, sin internet): que siga la ruta de siempre. */
  | { kind: 'unavailable'; error: AIClientErrorCode; message: string }
  | { kind: 'cancelled' }

interface StepFailure {
  ok: false
  error: AIClientErrorCode
  message: string
}

export type ChatStep = (request: ChatRequest, signal?: AbortSignal) => Promise<ChatSuccess | StepFailure>

const STEP_TIMEOUT_MS = 25_000
const MAX_STEPS = 6

const failed = (error: AIClientErrorCode, message = AI_ERROR_MESSAGES[error]): StepFailure => ({ ok: false, error, message })

/** Una llamada a la función `chat`. */
export const callChat: ChatStep = async (request, signal) => {
  if (!CLOUD_ENABLED) return failed('local_mode')
  const token = await getAccessToken()
  if (!token) return failed('no_session')
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return failed('offline')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), STEP_TIMEOUT_MS)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort)
  try {
    const response = await fetch(functionsUrl('chat'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json', ...devHeaders() },
      body: JSON.stringify(request),
      signal: controller.signal,
    })
    const data = (await response.json().catch(() => null)) as (ChatSuccess | { ok: false; error?: string; resets_at?: string; retry_after_s?: number }) | null
    if (data?.ok) return data
    const code = data && 'error' in data && data.error && data.error in AI_ERROR_MESSAGES ? (data.error as AIClientErrorCode) : response.status === 401 ? 'unauthenticated' : 'ai_unavailable'
    const details: { resets_at?: string; retry_after_s?: number } = data && !data.ok ? data : {}
    if (code === 'quota_exceeded' || code === 'cost_cap') useAIStatus.getState().recordExhausted('aura', details.resets_at)
    return failed(code, failureMessage({ error: code, resets_at: details.resets_at, retry_after_s: details.retry_after_s }))
  } catch {
    return failed(controller.signal.aborted ? 'timeout' : 'offline')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

function contextFor(message: string, handles: Handles, now: Date): ChatContext {
  const state = useAppStore.getState()
  const { profile } = state
  const memory = profile.memoryEnabled === false ? [] : [...memoryLines(profile.memories), ...learnedSummary(profile.learnedDurations)]
  // El mensaje actual ya está en el chat: va aparte, no se repite en la plática.
  const history = chatHistory(useChatStore.getState().messages)
  const last = history[history.length - 1]
  const talk = last?.who === 'tu' && normalizeForAI(last.text) === normalizeForAI(message).slice(0, 320) ? history.slice(0, -1) : history
  return {
    agenda: describeAgenda(state, handles, now),
    ...(memory.length ? { memoria: memory.join('\n').slice(0, 5800) } : {}),
    ...(profile.memoryEnabled !== false && profile.conversationSummary?.text ? { resumen: profile.conversationSummary.text.slice(0, 1200) } : {}),
    ...(talk.length ? { platica: talk.map((turn) => `${turn.who === 'tu' ? 'Persona' : 'Aura'}: ${turn.text}`).join('\n').slice(-6800) } : {}),
  }
}

const textOf = (content: ChatBlock[]) =>
  content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join(' ')
    // Por si se le escapa formato: en el chat se vería el asterisco.
    .replace(/[*_`#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()

export interface AgentOptions {
  source: 'voz' | 'texto'
  signal?: AbortSignal
  now?: Date
  pickPlace?: ToolContext['pickPlace']
  /** Para pruebas. */
  step?: ChatStep
}

export async function runAgent(message: string, options: AgentOptions): Promise<AgentOutcome> {
  const step = options.step ?? callChat
  const now = options.now ?? new Date()
  const text = normalizeForAI(message)
  if (!options.step) {
    if (!CLOUD_ENABLED) return { kind: 'unavailable', error: 'local_mode', message: AI_ERROR_MESSAGES.local_mode }
    const quota = checkQuota('aura', useAIStatus.getState(), now)
    if (!quota.ok) return { kind: 'unavailable', error: quota.reason, message: failureMessage({ error: quota.reason, resets_at: quota.resetsAt }) }
  }
  if (Array.from(text).length > AI_MAX_TEXT_CHARS) return { kind: 'done', text: AI_ERROR_MESSAGES.too_long }

  const working = useChatStore.getState().setWorking
  const ctx: ToolContext = { handles: new Handles(), now, source: options.source, pickPlace: options.pickPlace }
  const context = contextFor(text, ctx.handles, now)
  const exchanges: ChatExchange[] = []
  let token: string | undefined
  try {
    for (let index = 0; index < MAX_STEPS; index += 1) {
      const response = await step({ text, context, exchanges, ...(token ? { token } : {}) }, options.signal)
      if (options.signal?.aborted) return { kind: 'cancelled' }
      if (!response.ok) {
        // Al empezar, que lo intente la ruta de siempre. A medias ya pudo cambiar algo: repetirlo
        // por otra vía lo haría dos veces, así que se dice lo que sí quedó.
        if (index === 0) return { kind: 'unavailable', error: response.error, message: response.message }
        return { kind: 'done', text: 'Me quedé a medias por la conexión. Revisa si falta algo y dímelo otra vez.', link: ctx.link }
      }
      if (response.quota) useAIStatus.getState().recordQuota(response.quota)
      const calls = response.content.filter((block): block is Extract<ChatBlock, { type: 'tool_use' }> => block.type === 'tool_use')
      if (response.stop !== 'tool_use' || !calls.length) {
        return { kind: 'done', text: textOf(response.content) || 'Listo.', link: ctx.link, open: ctx.open }
      }

      const big = calls.map((call) => confirmationFor(call.name, call.input, ctx)).filter((item): item is string => Boolean(item))
      if (big.length) {
        return {
          kind: 'confirm',
          question: `Voy a ${big.join(' y a ')}. ¿Va?`,
          run: async () => {
            const problems: string[] = []
            for (const call of calls) {
              if (call.name === 'preguntar') continue
              const result = await runTool(call.name, call.input, ctx)
              if (result.isError) problems.push(result.content)
            }
            return problems.length ? `Hice lo que pude, pero algo no quedó: ${problems[0]}` : 'Listo, ya quedó.'
          },
        }
      }

      const results: ChatExchange['results'] = []
      let question: { question: string; options: string[] } | null = null
      for (const call of calls) {
        if (call.name === 'preguntar') {
          const asked = String(call.input.pregunta ?? '').trim()
          const choices = Array.isArray(call.input.opciones) ? call.input.opciones.map((item) => String(item).trim()).filter(Boolean).slice(0, 4) : []
          if (asked) question = { question: asked, options: choices }
          results.push({ id: call.id, content: asked ? 'Preguntado.' : 'Falta la pregunta.', ...(asked ? {} : { is_error: true }) })
          continue
        }
        working(WORKING[call.name] ?? 'Un momento…')
        const result = await runTool(call.name, call.input, ctx)
        results.push({ id: call.id, content: result.content.slice(0, 11_900), ...(result.isError ? { is_error: true } : {}) })
      }
      if (question) return { kind: 'ask', ...question }
      // El modelo pide seguir, pero ya no hay permiso: se acabaron los pasos.
      if (!response.token) return { kind: 'done', text: textOf(response.content) || 'Listo, hice lo que pude con eso. ¿Seguimos?', link: ctx.link, open: ctx.open }
      token = response.token
      exchanges.push({ assistant: response.content, results })
      working('Revisando cómo quedó…')
    }
    return { kind: 'done', text: 'Listo.', link: ctx.link, open: ctx.open }
  } finally {
    working(null)
  }
}
