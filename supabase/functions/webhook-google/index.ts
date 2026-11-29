/**
 * Edge Function `webhook-google` (docs/05 §2.2, verify_jwt = false): notificaciones de
 * events.watch. Se valida X-Goog-Channel-Token contra GOOGLE_WEBHOOK_TOKEN, se ubica la
 * integración por el id del canal y se sincroniza en segundo plano. Responde 200 rápido.
 */
import { env } from '../_shared/env.ts'
import type { IntegrationRow } from '../_shared/integrations.ts'
import { verifyGoogleChannelToken } from '../_shared/logic/webhooks.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'
import { googleCalendarAdapter } from '../_shared/sync/adapters/google.ts'
import { firstTime, ok, syncLater } from '../_shared/webhooks.ts'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return ok(405)
  const channelId = req.headers.get('x-goog-channel-id')
  const state = req.headers.get('x-goog-resource-state')
  if (!verifyGoogleChannelToken(req.headers.get('x-goog-channel-token'), env('GOOGLE_WEBHOOK_TOKEN') ?? '') || !channelId) {
    return ok(401)
  }
  // 'sync' llega al crear el canal: no hay cambios todavía.
  if (state === 'sync') return ok()
  const messageNumber = req.headers.get('x-goog-message-number')
  if (!(await firstTime('google', messageNumber ? `${channelId}:${messageNumber}` : null))) return ok()

  const admin = supabaseAdmin()
  const { data: tokens } = await admin.from('integration_tokens').select('integration_id').eq('watch->>id', channelId).limit(1)
  const integrationId = tokens?.[0]?.integration_id as string | undefined
  if (!integrationId) return ok()
  const { data: integration } = await admin.from('integrations').select('*').eq('id', integrationId).maybeSingle()
  if (integration) syncLater(googleCalendarAdapter, [integration as IntegrationRow])
  return ok()
})
