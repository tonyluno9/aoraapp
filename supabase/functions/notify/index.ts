/**
 * Edge Function `notify` (docs/03 §7.6, docs/05 §9, docs/06 §6). La llama pg_cron cada minuto
 * con Bearer CRON_SECRET.
 *  1. "Sal ahora" con tráfico (coche/moto, Pro con cuota travel_traffic, con llave de Maps):
 *     45 min antes pide una ruta TRAFFIC_AWARE; si cambió más de 5 min, ajusta send_at y el texto.
 *  2. Reserva los avisos que tocan (claim_due_notifications, skip locked) y los manda por Web Push
 *     con VAPID (jsr:@negrel/webpush): TTL 600 y urgencia alta para "sal ahora", Topic por tarea.
 *  3. 404/410 → borra la suscripción; otros errores → failures + 1 (se borra a las 5).
 * Sin VAPID_* responde ok sin enviar: la app usa notificaciones locales.
 */
import { requireCron } from '../_shared/auth.ts'
import { webpush } from '../_shared/deps.ts'
import { env } from '../_shared/env.ts'
import { HttpError, MESSAGES, handler, json } from '../_shared/errors.ts'
import { errorInfo, log } from '../_shared/log.ts'
import {
  ROUTE_MATRIX_FIELD_MASK,
  ROUTE_MATRIX_URL,
  buildRouteMatrixRequest,
  chunkPairs,
  isTravelMode,
  parseRouteMatrix,
} from '../_shared/logic/travelRules.ts'
import { type PushPayload, pushOptionsFor, pushTopic, vapidKeysToJwk } from '../_shared/logic/vapid.ts'
import { consumeQuota } from '../_shared/quota.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'

interface NotificationRow {
  id: string
  user_id: string
  task_id: string | null
  kind: string
  send_at: string
  payload: {
    title: string
    body?: string
    url?: string
    mode?: string
    origin_place_id?: string
    destination_place_id?: string
    travel_min?: number
    [key: string]: unknown
  }
  dedupe_key: string
  traffic_checked_at: string | null
}

// deno-lint-ignore no-explicit-any
let appServer: any = null

async function server() {
  if (appServer) return appServer
  const publicKey = env('VAPID_PUBLIC_KEY')
  const privateKey = env('VAPID_PRIVATE_KEY')
  const subject = env('VAPID_SUBJECT')
  if (!publicKey || !privateKey || !subject) return null
  const vapidKeys = await webpush.importVapidKeys(vapidKeysToJwk(publicKey, privateKey), { extractable: false })
  appServer = await webpush.ApplicationServer.new({ contactInformation: subject, vapidKeys })
  return appServer
}

const URGENCY = { high: webpush.Urgency.High, normal: webpush.Urgency.Normal, low: webpush.Urgency.Low } as const

/** Ajusta los "sal ahora" en coche o moto que salen en ~45 min con el tráfico real. */
async function adjustForTraffic(now: Date): Promise<number> {
  const apiKey = env('GOOGLE_MAPS_API_KEY')
  if (!apiKey) return 0
  const admin = supabaseAdmin()
  const { data } = await admin
    .from('notifications')
    .select('id, user_id, task_id, kind, send_at, payload, dedupe_key, traffic_checked_at')
    .eq('kind', 'sal_ahora')
    .is('sent_at', null)
    .is('canceled_at', null)
    .is('traffic_checked_at', null)
    .gte('send_at', new Date(now.getTime() + 40 * 60_000).toISOString())
    .lte('send_at', new Date(now.getTime() + 50 * 60_000).toISOString())
    .limit(50)
  let adjusted = 0
  for (const row of (data ?? []) as NotificationRow[]) {
    const mode = row.payload.mode
    await admin.from('notifications').update({ traffic_checked_at: now.toISOString() }).eq('id', row.id)
    if (!isTravelMode(mode) || (mode !== 'coche' && mode !== 'moto')) continue
    if (!row.payload.origin_place_id || !row.payload.destination_place_id || typeof row.payload.travel_min !== 'number') continue
    const decision = await consumeQuota(row.user_id, 'travel_traffic')
    if (!decision.ok) continue
    const { data: places } = await admin
      .from('places')
      .select('id, lat, lng, name')
      .eq('user_id', row.user_id)
      .in('id', [row.payload.origin_place_id, row.payload.destination_place_id])
    const from = places?.find((p) => p.id === row.payload.origin_place_id)
    const to = places?.find((p) => p.id === row.payload.destination_place_id)
    if (typeof from?.lat !== 'number' || typeof to?.lat !== 'number') continue
    try {
      const block = chunkPairs([{ from: from as never, to: to as never }], 100)[0]
      const response = await fetch(ROUTE_MATRIX_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': ROUTE_MATRIX_FIELD_MASK },
        body: JSON.stringify(buildRouteMatrixRequest(block, mode, row.send_at)),
      })
      if (!response.ok) continue
      const [route] = parseRouteMatrix(await response.text(), block)
      if (!route) continue
      const delta = route.duration_min - row.payload.travel_min
      if (Math.abs(delta) <= 5) continue
      const sendAt = new Date(new Date(row.send_at).getTime() - delta * 60_000)
      const body = `${route.duration_min} min en ${mode === 'coche' ? 'coche' : 'moto'} con el tráfico de ahora.`
      await admin
        .from('notifications')
        .update({ send_at: sendAt.toISOString(), payload: { ...row.payload, travel_min: route.duration_min, body } })
        .eq('id', row.id)
      // El "sal pronto" de la misma tarea se mueve igual.
      if (row.task_id) {
        const { data: soon } = await admin
          .from('notifications')
          .select('id, send_at')
          .eq('user_id', row.user_id)
          .eq('dedupe_key', `${row.task_id}:sal_pronto`)
          .is('sent_at', null)
          .maybeSingle()
        if (soon) {
          await admin.from('notifications').update({ send_at: new Date(new Date(soon.send_at as string).getTime() - delta * 60_000).toISOString() }).eq('id', soon.id)
        }
      }
      adjusted++
    } catch (error) {
      log('warn', 'traffic_adjust', errorInfo(error))
    }
  }
  return adjusted
}

