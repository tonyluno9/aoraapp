/**
 * Respuestas JSON y errores con mensaje en español (docs/03 §8):
 * { ok: false, error: <código>, message_es, retry_after_s? }.
 * Al cliente solo van mensajes genéricos; el detalle queda en logs sin datos personales.
 */
import { corsHeaders } from './cors.ts'

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly messageEs: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(code)
    this.name = 'HttpError'
  }
}

export function json(req: Request | null, status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(req ? corsHeaders(req) : {}),
      ...headers,
    },
  })
}

export function fail(req: Request | null, status: number, error: string, messageEs: string, extra: Record<string, unknown> = {}): Response {
  const headers: Record<string, string> = {}
  if (typeof extra.retry_after_s === 'number') headers['Retry-After'] = String(Math.max(1, Math.ceil(extra.retry_after_s)))
  return json(req, status, { ok: false, error, message_es: messageEs, ...extra }, headers)
}

export const MESSAGES = {
  unauthenticated: 'Inicia sesión para usar esta función.',
  bad_request: 'La solicitud no es válida.',
  not_found: 'No encontramos lo que buscabas.',
  method: 'Método no permitido.',
  too_large: 'La solicitud es demasiado grande.',
  internal: 'Algo salió mal en el servidor. Intenta de nuevo en un momento.',
  not_configured: 'Esta conexión todavía no está disponible.',
  forbidden: 'No tienes permiso para hacer esto.',
  permanent_account: 'Guarda tu cuenta (correo, Google o Apple) para conectar otras apps.',
} as const

/** Lee el cuerpo JSON con tope de tamaño. */
export async function readJson<T = unknown>(req: Request, maxBytes: number): Promise<T> {
  const length = Number(req.headers.get('content-length') ?? '0')
  if (length > maxBytes) throw new HttpError(413, 'too_large', MESSAGES.too_large)
  const text = await req.text()
  if (new TextEncoder().encode(text).length > maxBytes) throw new HttpError(413, 'too_large', MESSAGES.too_large)
  if (text.trim().length === 0) return {} as T
  try {
    return JSON.parse(text) as T
  } catch {
    throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
  }
}

/** Envuelve un handler: OPTIONS, HttpError y errores inesperados. */
export function handler(fn: (req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) })
    try {
      return await fn(req)
    } catch (error) {
      if (error instanceof HttpError) return fail(req, error.status, error.code, error.messageEs, error.extra)
      console.error(JSON.stringify({ level: 'error', fn: new URL(req.url).pathname, message: error instanceof Error ? error.message : String(error) }))
      return fail(req, 500, 'internal', MESSAGES.internal)
    }
  }
}
