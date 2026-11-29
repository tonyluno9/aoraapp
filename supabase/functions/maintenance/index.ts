/**
 * Edge Function `maintenance` (docs/03 §2, a diario a las 03:00 CDMX), con Bearer CRON_SECRET.
 * { job?: <nombre> } corre solo uno. Trabajos:
 *   recurrences   expandir series 21 días hacia adelante (sin tocar excepciones)
 *   transport     devolver medios cuyo unavailable_until ya pasó
 *   channels      renovar canales de Google y suscripciones de Graph que vencen en < 48 h
 *   plans         regresar a Gratis las pruebas de Pro y los pagos vencidos
 *   rekey         re-cifrar tokens con la llave actual (rotación de TOKEN_ENCRYPTION_KEY)
 *   cleanup       limpiar ai_cache, oauth_states, travel_times vencidos y registros viejos
 */
import { requireCron } from '../_shared/auth.ts'
import { openFromDb, sealForDb } from '../_shared/crypto.ts'
import { z } from '../_shared/deps.ts'
import { envNumber } from '../_shared/env.ts'
import { HttpError, MESSAGES, handler, json, readJson } from '../_shared/errors.ts'
import type { IntegrationRow } from '../_shared/integrations.ts'
import { errorInfo, log } from '../_shared/log.ts'
import { addDays, localDate } from '../_shared/logic/agenda.ts'
import { MAX_BODY_BYTES } from '../_shared/logic/budgets.ts'
import { type RecurrenceRule, expandRecurrence } from '../_shared/logic/recurrence.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'
import { googleCalendarAdapter } from '../_shared/sync/adapters/google.ts'
import { microsoftAdapter } from '../_shared/sync/adapters/microsoft.ts'
import { runIntegration } from '../_shared/sync/handler.ts'

const JOBS = ['recurrences', 'transport', 'channels', 'plans', 'rekey', 'cleanup'] as const
type Job = (typeof JOBS)[number]
const Body = z.object({ job: z.enum(JOBS).optional() })

const DAY = 86_400_000

async function recurrences(now: Date): Promise<number> {
  const admin = supabaseAdmin()
  const { data: series } = await admin
    .from('tasks')
    .select('id, user_id, title, notes, category, priority, duration_min, scheduled_at, preferred_day, created_at, place_id, attendance, resource_id, setup_min, teardown_min, recurrence, completion_rule, reminder_min')
    .not('recurrence', 'is', null)
    .is('deleted_at', null)
    .limit(5000)
  const zones = new Map<string, string>()
  let created = 0
  for (const s of series ?? []) {
    let tz = zones.get(s.user_id as string)
    if (!tz) {
      const { data: profile } = await admin.from('profiles').select('timezone').eq('id', s.user_id).maybeSingle()
      tz = (profile?.timezone as string | undefined) ?? 'America/Mexico_City'
      zones.set(s.user_id as string, tz)
    }
    const rule = s.recurrence as RecurrenceRule
    if (!rule || !['daily', 'weekly', 'monthly'].includes(rule.freq)) continue
    const anchor = s.scheduled_at
      ? localDate(new Date(s.scheduled_at as string), tz)
      : (s.preferred_day as string | null) ?? localDate(new Date(s.created_at as string), tz)
    if (rule.time_min === undefined && s.scheduled_at) {
      const local = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(s.scheduled_at as string))
      const get = (t: string) => Number(local.find((p) => p.type === t)?.value ?? 0)
      rule.time_min = get('hour') * 60 + get('minute')
    }
    const today = localDate(now, tz)
    const occurrences = expandRecurrence(rule, anchor, today, addDays(today, 21), tz)
    if (occurrences.length === 0) continue
    const rows = occurrences.map((occ) => ({
      user_id: s.user_id,
      title: s.title,
      notes: s.notes,
      category: s.category,
      priority: s.priority,
      duration_min: s.duration_min,
      scheduled_at: occ.scheduled_at,
      preferred_day: occ.scheduled_at ? null : occ.occurrence_date,
      place_id: s.place_id,
      attendance: s.attendance,
      resource_id: s.resource_id,
      setup_min: s.setup_min,
      teardown_min: s.teardown_min,
      completion_rule: s.completion_rule,
      reminder_min: s.reminder_min,
      source: 'manual',
      series_id: s.id,
      occurrence_date: occ.occurrence_date,
    }))
    // Las existentes (incluidas las excepciones) no se tocan.
    const { error, count } = await admin
      .from('tasks')
      .upsert(rows, { onConflict: 'series_id,occurrence_date', ignoreDuplicates: true, count: 'exact' })
    if (error) log('warn', 'expand_series', { message: error.message })
    else created += count ?? 0
  }
  return created
}

async function transport(now: Date): Promise<number> {
  const { count } = await supabaseAdmin()
    .from('transport_modes')
    .update({ available: true, unavailable_until: null }, { count: 'exact' })
    .eq('available', false)
    .lt('unavailable_until', now.toISOString())
  return count ?? 0
}

async function channels(now: Date): Promise<number> {
  const admin = supabaseAdmin()
  const soon = new Date(now.getTime() + 2 * DAY).toISOString()
  const { data: tokens } = await admin.from('integration_tokens').select('integration_id, watch').not('watch', 'is', null).lt('watch->>expires_at', soon).limit(500)
  const ids = (tokens ?? []).map((t) => t.integration_id as string)
  if (ids.length === 0) return 0
  const { data: integrations } = await admin.from('integrations').select('*').in('id', ids).eq('status', 'conectada')
  let renewed = 0
  for (const integration of (integrations ?? []) as IntegrationRow[]) {
    const adapter = integration.provider === 'google_calendar' ? googleCalendarAdapter : integration.provider === 'microsoft' ? microsoftAdapter : null
    if (!adapter) continue
    await runIntegration(adapter, integration, 'incremental')
    renewed++
  }
  return renewed
}