/** "Recuerda: la toalla" de los recordatorios en_ruta del destino (docs/06 §6). */
async function enRouteNote(userId: string, placeId: string | undefined): Promise<string> {
  if (!placeId) return ''
  const { data } = await supabaseAdmin()
    .from('location_reminders')
    .select('message')
    .eq('user_id', userId)
    .eq('place_id', placeId)
    .eq('trigger', 'en_ruta')
    .eq('active', true)
    .limit(3)
  const notes = (data ?? []).map((r) => r.message as string).filter(Boolean)
  return notes.length > 0 ? ` Recuerda: ${notes.join(', ')}.` : ''
}

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
    requireCron(req)
    const now = new Date()
    const adjusted = await adjustForTraffic(now).catch((error) => {
      log('warn', 'traffic_pass', errorInfo(error))
      return 0
    })

    const app = await server()
    if (!app) return json(req, 200, { ok: true, sent: 0, failed: 0, adjusted, skipped: 'sin_vapid' })

    const admin = supabaseAdmin()
    const { data: due, error } = await admin.rpc('claim_due_notifications', { p_limit: 500 })
    if (error) throw new Error(`claim_due_notifications: ${error.message}`)
    const rows = (due ?? []) as NotificationRow[]
    if (rows.length === 0) return json(req, 200, { ok: true, sent: 0, failed: 0, adjusted })

    const userIds = Array.from(new Set(rows.map((row) => row.user_id)))
    const { data: subs } = await admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth, failures').in('user_id', userIds)
    const byUser = new Map<string, Array<{ id: string; endpoint: string; p256dh: string; auth: string; failures: number }>>()
    for (const sub of subs ?? []) {
      const list = byUser.get(sub.user_id as string) ?? []
      list.push(sub as never)
      byUser.set(sub.user_id as string, list)
    }

    let sent = 0
    let failed = 0
    for (const row of rows) {
      const targets = byUser.get(row.user_id) ?? []
      if (targets.length === 0) {
        // Sin dispositivos: se da por enviada para no reintentar sin fin.
        await admin.from('notifications').update({ sent_at: now.toISOString() }).eq('id', row.id)
        continue
      }
      const note = row.kind === 'sal_ahora' ? await enRouteNote(row.user_id, row.payload.destination_place_id) : ''
      const payload: PushPayload = {
        title: String(row.payload.title).slice(0, 120),
        body: `${row.payload.body ?? ''}${note}`.slice(0, 300) || undefined,
        url: typeof row.payload.url === 'string' && row.payload.url.startsWith('/') ? row.payload.url : '/',
        tag: row.dedupe_key,
        kind: row.kind,
        task_id: row.task_id,
        // Los avisos de Aura traen sus botones ("Ya lo hice" / "Reacomódala"); los demás, los de siempre.
        actions: Array.isArray(row.payload.actions)
          ? (row.payload.actions as Array<{ action: string; title: string }>).slice(0, 2)
          : row.task_id
            ? [{ action: 'hecho', title: 'Hecho' }, { action: 'posponer', title: '+15 min' }]
            : undefined,
      }
      const options = pushOptionsFor(row.kind)
      let delivered = false
      for (const sub of targets) {
        try {
          const subscriber = app.subscribe({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } })
          await subscriber.pushTextMessage(JSON.stringify(payload), { ttl: options.ttl, urgency: URGENCY[options.urgency], topic: pushTopic(row.dedupe_key) })
          delivered = true
          await admin.from('push_subscriptions').update({ failures: 0, last_used_at: now.toISOString() }).eq('id', sub.id)
        } catch (error) {
          const status = (error as { response?: Response })?.response?.status
          const gone = typeof (error as { isGone?: () => boolean })?.isGone === 'function' ? (error as { isGone: () => boolean }).isGone() : false
          if (gone || status === 404 || status === 410) {
            await admin.from('push_subscriptions').delete().eq('id', sub.id)
          } else if ((sub.failures ?? 0) + 1 >= 5) {
            await admin.from('push_subscriptions').delete().eq('id', sub.id)
          } else {
            await admin.from('push_subscriptions').update({ failures: (sub.failures ?? 0) + 1 }).eq('id', sub.id)
          }
          log('warn', 'push_failed', { status: status ?? null })
        }
      }
      if (delivered) {
        sent++
        await admin.from('notifications').update({ sent_at: now.toISOString() }).eq('id', row.id)
      } else failed++
    }
    return json(req, 200, { ok: true, sent, failed, adjusted })
  }),
)
