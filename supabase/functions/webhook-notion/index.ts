/**
 * Edge Function `webhook-notion` (docs/05 §4, verify_jwt = false): webhooks de integración.
 *  - Verificación inicial: Notion manda { verification_token }. Mientras NOTION_WEBHOOK_SECRET
 *    esté vacío, el token se escribe UNA vez en los logs de la función para copiarlo a ese secreto
 *    (docs/10 §8); después se ignora.
 *  - Eventos: X-Notion-Signature = sha256=HMAC(cuerpo, NOTION_WEBHOOK_SECRET). Se ubican las
 *    integraciones por workspace_id y se sincronizan en segundo plano.
 */
import { env } from '../_shared/env.ts'
import type { IntegrationRow } from '../_shared/integrations.ts'
import { verifyNotionSignature } from '../_shared/logic/webhooks.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'
import { notionAdapter } from '../_shared/sync/adapters/notion.ts'
import { firstTime, ok, syncLater } from '../_shared/webhooks.ts'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return ok(405)
  const text = await req.text()
  if (text.length > 64 * 1024) return ok(413)
  let body: { verification_token?: string; id?: string; type?: string; workspace_id?: string } = {}
  try {
    body = JSON.parse(text)
  } catch {
    return ok(400)
  }

  const secret = env('NOTION_WEBHOOK_SECRET')
  if (body.verification_token) {
    if (!secret) {
      // Única vez que se necesita: copiar este valor a NOTION_WEBHOOK_SECRET y verificar en Notion.
      console.log(JSON.stringify({ level: 'warn', event: 'notion_verification_token', verification_token: body.verification_token }))
    }
    return ok()
  }
  if (!secret || !(await verifyNotionSignature(text, req.headers.get('x-notion-signature'), secret))) return ok(401)
  if (!(await firstTime('notion', body.id ?? null))) return ok()
  if (!body.workspace_id) return ok()

  const { data: integrations } = await supabaseAdmin()
    .from('integrations')
    .select('*')
    .eq('provider', 'notion')
    .eq('settings->>workspace_id', body.workspace_id)
    .limit(50)
  syncLater(notionAdapter, (integrations ?? []) as IntegrationRow[])
  return ok()
})
