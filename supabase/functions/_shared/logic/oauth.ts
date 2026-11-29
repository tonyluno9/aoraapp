/**
 * OAuth: state firmado y de un solo uso, PKCE y redirecciones solo dentro de APP_URL
 * (docs/05 §1 y docs/08 T8).
 */
import type { IntegrationProvider } from '../contracts.ts'
import { bytesToBase64Url, hmacSha256, randomToken, timingSafeEqual } from './crypto.ts'

/** Proveedores con OAuth y si soportan PKCE. */
export const OAUTH_PROVIDERS: Partial<Record<IntegrationProvider, { pkce: boolean; family: 'google' | 'microsoft' | 'notion' | 'todoist' }>> = {
  google_calendar: { pkce: true, family: 'google' },
  google_classroom: { pkce: true, family: 'google' },
  google_tasks: { pkce: true, family: 'google' },
  microsoft: { pkce: true, family: 'microsoft' },
  notion: { pkce: false, family: 'notion' },
  todoist: { pkce: false, family: 'todoist' },
}

export function isOAuthProvider(value: unknown): value is IntegrationProvider {
  return typeof value === 'string' && value in OAUTH_PROVIDERS
}

/** state = aleatorio(32 bytes).firma(HMAC-SHA256 con OAUTH_STATE_SECRET), en base64url. */
export async function createSignedState(secret: string): Promise<string> {
  const nonce = randomToken(32)
  const signature = bytesToBase64Url(await hmacSha256(secret, nonce))
  return `${nonce}.${signature}`
}

/** Verifica la firma del state antes de ir a la base (descarta basura sin consultar). */
export async function verifySignedState(state: string, secret: string): Promise<boolean> {
  const [nonce, signature, extra] = state.split('.')
  if (!nonce || !signature || extra !== undefined || nonce.length < 40 || nonce.length > 64) return false
  const expected = bytesToBase64Url(await hmacSha256(secret, nonce))
  return timingSafeEqual(signature, expected)
}

/** Verificador PKCE: 64 caracteres base64url (dentro de 43–128). */
export function createCodeVerifier(): string {
  return randomToken(48)
}

/**
 * Destino seguro dentro de APP_URL. Solo rutas relativas conocidas; cualquier otra cosa cae en
 * /conexiones. Nunca redirige a un dominio externo.
 */
export function safeAppRedirect(appUrl: string, path: string | null | undefined, query: Record<string, string>): string {
  const base = appUrl.replace(/\/+$/, '')
  const allowed = ['/conexiones', '/perfil', '/ajustes', '/']
  const clean = typeof path === 'string' && allowed.includes(path) ? path : '/conexiones'
  const params = new URLSearchParams(query)
  const suffix = params.toString()
  return `${base}${clean === '/' ? '/' : clean}${suffix ? `?${suffix}` : ''}`
}

/** URI de retorno (una sola para todos los proveedores). */
export function oauthRedirectUri(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/oauth-callback`
}
