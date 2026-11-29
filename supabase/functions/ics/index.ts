/**
 * Edge Function `ics` (docs/05 §6.1, verify_jwt = false).
 *  - GET /functions/v1/ics/<token>.ics → feed text/calendar de la persona (−14 a +60 días),
 *    sin notas ni lugares. Se busca por sha256(token); ETag y 304 Not Modified.
 *  - POST con JWT { op: 'create' | 'rotate' | 'revoke' } → crea, cambia o quita el enlace.
 *    El token (256 bits) solo se muestra al crearlo; en la base queda su hash.
 */
import { requireUser } from '../_shared/auth.ts'
import type { IcsFeedRequest, IcsFeedResponse } from '../_shared/contracts.ts'
import { z } from '../_shared/deps.ts'
import { functionsBaseUrl } from '../_shared/env.ts'
import { HttpError, MESSAGES, fail, handler, json, readJson } from '../_shared/errors.ts'
import { randomToken, sha256Hex, timingSafeEqual } from '../_shared/logic/crypto.ts'
import { MAX_BODY_BYTES } from '../_shared/logic/budgets.ts'
import { buildFeed } from '../_shared/providers/ics.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'

const Body = z.object({ op: z.enum(['create', 'rotate', 'revoke']) })

async function serveFeed(req: Request, token: string): Promise<Response> {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return new Response('Not found', { status: 404 })
  const hash = await sha256Hex(token)
  const admin = supabaseAdmin()
  const { data: row } = await admin.from('integration_tokens').select('integration_id, user_id, feed_token_hash').eq('feed_token_hash', hash).maybeSingle()
  if (!row?.feed_token_hash || !timingSafeEqual(row.feed_token_hash as string, hash)) return new Response('Not found', { status: 404 })

  const now = new Date()
  const [{ data: profile }, { data: tasks }] = await Promise.all([
    admin.from('profiles').select('timezone').eq('id', row.user_id).maybeSingle(),
    admin
      .from('tasks')
      .select('id, title, scheduled_at, duration_min, version, updated_at, completed_at')
      .eq('user_id', row.user_id)
      .is('deleted_at', null)
      .not('scheduled_at', 'is', null)
      .gte('scheduled_at', new Date(now.getTime() - 14 * 86_400_000).toISOString())
      .lte('scheduled_at', new Date(now.getTime() + 60 * 86_400_000).toISOString())
      .order('scheduled_at', { ascending: true })
      .limit(2000),
  ])
  const body = buildFeed((tasks ?? []) as never, { timeZone: (profile?.timezone as string | undefined) ?? 'America/Mexico_City', now })
  const etag = `"${(await sha256Hex(body)).slice(0, 32)}"`
  const headers = {
    'Content-Type': 'text/calendar; charset=utf-8',
    'Cache-Control': 'private, max-age=300',
    ETag: etag,
    'Content-Disposition': 'inline; filename="aoraa.ics"',
  }
  if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers })
  if (req.method === 'HEAD') return new Response(null, { status: 200, headers })
  await admin.from('integrations').update({ last_synced_at: now.toISOString() }).eq('id', row.integration_id)
  return new Response(body, { status: 200, headers })
}

Deno.serve(
  handler(async (req) => {
    const url = new URL(req.url)
    const last = url.pathname.split('/').filter(Boolean).pop() ?? ''
    if ((req.method === 'GET' || req.method === 'HEAD') && last.endsWith('.ics')) return serveFeed(req, last.slice(0, -4))
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)

    const auth = await requireUser(req)
    if (auth.isAnonymous) return fail(req, 403, 'permanent_account_required', MESSAGES.permanent_account)
    const parsed = Body.safeParse(await readJson(req, MAX_BODY_BYTES))
    if (!parsed.success) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
    const { op } = parsed.data as IcsFeedRequest
    const admin = supabaseAdmin()

    if (op === 'revoke') {
      await admin.from('integrations').delete().eq('user_id', auth.id).eq('provider', 'apple_ics')
      return json(req, 200, { ok: true, url: null, webcal: null } satisfies IcsFeedResponse)
    }

    const { data: integration, error } = await admin
      .from('integrations')
      .upsert(
        { user_id: auth.id, provider: 'apple_ics', status: 'conectada', account_label: 'Feed de calendario', last_error: null },
        { onConflict: 'user_id,provider' },
      )
      .select('id')
      .single()
    if (error || !integration) throw new Error(`integrations: ${error?.message}`)

    const token = randomToken(32)
    const { error: tokenError } = await admin
      .from('integration_tokens')
      .upsert({ integration_id: integration.id, user_id: auth.id, feed_token_hash: await sha256Hex(token) }, { onConflict: 'integration_id' })
    if (tokenError) throw new Error(`integration_tokens: ${tokenError.message}`)

    const feedUrl = `${functionsBaseUrl()}/ics/${token}.ics`
    return json(req, 200, { ok: true, url: feedUrl, webcal: feedUrl.replace(/^https?:\/\//, 'webcal://') } satisfies IcsFeedResponse)
  }),
)
