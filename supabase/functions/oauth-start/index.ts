/**
 * Edge Function `oauth-start` (docs/05 §1): GET ?provider=… con el JWT de la persona.
 * Guarda un state firmado de un solo uso (10 min) con el verificador PKCE y devuelve la URL
 * de consentimiento del proveedor. Sin configuración → { ok:false, error:'not_configured' }.
 */
import { requireUser } from '../_shared/auth.ts'
import type { IntegrationProvider, OAuthStartResponse } from '../_shared/contracts.ts'
import { OAUTH_NOT_CONFIGURED } from '../_shared/contracts.ts'
import { allowedOrigins } from '../_shared/cors.ts'
import { APP_URL, env } from '../_shared/env.ts'
import { HttpError, MESSAGES, fail, handler, json } from '../_shared/errors.ts'
import { googleConfig, microsoftConfig, notionConfig, todoistConfig } from '../_shared/integrations.ts'
import { pkceChallenge } from '../_shared/logic/crypto.ts'
import { OAUTH_PROVIDERS, createCodeVerifier, createSignedState, isOAuthProvider, safeReturnUrl } from '../_shared/logic/oauth.ts'
import { GOOGLE_SCOPES, googleAuthUrl } from '../_shared/providers/google.ts'
import { microsoftAuthUrl } from '../_shared/providers/microsoft.ts'
import { notionAuthUrl } from '../_shared/providers/notion.ts'
import { todoistAuthUrl } from '../_shared/providers/todoist.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'GET' && req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
    const auth = await requireUser(req)
    if (auth.isAnonymous) return fail(req, 403, 'permanent_account_required', MESSAGES.permanent_account)

    const requestUrl = new URL(req.url)
    const provider = requestUrl.searchParams.get('provider')
    // Regresa a la app desde la que se conectó (local o publicada), si su origen está permitido.
    const returnTo = safeReturnUrl(requestUrl.searchParams.get('redirect_to'), APP_URL(), allowedOrigins()) ?? '/conexiones'
    if (!isOAuthProvider(provider)) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
    const p = provider as IntegrationProvider
    const meta = OAUTH_PROVIDERS[p]!
    const stateSecret = env('OAUTH_STATE_SECRET')
    if (!stateSecret || !env('TOKEN_ENCRYPTION_KEY')) return fail(req, 200, OAUTH_NOT_CONFIGURED, MESSAGES.not_configured)

    const state = await createSignedState(stateSecret)
    const verifier = meta.pkce ? createCodeVerifier() : null
    const challenge = verifier ? await pkceChallenge(verifier) : ''

    let url: string | null = null
    if (meta.family === 'google') {
      const config = googleConfig()
      if (config) url = googleAuthUrl(config, GOOGLE_SCOPES[p as keyof typeof GOOGLE_SCOPES], state, challenge)
    } else if (meta.family === 'microsoft') {
      const config = microsoftConfig()
      if (config) url = microsoftAuthUrl(config, state, challenge)
    } else if (meta.family === 'notion') {
      const config = notionConfig()
      if (config) url = notionAuthUrl(config, state)
    } else if (meta.family === 'todoist') {
      const config = todoistConfig()
      if (config) url = todoistAuthUrl(config, state)
    }
    if (!url) return fail(req, 200, OAUTH_NOT_CONFIGURED, MESSAGES.not_configured)

    const { error } = await supabaseAdmin().from('oauth_states').insert({
      state,
      user_id: auth.id,
      provider: p,
      code_verifier: verifier,
      redirect_to: returnTo,
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    })
    if (error) throw new Error(`oauth_states: ${error.message}`)

    const response: OAuthStartResponse = { ok: true, url }
    return json(req, 200, response)
  }),
)
