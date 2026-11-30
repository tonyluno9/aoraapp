import type {
  AIAction,
  AIErrorCode,
  AIFailure,
  AIRequest,
  AIResultByAction,
  AISuccess,
} from '../../../supabase/functions/_shared/contracts.ts'
import { AI_MAX_TEXT_CHARS } from '../../../supabase/functions/_shared/contracts.ts'
import { CLOUD_ENABLED, SUPABASE_ANON_KEY, devHeaders, functionsUrl } from '../cloud/mode'
import { getAccessToken } from '../cloud/supabase'

/**
 * Llamada a la Edge Function `ai` (docs/04-ia.md §4.1). Nunca lanza: todo error llega como
 * `{ ok: false, error }` con un mensaje en español listo para la UI. Además de los códigos
 * del servidor, el cliente agrega los suyos: sin modo nube, sin sesión, sin red y tiempo.
 */

export type AIClientErrorCode = AIErrorCode | 'local_mode' | 'no_session' | 'offline' | 'timeout'

export interface AIClientFailure extends Omit<AIFailure, 'error'> {
  error: AIClientErrorCode
}

export type AICallResult<A extends AIAction> = AISuccess<AIResultByAction[A]> | AIClientFailure

/** Mensajes de la UI (docs/09-diseno.md §5.3 y docs/04 §12). */
export const AI_ERROR_MESSAGES: Record<AIClientErrorCode, string> = {
  local_mode: 'La IA no está disponible en modo local.',
  no_session: 'Inicia sesión para que la IA te ayude con las frases difíciles.',
  offline: 'Sin internet: lo acomodé con lo que entendí.',
  timeout: 'No pude pensarlo con IA a tiempo; revisa lo que entendí.',
  unauthenticated: 'Tu sesión venció. Vuelve a entrar para usar la IA.',
  too_long: 'Es mucho de una vez: dímelo en partes.',
  off_topic: 'Solo te puedo ayudar con tu agenda.',
  blocked: 'La IA está en pausa unos minutos.',
  rate_limited: 'Vas muy rápido. Espera un momento y vuelve a intentarlo.',
  quota_exceeded: 'Ya usaste tus frases con IA de hoy. Guardé lo que entendí; puedes editarlo o mandarlo a Pendientes.',
  cost_cap: 'Llegaste al límite de IA de este mes. Guardé lo que entendí.',
  ai_unavailable: 'No pude pensarlo con IA; revisa lo que entendí.',
  invalid_output: 'No pude pensarlo con IA; revisa lo que entendí.',
  refusal: 'No pude pensarlo con IA; revisa lo que entendí.',
  bad_request: 'No pude pensarlo con IA; revisa lo que entendí.',
}

/** Mensaje para la persona: el nuestro, más la hora de renovación si llegó. */
export function failureMessage(failure: Pick<AIClientFailure, 'error' | 'resets_at' | 'retry_after_s'>): string {
  let message = AI_ERROR_MESSAGES[failure.error] ?? AI_ERROR_MESSAGES.ai_unavailable
  if ((failure.error === 'quota_exceeded' || failure.error === 'cost_cap') && failure.resets_at) {
    const when = new Date(failure.resets_at)
    if (!Number.isNaN(when.getTime())) {
      const time = when.toLocaleString('es-MX', { weekday: 'long', hour: '2-digit', minute: '2-digit' })
      message += ` Se renuevan el ${time}.`
    }
  }
  if (failure.error === 'blocked' && failure.retry_after_s) {
    message = `La IA está en pausa unos ${Math.max(1, Math.round(failure.retry_after_s / 60))} min.`
  }
  return message
}

/** Errores que no son culpa de la persona: se puede reintentar más tarde. */
export function isTransient(code: AIClientErrorCode): boolean {
  return ['offline', 'timeout', 'ai_unavailable', 'invalid_output', 'rate_limited'].includes(code)
}

export interface CallOptions {
  timeoutMs?: number
  signal?: AbortSignal
  /** Para pruebas. */
  fetchImpl?: typeof fetch
  token?: string | null
  url?: string
}

function fail(error: AIClientErrorCode, extra: Partial<AIClientFailure> = {}): AIClientFailure {
  return { ok: false, error, message_es: AI_ERROR_MESSAGES[error], ...extra }
}

/** Normaliza el texto como el servidor: NFC y espacios colapsados. */
export function normalizeForAI(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim()
}

export async function callAI<A extends AIAction>(
  request: AIRequest & { action: A },
  options: CallOptions = {},
): Promise<AICallResult<A>> {
  const testing = Boolean(options.fetchImpl)
  if (!CLOUD_ENABLED && !testing) return fail('local_mode')
  const text = request.text !== undefined ? normalizeForAI(request.text) : undefined
  if (text !== undefined && text.length > AI_MAX_TEXT_CHARS) return fail('too_long')
  const token = options.token !== undefined ? options.token : await getAccessToken()
  if (!token) return fail('no_session')
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return fail('offline')

  const controller = new AbortController()
  const timeoutMs = options.timeoutMs ?? (request.options?.allowEscalation === false ? 10000 : 25000)
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  options.signal?.addEventListener('abort', onAbort)
  try {
    const response = await (options.fetchImpl ?? fetch)(options.url ?? functionsUrl('ai'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
        ...devHeaders(),
      },
      body: JSON.stringify({ ...request, ...(text !== undefined ? { text } : {}) }),
      signal: controller.signal,
    })
    const data = (await response.json().catch(() => null)) as AICallResult<A> | null
    if (!data || typeof data !== 'object' || !('ok' in data)) {
      return fail(response.status === 401 ? 'unauthenticated' : 'ai_unavailable')
    }
    if (data.ok) return data
    const code = (data.error in AI_ERROR_MESSAGES ? data.error : 'ai_unavailable') as AIClientErrorCode
    return { ...data, error: code, message_es: failureMessage({ ...data, error: code }) }
  } catch {
    if (options.signal?.aborted) return fail('timeout', { message_es: 'Cancelado.' })
    return controller.signal.aborted ? fail('timeout') : fail('offline')
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
  }
}
