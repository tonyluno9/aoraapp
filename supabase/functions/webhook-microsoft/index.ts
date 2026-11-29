/**
 * Edge Function `webhook-microsoft` (docs/05 §3, verify_jwt = false): notificaciones de
 * Microsoft Graph. Al crear la suscripción, Graph manda ?validationToken= y hay que responder
 * 200 text/plain con el token en menos de 10 s. Cada notificación trae clientState, que debe
 * ser MICROSOFT_WEBHOOK_CLIENT_STATE. Responde 202 y sincroniza en segundo plano.
 */
import { env } from '../_shared/env.ts'
import type { IntegrationRow } from '../_shared/integrations.ts'
import { verifyGraphClientState } from '../_shared/logic/webhooks.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'
import { microsoftAdapter } from '../_shared/sync/adapters/microsoft.ts'
import { ok, syncLater } from '../_shared/webhooks.ts'

Deno.serve(async (req) => {
  const validationToken = new URL(req.url).searchParams.get('validationToken')
  if (validationToken) {
    // Se devuelve tal cual, como texto (Graph lo exige así).
    return new Response(validationToken.slice(0, 1024), { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  if (req.method !== 'POST') return ok(405)

  const expected = env('MICROSOFT_WEBHOOK_CLIENT_STATE') ?? ''
  let body: { value?: Array<{ subscriptionId?: string; clientState?: string }> } = {}
  try {
    const text = await req.text()
    if (text.length > 64 * 1024) return ok(413)
    body = JSON.parse(text)
  } catch {
    return ok(400)
  }
  const subscriptions = (body.value ?? [])
    .filter((note) => verifyGraphClientState(note.clientState, expected))
    .map((note) => note.subscriptionId)
    .filter((id): id is string => typeof id === 'string')
  if (subscriptions.length === 0) return ok(202)

  const admin = supabaseAdmin()
  const { data: tokens } = await admin
    .from('integration_tokens')
    .select('integration_id')
    .in('watch->>id', Array.from(new Set(subscriptions)).slice(0, 50))
  const ids = (tokens ?? []).map((t) => t.integration_id as string)
  if (ids.length > 0) {
    const { data: integrations } = await admin.from('integrations').select('*').in('id', ids)
    syncLater(microsoftAdapter, (integrations ?? []) as IntegrationRow[])
  }
  return ok(202)
})
