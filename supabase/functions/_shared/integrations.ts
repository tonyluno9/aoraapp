/**
 * Integraciones: configuración por proveedor, tokens cifrados (lectura, guardado y refresco)
 * y estado (docs/05 §1). Los tokens descifrados solo viven en memoria durante la llamada.
 */
import type { IntegrationProvider } from './contracts.ts'
import { openFromDb, sealForDb } from './crypto.ts'
import { env } from './env.ts'
import { errorInfo, log } from './log.ts'
import { type FetchLike, type OAuthTokens, ProviderError } from './logic/http.ts'
import { oauthRedirectUri } from './logic/oauth.ts'
import { type GoogleClientConfig, googleRefresh, googleRevoke } from './providers/google.ts'
import { type MicrosoftClientConfig, microsoftRefresh } from './providers/microsoft.ts'
import { type NotionClientConfig, notionRefresh } from './providers/notion.ts'
import { type TodoistClientConfig, todoistRevoke } from './providers/todoist.ts'
import { supabaseAdmin } from './supabaseAdmin.ts'
import { SUPABASE_URL } from './env.ts'

export const httpFetch: FetchLike = (input, init) => fetch(input, init)

export function redirectUri(): string {
  return oauthRedirectUri(env('PUBLIC_SUPABASE_URL') ?? SUPABASE_URL())
}

export function googleConfig(): GoogleClientConfig | null {
  const clientId = env('GOOGLE_OAUTH_CLIENT_ID')
  const clientSecret = env('GOOGLE_OAUTH_CLIENT_SECRET')
  return clientId && clientSecret ? { clientId, clientSecret, redirectUri: redirectUri() } : null
}

export function microsoftConfig(): MicrosoftClientConfig | null {
  const clientId = env('MICROSOFT_CLIENT_ID')
  const clientSecret = env('MICROSOFT_CLIENT_SECRET')
  return clientId && clientSecret ? { clientId, clientSecret, tenant: env('MICROSOFT_TENANT') ?? 'common', redirectUri: redirectUri() } : null
}

export function notionConfig(): NotionClientConfig | null {
  const clientId = env('NOTION_CLIENT_ID')
  const clientSecret = env('NOTION_CLIENT_SECRET')
  return clientId && clientSecret ? { clientId, clientSecret, redirectUri: redirectUri() } : null
}

export function todoistConfig(): TodoistClientConfig | null {
  const clientId = env('TODOIST_CLIENT_ID')
  const clientSecret = env('TODOIST_CLIENT_SECRET')
  return clientId && clientSecret ? { clientId, clientSecret } : null
}

export interface IntegrationRow {
  id: string
  user_id: string
  provider: IntegrationProvider
  status: 'conectando' | 'conectada' | 'error' | 'revocada'
  account_label: string | null
  scopes: string[]
  settings: Record<string, unknown>
  last_synced_at: string | null
  last_error: string | null
  error_count: number
  next_retry_at: string | null
}

export interface TokenRow {
  integration_id: string
  user_id: string
  access_token_enc: string | null
  refresh_token_enc: string | null
  token_expires_at: string | null
  key_version: number
  sync_state: Record<string, unknown>
  watch: Record<string, unknown> | null
  feed_token_hash: string | null
}

export async function loadTokens(integrationId: string): Promise<TokenRow | null> {
  const { data } = await supabaseAdmin().from('integration_tokens').select('*').eq('integration_id', integrationId).maybeSingle()
  return (data as TokenRow | null) ?? null
}

/** Guarda tokens cifrados (AAD = integration_id). */
export async function saveTokens(
  integration: Pick<IntegrationRow, 'id' | 'user_id'>,
  tokens: { access: string; refresh?: string | null; expiresIn?: number | null },
  extra: Partial<Pick<TokenRow, 'sync_state' | 'watch'>> = {},
): Promise<void> {
  const row: Record<string, unknown> = {
    integration_id: integration.id,
    user_id: integration.user_id,
    access_token_enc: await sealForDb(tokens.access, integration.id),
    token_expires_at: tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000).toISOString() : null,
    key_version: Number(env('TOKEN_ENCRYPTION_KEY_VERSION') ?? '1') || 1,
    ...extra,
  }
  if (tokens.refresh) row.refresh_token_enc = await sealForDb(tokens.refresh, integration.id)
  const { error } = await supabaseAdmin().from('integration_tokens').upsert(row, { onConflict: 'integration_id' })
  if (error) throw new Error(`integration_tokens: ${error.message}`)
}

export async function saveSyncState(integrationId: string, patch: Partial<Pick<TokenRow, 'sync_state' | 'watch'>>): Promise<void> {
  const { error } = await supabaseAdmin().from('integration_tokens').update(patch).eq('integration_id', integrationId)
  if (error) log('warn', 'sync_state_save', { message: error.message })
}

function familyOf(provider: IntegrationProvider): 'google' | 'microsoft' | 'notion' | 'todoist' | 'apple' {
  if (provider.startsWith('google')) return 'google'
  if (provider === 'microsoft') return 'microsoft'
  if (provider === 'notion') return 'notion'
  if (provider === 'todoist') return 'todoist'
  return 'apple'
}

