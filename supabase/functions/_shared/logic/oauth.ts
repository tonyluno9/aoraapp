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

/** Rutas de la app a las que OAuth puede regresar. */
const RETURN_PATHS = ['/conexiones', '/perfil', '/ajustes', '/']

/**
 * Dirección de regreso que pidió la app (por ejemplo `http://localhost:5180/conexiones` o
 * `https://tonyluno9.github.io/aoraapp/conexiones`). Solo se acepta si su origen es el de
 * APP_URL o está en ALLOWED_ORIGINS y termina en una ruta permitida; si no, null (se usa APP_URL).
 * Así OAuth regresa a la app desde la que se conectó, sin poder mandar a nadie a otro sitio.
 */
export function safeReturnUrl(requested: string | null | undefined, appUrl: string, allowedOrigins: string[]): string | null {
  if (!requested) return null
  let url: URL
  try {
    url = new URL(requested)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password) return null
  let appOrigin = ''
  try {
    appOrigin = new URL(appUrl).origin
  } catch {
    // APP_URL mal escrita: solo cuentan los orígenes permitidos.
  }
  const origins = new Set([appOrigin, ...allowedOrigins.map((origin) => origin.replace(/\/+$/, ''))].filter(Boolean))
  if (!origins.has(url.origin)) return null
  const path = url.pathname.replace(/\/+$/, '') || '/'
  if (!RETURN_PATHS.some((allowed) => (allowed === '/' ? path === '/' || path.split('/').length === 2 : path.endsWith(allowed)))) return null
  return `${url.origin}${path}`
}

/** Arma la redirección final a una dirección ya validada con `safeReturnUrl`. */
export function returnRedirect(base: string, query: Record<string, string>): string {
  const params = new URLSearchParams(query).toString()
  return `${base}${params ? `?${params}` : ''}`
}

/** URI de retorno (una sola para todos los proveedores). */
export function oauthRedirectUri(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/oauth-callback`
}
