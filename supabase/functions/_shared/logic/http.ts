/**
 * HTTP para proveedores externos con `fetch` estándar (Deno y Node). Sin Deno ni npm: los
 * clientes de proveedores reciben `fetch` inyectado para poder probarlos con respuestas falsas.
 */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/** Error de un proveedor con lo necesario para decidir reintentos. */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null = null,
    readonly retryAfterS: number | null = null,
  ) {
    super(message)
    this.name = 'ProviderError'
  }

  /** 401/invalid_grant: el permiso se revocó o venció. */
  get revoked(): boolean {
    return this.status === 401 || this.code === 'invalid_grant'
  }

  /** 410 / syncStateNotFound / token de sincronización inválido: hay que hacer lectura completa. */
  get syncTokenExpired(): boolean {
    return this.status === 410 || this.code === 'syncStateNotFound' || this.code === 'SyncStateNotFound'
  }

  /** 429 o 5xx: se puede reintentar más tarde. */
  get retryable(): boolean {
    return this.status === 429 || this.status >= 500 || this.status === 0
  }
}

function retryAfter(response: Response): number | null {
  const header = response.headers.get('retry-after')
  if (!header) return null
  const seconds = Number(header)
  if (Number.isFinite(seconds)) return Math.max(0, Math.round(seconds))
  const date = Date.parse(header)
  return Number.isNaN(date) ? null : Math.max(0, Math.round((date - Date.now()) / 1000))
}

/** Pide JSON; lanza ProviderError con el código del proveedor si la respuesta no es 2xx. */
export async function requestJson<T>(fetchImpl: FetchLike, url: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let response: Response
  try {
    response = await fetchImpl(url, { ...init, signal: controller.signal })
  } catch (error) {
    throw new ProviderError(error instanceof Error ? error.message : 'network_error', 0, 'network_error')
  } finally {
    clearTimeout(timer)
  }
  const text = await response.text()
  if (!response.ok) {
    let code: string | null = null
    try {
      const body = JSON.parse(text) as Record<string, unknown>
      const err = body.error as unknown
      if (typeof err === 'string') code = err
      else if (err && typeof err === 'object') {
        const e = err as Record<string, unknown>
        const reason = Array.isArray(e.errors) ? (e.errors[0] as Record<string, unknown> | undefined)?.reason : undefined
        code = (typeof reason === 'string' && reason) || (typeof e.code === 'string' ? e.code : null) || (typeof e.status === 'string' ? e.status : null)
      } else if (typeof body.code === 'string') code = body.code
      else if (typeof body.error_tag === 'string') code = body.error_tag
    } catch {
      // cuerpo no JSON
    }
    throw new ProviderError(`HTTP ${response.status}`, response.status, code, retryAfter(response))
  }
  if (response.status === 204 || text.length === 0) return undefined as T
  try {
    return JSON.parse(text) as T
  } catch {
    return text as unknown as T
  }
}

/** application/x-www-form-urlencoded */
export function formBody(values: Record<string, string | undefined>): URLSearchParams {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) if (value !== undefined) params.set(key, value)
  return params
}

/** Respuesta estándar de intercambio de tokens OAuth 2.0. */
export interface OAuthTokens {
  access_token: string
  refresh_token?: string
  expires_in?: number
  scope?: string
  token_type?: string
  [extra: string]: unknown
}