/**
 * Token de acceso vigente. Si vence en menos de 2 min, se refresca y se vuelve a cifrar.
 * `invalid_grant` → integración 'revocada' (la app avisa).
 */
export async function accessToken(integration: IntegrationRow, tokens: TokenRow): Promise<string> {
  const access = await openFromDb(tokens.access_token_enc, integration.id)
  if (!access) throw new ProviderError('Sin token', 401, 'invalid_grant')
  const expiresAt = tokens.token_expires_at ? new Date(tokens.token_expires_at).getTime() : null
  const fresh = expiresAt === null || expiresAt > Date.now() + 2 * 60_000
  if (fresh && !access.stale) return access.plain
  if (fresh && access.stale) {
    // Rotación de llave: re-cifrar con la actual al usarlo.
    const refresh = await openFromDb(tokens.refresh_token_enc, integration.id)
    await saveTokens(integration, { access: access.plain, refresh: refresh?.plain ?? null, expiresIn: expiresAt ? Math.floor((expiresAt - Date.now()) / 1000) : null })
    return access.plain
  }

  const refresh = await openFromDb(tokens.refresh_token_enc, integration.id)
  if (!refresh) throw new ProviderError('Sin refresh token', 401, 'invalid_grant')
  let renewed: OAuthTokens
  const family = familyOf(integration.provider)
  try {
    if (family === 'google') {
      const config = googleConfig()
      if (!config) throw new ProviderError('Google sin configurar', 503, 'not_configured')
      renewed = await googleRefresh(httpFetch, config, refresh.plain)
    } else if (family === 'microsoft') {
      const config = microsoftConfig()
      if (!config) throw new ProviderError('Microsoft sin configurar', 503, 'not_configured')
      renewed = await microsoftRefresh(httpFetch, config, refresh.plain)
    } else if (family === 'notion') {
      const config = notionConfig()
      if (!config) throw new ProviderError('Notion sin configurar', 503, 'not_configured')
      renewed = await notionRefresh(httpFetch, config, refresh.plain)
    } else {
      // Todoist y Apple no vencen.
      return access.plain
    }
  } catch (error) {
    if (error instanceof ProviderError && (error.code === 'invalid_grant' || error.status === 400 || error.status === 401)) {
      await markRevoked(integration.id)
      throw new ProviderError('Permiso revocado', 401, 'invalid_grant')
    }
    throw error
  }
  await saveTokens(integration, { access: renewed.access_token, refresh: renewed.refresh_token ?? refresh.plain, expiresIn: renewed.expires_in ?? 3600 })
  return renewed.access_token
}

export async function markRevoked(integrationId: string): Promise<void> {
  await supabaseAdmin()
    .from('integrations')
    .update({ status: 'revocada', last_error: 'Se venció o se quitó el permiso. Vuelve a conectar.' })
    .eq('id', integrationId)
}

/** Espera exponencial 1, 2, 4, 8 … min (máx. 1 h); respeta Retry-After. */
export async function markError(integration: IntegrationRow, error: unknown): Promise<void> {
  const count = Math.min((integration.error_count ?? 0) + 1, 10)
  const retryAfter = error instanceof ProviderError && error.retryAfterS ? error.retryAfterS * 1000 : 0
  const backoff = Math.max(retryAfter, Math.min(60, 2 ** (count - 1)) * 60_000)
  const message =
    error instanceof ProviderError && error.status === 404
      ? 'No encontramos el calendario o la base; revisa que siga compartida.'
      : 'No pudimos sincronizar; lo intentaremos de nuevo.'
  log('warn', 'sync_error', { provider: integration.provider, integration: integration.id, ...errorInfo(error) })
  await supabaseAdmin()
    .from('integrations')
    .update({ status: 'error', last_error: message, error_count: count, next_retry_at: new Date(Date.now() + backoff).toISOString() })
    .eq('id', integration.id)
}

export async function markSynced(integrationId: string): Promise<void> {
  await supabaseAdmin()
    .from('integrations')
    .update({ status: 'conectada', last_error: null, error_count: 0, next_retry_at: null, last_synced_at: new Date().toISOString() })
    .eq('id', integrationId)
}

/** Revoca con el proveedor cuando hay endpoint (Google, Todoist). Microsoft/Notion/Apple: se borra. */
export async function revokeWithProvider(integration: IntegrationRow): Promise<void> {
  try {
    const tokens = await loadTokens(integration.id)
    if (!tokens) return
    const family = familyOf(integration.provider)
    const refresh = await openFromDb(tokens.refresh_token_enc, integration.id).catch(() => null)
    const access = await openFromDb(tokens.access_token_enc, integration.id).catch(() => null)
    if (family === 'google') {
      const token = refresh?.plain ?? access?.plain
      if (token) await googleRevoke(httpFetch, token)
    } else if (family === 'todoist') {
      const config = todoistConfig()
      if (config && access) await todoistRevoke(httpFetch, config, access.plain)
    }
  } catch (error) {
    log('warn', 'revoke', { provider: integration.provider, ...errorInfo(error) })
  }
}
