/**
 * Edge Function `webhook-todoist` (docs/05 §5, verify_jwt = false). Firma:
 * X-Todoist-Hmac-SHA256 = base64(HMAC-SHA256(cuerpo, TODOIST_CLIENT_SECRET)). Se ubica la
 * integración por el user_id de Todoist (lo guarda la primera sincronización) y se sincroniza
 * en segundo plano. Idempotencia por X-Todoist-Delivery-ID.
 */
import { env } from '../_shared/env.ts'
import type { IntegrationRow } from '../_shared/integrations.ts'
import { verifyTodoistSignature } from '../_shared/logic/webhooks.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'
import { todoistAdapter } from '../_shared/sync/adapters/todoist.ts'
import { firstTime, ok, syncLater } from '../_shared/webhooks.ts'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return ok(405)
  const text = await req.text()
  if (text.length > 64 * 1024) return ok(413)
  const secret = env('TODOIST_CLIENT_SECRET') ?? ''
  if (!(await verifyTodoistSignature(text, req.headers.get('x-todoist-hmac-sha256'), secret))) return ok(401)
  if (!(await firstTime('todoist', req.headers.get('x-todoist-delivery-id')))) return ok()

  let body: { user_id?: string | number } = {}
  try {
    body = JSON.parse(text)
  } catch {
    return ok(400)
  }
  if (body.user_id === undefined) return ok()
  const { data: integrations } = await supabaseAdmin()
    .from('integrations')
    .select('*')
    .eq('provider', 'todoist')
    .eq('settings->>todoist_user_id', String(body.user_id))
    .limit(5)
  syncLater(todoistAdapter, (integrations ?? []) as IntegrationRow[])
  return ok()
})