async function plans(now: Date): Promise<number> {
  const admin = supabaseAdmin()
  // Prueba de 14 días sin cliente de pago.
  const { count: trials } = await admin
    .from('profiles')
    .update({ plan_id: 'gratis', plan_renews_at: null }, { count: 'exact' })
    .eq('plan_id', 'pro')
    .is('billing_subscription_id', null)
    .lt('plan_renews_at', now.toISOString())
  // Pago vencido (el webhook ya da 3 días de gracia en plan_renews_at).
  const { count: lapsed } = await admin
    .from('profiles')
    .update({ plan_id: 'gratis' }, { count: 'exact' })
    .eq('plan_id', 'pro')
    .not('billing_subscription_id', 'is', null)
    .lt('plan_renews_at', now.toISOString())
  return (trials ?? 0) + (lapsed ?? 0)
}

async function rekey(): Promise<number> {
  const admin = supabaseAdmin()
  const current = envNumber('TOKEN_ENCRYPTION_KEY_VERSION', 1)
  const { data: rows } = await admin.from('integration_tokens').select('integration_id, access_token_enc, refresh_token_enc').lt('key_version', current).limit(200)
  let done = 0
  for (const row of rows ?? []) {
    try {
      const id = row.integration_id as string
      const access = await openFromDb(row.access_token_enc as string | null, id)
      const refresh = await openFromDb(row.refresh_token_enc as string | null, id)
      await admin
        .from('integration_tokens')
        .update({
          access_token_enc: access ? await sealForDb(access.plain, id) : null,
          refresh_token_enc: refresh ? await sealForDb(refresh.plain, id) : null,
          key_version: current,
        })
        .eq('integration_id', id)
      done++
    } catch (error) {
      log('warn', 'rekey', errorInfo(error))
    }
  }
  return done
}

async function cleanup(now: Date): Promise<Record<string, number>> {
  const admin = supabaseAdmin()
  const iso = (ms: number) => new Date(now.getTime() - ms).toISOString()
  const results: Record<string, number> = {}
  const run = async (name: string, query: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const { count, error } = await query
    if (error) log('warn', 'cleanup', { name, message: error.message })
    results[name] = count ?? 0
  }
  await run('ai_cache', admin.from('ai_cache').delete({ count: 'exact' }).lt('expires_at', now.toISOString()))
  await run('oauth_states', admin.from('oauth_states').delete({ count: 'exact' }).lt('expires_at', now.toISOString()))
  await run('travel_times', admin.from('travel_times').delete({ count: 'exact' }).lt('expires_at', now.toISOString()))
  await run('webhook_events', admin.from('webhook_events').delete({ count: 'exact' }).lt('received_at', iso(7 * DAY)))
  await run('ai_strikes', admin.from('ai_strikes').delete({ count: 'exact' }).lt('created_at', iso(31 * DAY)))
  await run('usage_minuto', admin.from('usage_counters').delete({ count: 'exact' }).eq('period', 'minuto').lt('period_start', iso(DAY)))
  await run('notifications', admin.from('notifications').delete({ count: 'exact' }).or(`sent_at.lt.${iso(30 * DAY)},canceled_at.lt.${iso(30 * DAY)}`))
  await run('constraints', admin.from('constraints').delete({ count: 'exact' }).lt('valid_until', iso(7 * DAY)))
  await run('sync_queue', admin.from('sync_queue').delete({ count: 'exact' }).gte('attempts', 8).lt('enqueued_at', iso(7 * DAY)))
  // Borrado lógico de tareas: se purga a los 30 días (docs/03 §4.1).
  await run('tasks', admin.from('tasks').delete({ count: 'exact' }).lt('deleted_at', iso(30 * DAY)))
  // Uso de IA: 24 meses (docs/08 §1).
  await run('ai_usage', admin.from('ai_usage').delete({ count: 'exact' }).lt('created_at', iso(730 * DAY)))
  // Registros de sueño: 12 meses.
  await run('sleep_logs', admin.from('sleep_logs').delete({ count: 'exact' }).lt('night_of', iso(365 * DAY).slice(0, 10)))
  return results
}

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
    requireCron(req)
    const parsed = Body.safeParse(await readJson(req, MAX_BODY_BYTES))
    if (!parsed.success) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
    const now = new Date()
    const jobs: Job[] = parsed.data.job ? [parsed.data.job] : [...JOBS]
    const report: Record<string, unknown> = {}
    for (const job of jobs) {
      try {
        if (job === 'recurrences') report.recurrences = await recurrences(now)
        else if (job === 'transport') report.transport = await transport(now)
        else if (job === 'channels') report.channels = await channels(now)
        else if (job === 'plans') report.plans = await plans(now)
        else if (job === 'rekey') report.rekey = await rekey()
        else report.cleanup = await cleanup(now)
      } catch (error) {
        log('error', 'maintenance_job', { job, ...errorInfo(error) })
        report[job] = 'error'
      }
    }
    return json(req, 200, { ok: true, ...report })
  }),
)
