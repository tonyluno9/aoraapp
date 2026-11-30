import type { FunctionFailure } from '../../../supabase/functions/_shared/contracts.ts'
import { CLOUD_ENABLED, SUPABASE_ANON_KEY, devHeaders, functionsUrl } from './mode'
import { getAccessToken } from './supabase'

export type FunctionResult<T> = T | FunctionFailure

export interface CallOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  query?: Record<string, string>
  timeoutMs?: number
  /** Para pruebas: token y fetch inyectados. */
  token?: string | null
  fetchImpl?: typeof fetch
}

/**
 * Llama a una Edge Function con el JWT de la persona. Nunca lanza: un error de red, un
 * tiempo agotado o una respuesta que no es JSON se devuelven como `{ ok: false }`.
 */
export async function callFunction<T extends { ok: true }>(
  name: string,
  options: CallOptions = {},
): Promise<FunctionResult<T>> {
  if (!CLOUD_ENABLED && !options.fetchImpl) {
    return { ok: false, error: 'local_mode', message_es: 'Disponible al iniciar sesión.' }
  }
  const token = options.token !== undefined ? options.token : await getAccessToken()
  if (!token) {
    return { ok: false, error: 'unauthenticated', message_es: 'Inicia sesión para usar esta función.' }
  }
  const query = options.query ? `?${new URLSearchParams(options.query).toString()}` : ''
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15000)
  try {
    const response = await (options.fetchImpl ?? fetch)(`${functionsUrl(name)}${query}`, {
      method: options.method ?? 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...devHeaders(),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    })
    const data = (await response.json().catch(() => null)) as FunctionResult<T> | null
    if (data && typeof data === 'object' && 'ok' in data) return data
    return { ok: false, error: 'bad_response', message_es: 'El servidor respondió algo inesperado.' }
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === 'AbortError'
    return {
      ok: false,
      error: aborted ? 'timeout' : 'offline',
      message_es: aborted ? 'El servidor tardó demasiado.' : 'Sin internet.',
    }
  } finally {
    clearTimeout(timer)
  }
}
