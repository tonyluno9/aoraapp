/**
 * Edge Function `oauth-callback` (docs/05 §1, verify_jwt = false): el proveedor regresa aquí
 * con ?code&state. Se valida la firma del state, se toma y borra de oauth_states (un solo uso,
 * 10 min), se cambia el code por tokens (con PKCE), se cifran y se guarda la integración.
 * Luego se lanza la sincronización inicial en segundo plano y se redirige a
 * APP_URL/conexiones?ok=<proveedor> o ?error=<código>. Nunca redirige fuera de APP_URL.
 */
import type { IntegrationProvider } from '../_shared/contracts.ts'
import { SYNC_FUNCTION, background, invokeFunction } from '../_shared/edge.ts'
import { APP_URL, env } from '../_shared/env.ts'
import { googleConfig, httpFetch, microsoftConfig, notionConfig, saveTokens, todoistConfig } from '../_shared/integrations.ts'
import { errorInfo, log } from '../_shared/log.ts'
import type { OAuthTokens } from '../_shared/logic/http.ts'
import { OAUTH_PROVIDERS, returnRedirect, safeAppRedirect, safeReturnUrl, verifySignedState } from '../_shared/logic/oauth.ts'
import { allowedOrigins } from '../_shared/cors.ts'
import { GOOGLE_SCOPES, googleExchangeCode, googleUserEmail } from '../_shared/providers/google.ts'
import { MICROSOFT_SCOPES, graphMe, microsoftExchangeCode } from '../_shared/providers/microsoft.ts'
import { DEFAULT_MAPPING, notionExchangeCode, searchDatabases } from '../_shared/providers/notion.ts'
import { todoistExchangeCode } from '../_shared/providers/todoist.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'

function redirect(path: string | null, query: Record<string, string>): Response {
  // `path` puede ser una dirección completa guardada por oauth-start (ya validada); se valida otra vez.
  const absolute = safeReturnUrl(path, APP_URL(), allowedOrigins())
  const location = absolute ? returnRedirect(absolute, query) : safeAppRedirect(APP_URL(), path, query)
  return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store' } })
}

Deno.serve(async (req) => {
  const url = new URL(req.url)
  const state = url.searchParams.get('state') ?? ''
  const code = url.searchParams.get('code')
  const providerError = url.searchParams.get('error')
  const secret = env('OAUTH_STATE_SECRET')

  if (!secret || !(await verifySignedState(state, secret))) return redirect(null, { error: 'estado_invalido' })

  // Un solo uso: se borra al leerlo.
  const admin = supabaseAdmin()
  const { data: stored } = await admin
    .from('oauth_states')
    .delete()
    .eq('state', state)
    .gt('expires_at', new Date().toISOString())
    .select('user_id, provider, code_verifier, redirect_to')
    .maybeSingle()
  if (!stored) return redirect(null, { error: 'estado_vencido' })
  const provider = stored.provider as IntegrationProvider
  const back = (stored.redirect_to as string | null) ?? '/conexiones'
  if (providerError || !code) return redirect(back, { error: providerError === 'access_denied' ? 'cancelado' : 'proveedor', provider })

  const meta = OAUTH_PROVIDERS[provider]
  if (!meta) return redirect(back, { error: 'proveedor', provider })

  try {
    let tokens: OAuthTokens
    let label: string | null = null
    let scopes: string[] = []
    const settings: Record<string, unknown> = {}

    if (meta.family === 'google') {
      const config = googleConfig()
      if (!config) return redirect(back, { error: 'not_configured', provider })
      tokens = await googleExchangeCode(httpFetch, config, code, (stored.code_verifier as string | null) ?? '')
      label = await googleUserEmail(httpFetch, tokens.access_token)
      scopes = typeof tokens.scope === 'string' ? tokens.scope.split(' ') : [...(GOOGLE_SCOPES[provider as keyof typeof GOOGLE_SCOPES] ?? [])]
      if (provider === 'google_calendar') Object.assign(settings, { calendars: ['primary'], block_all_day: false })
    } else if (meta.family === 'microsoft') {
      const config = microsoftConfig()
      if (!config) return redirect(back, { error: 'not_configured', provider })
      tokens = await microsoftExchangeCode(httpFetch, config, code, (stored.code_verifier as string | null) ?? '')
      const me = await graphMe(httpFetch, tokens.access_token).catch(() => null)
      label = me?.mail ?? me?.userPrincipalName ?? null
      scopes = MICROSOFT_SCOPES
    } else if (meta.family === 'notion') {
      const config = notionConfig()
      if (!config) return redirect(back, { error: 'not_configured', provider })
      const notion = await notionExchangeCode(httpFetch, config, code)
      tokens = notion
      label = typeof notion.workspace_name === 'string' ? notion.workspace_name : null
      // Los webhooks de Notion llegan por espacio de trabajo.
      if (typeof notion.workspace_id === 'string') settings.workspace_id = notion.workspace_id
      // Si compartió una sola base, se elige sola con el mapeo sugerido.
      const databases = await searchDatabases(httpFetch, notion.access_token).catch(() => [])
      if (databases.length === 1) settings.mapping = { database_id: databases[0].id, ...DEFAULT_MAPPING }
    } else {
      const config = todoistConfig()
      if (!config) return redirect(back, { error: 'not_configured', provider })
      tokens = await todoistExchangeCode(httpFetch, config, code)
      scopes = ['data:read_write']
    }

    const { data: integration, error } = await admin
      .from('integrations')
      .upsert(
        {
          user_id: stored.user_id,
          provider,
          status: 'conectada',
          account_label: label ? label.slice(0, 200) : null,
          scopes,
          last_error: null,
          error_count: 0,
          next_retry_at: null,
          ...(Object.keys(settings).length > 0 ? { settings } : {}),
        },
        { onConflict: 'user_id,provider' },
      )
      .select('id, user_id')
      .single()
    if (error || !integration) throw new Error(`integrations: ${error?.message}`)

    await saveTokens(integration as { id: string; user_id: string }, {
      access: tokens.access_token,
      refresh: tokens.refresh_token ?? null,
      expiresIn: typeof tokens.expires_in === 'number' ? tokens.expires_in : null,
    })

    const syncFn = SYNC_FUNCTION[provider]
    if (syncFn) background(invokeFunction(syncFn, { integration_id: integration.id, mode: 'full' }))
    return redirect(back, { ok: provider })
  } catch (error) {
    log('error', 'oauth_callback', { provider, ...errorInfo(error) })
    return redirect(back, { error: 'intercambio', provider })
  }
})
