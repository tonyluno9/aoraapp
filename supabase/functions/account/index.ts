/**
 * Edge Function `account` (docs/08 §8), con el JWT de la persona:
 *  - export: JSON con todas sus filas, sin tokens ni secretos, con README de campos (1 por hora).
 *  - delete: { payload: { confirm: 'BORRAR' } } → revoca tokens con los proveedores, cancela la
 *    suscripción de pago y borra el usuario de Auth (cascada; ai_usage queda anonimizado).
 *  - import_local: sube los datos del modo local (solo columnas permitidas, user_id forzado).
 */
import { requireUser } from '../_shared/auth.ts'
import type { AccountRequest, AccountResponse } from '../_shared/contracts.ts'
import { z } from '../_shared/deps.ts'
import { env } from '../_shared/env.ts'
import { HttpError, MESSAGES, fail, handler, json, readJson } from '../_shared/errors.ts'
import { type IntegrationRow, revokeWithProvider } from '../_shared/integrations.ts'
import { errorInfo, log } from '../_shared/log.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'

/** Límite del cuerpo para import_local (datos locales de una persona). */
const IMPORT_MAX_BYTES = 2 * 1024 * 1024

const Body = z.object({ op: z.enum(['export', 'delete', 'import_local']), payload: z.unknown().optional() })

/** Tablas que se exportan y la columna que las liga a la persona. */
const EXPORT_TABLES: Array<[string, string]> = [
  ['profiles', 'id'],
  ['preferences', 'user_id'],
  ['availability', 'user_id'],
  ['places', 'user_id'],
  ['fixed_blocks', 'user_id'],
  ['transport_modes', 'user_id'],
  ['travel_times', 'user_id'],
  ['resources', 'user_id'],
  ['constraints', 'user_id'],
  ['tasks', 'user_id'],
  ['task_shares', 'owner_id'],
  ['sleep_logs', 'user_id'],
  ['integrations', 'user_id'],
  ['external_links', 'user_id'],
  ['push_subscriptions', 'user_id'],
  ['notifications', 'user_id'],
  ['location_reminders', 'user_id'],
  ['weekly_reviews', 'user_id'],
  ['ai_usage', 'user_id'],
  ['usage_counters', 'user_id'],
  ['ai_blocks', 'user_id'],
]

const README = {
  descripcion: 'Exportación de tus datos de AORA. Cada clave es una tabla con tus filas. No incluye tokens ni contraseñas.',
  tiempos: 'Fechas en UTC (ISO 8601). Minutos del día (start_min, end_min, wake_min…) en tu zona horaria.',
  tablas: {
    profiles: 'Tu perfil: nombre, edad, zona horaria, sueño y plan.',
    tasks: 'Tus tareas, series recurrentes e instancias.',
    places: 'Tus lugares guardados.',
    travel_times: 'Tiempos de traslado calculados entre tus lugares.',
    integrations: 'Tus conexiones (sin tokens).',
    ai_usage: 'Uso de la IA: tokens y costo por llamada (sin el texto que dijiste).',
  },
}

/** Columnas que import_local acepta por tabla. */
const IMPORT_COLUMNS: Record<string, string[]> = {
  places: ['id', 'name', 'kind', 'address', 'lat', 'lng', 'radius_m', 'google_place_id', 'aliases', 'travel_mode', 'travel_min'],
  fixed_blocks: ['id', 'label', 'kind', 'days', 'start_min', 'end_min', 'place_id', 'valid_from', 'valid_until'],
  transport_modes: ['id', 'mode', 'enabled', 'available', 'unavailable_until', 'note', 'rank'],
  resources: ['id', 'name', 'kind', 'place_id', 'concurrency', 'runs_overnight', 'available_windows'],
  constraints: ['id', 'kind', 'resource_id', 'category', 'start_min', 'end_min', 'days', 'valid_from', 'valid_until', 'source', 'source_text'],
  tasks: [
    'id', 'title', 'notes', 'category', 'priority', 'duration_min', 'duration_estimated', 'scheduled_at', 'deadline',
    'preferred_day', 'locked', 'source', 'place_id', 'attendance', 'resource_id', 'setup_min', 'teardown_min', 'parent_id',
    'series_id', 'recurrence', 'occurrence_date', 'is_exception', 'completion_rule', 'reminder_min', 'completed_at', 'goal_id',
  ],
  sleep_logs: ['id', 'night_of', 'slept_at', 'woke_at', 'duration_min', 'quality', 'source'],
  location_reminders: ['id', 'task_id', 'place_id', 'trigger', 'radius_m', 'message', 'active', 'cooldown_min', 'valid_until'],
}
// Orden por dependencias (lugares antes que tareas, etc.).
const IMPORT_ORDER = ['places', 'resources', 'fixed_blocks', 'transport_modes', 'constraints', 'tasks', 'sleep_logs', 'location_reminders']
const IMPORT_LIMITS: Record<string, number> = { tasks: 3000, places: 200, sleep_logs: 800 }
const PROFILE_COLUMNS = ['display_name', 'age', 'timezone', 'occupation', 'sleep_target_min', 'sleep_start_min', 'wake_min', 'sleep_overrides', 'auto_complete_on_arrival', 'location_enabled', 'home_place_id', 'onboarded_at']
const PREFERENCE_COLUMNS = ['theme', 'gap_min', 'focus_block_min', 'break_every_min', 'break_min', 'default_travel_min', 'arrival_buffer_min', 'preferred_windows', 'learned_durations', 'notification_settings', 'ai_enabled', 'ai_weekly_review', 'aura_memory', 'memory_enabled', 'aura_summary', 'goals']
const AVAILABILITY_COLUMNS = ['days', 'start_min', 'end_min']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function pick(row: unknown, columns: string[]): Record<string, unknown> | null {
  if (!row || typeof row !== 'object') return null
  const out: Record<string, unknown> = {}
  for (const column of columns) if (column in (row as Record<string, unknown>)) out[column] = (row as Record<string, unknown>)[column]
  return out
}

async function exportData(userId: string) {
  const admin = supabaseAdmin()
  // 1 exportación por hora.
  const { data: last } = await admin.from('usage_counters').select('updated_at').eq('user_id', userId).eq('action', 'export').eq('period', 'total').maybeSingle()
  if (last?.updated_at && Date.now() - new Date(last.updated_at as string).getTime() < 3_600_000) {
    throw new HttpError(429, 'rate_limited', 'Ya descargaste tus datos hace poco. Intenta en una hora.', { retry_after_s: 3600 })
  }
  await admin
    .from('usage_counters')
    .upsert({ user_id: userId, action: 'export', period: 'total', period_start: '1970-01-01T00:00:00Z', count: 1, updated_at: new Date().toISOString() }, { onConflict: 'user_id,action,period,period_start' })

  const data: Record<string, unknown> = { README, exportado_en: new Date().toISOString() }
  for (const [table, column] of EXPORT_TABLES) {
    const { data: rows, error } = await admin.from(table).select('*').eq(column, userId).limit(20_000)
    if (error) throw new Error(`${table}: ${error.message}`)
    data[table] = rows ?? []
  }
  // Por si acaso: ningún campo de secreto sale.
  for (const rows of Object.values(data)) {
    if (Array.isArray(rows)) for (const row of rows) for (const key of Object.keys(row)) if (/token|secret|password|_enc$|p256dh|^auth$/.test(key)) delete row[key]
  }
  return data
}

async function cancelBilling(profile: { billing_provider?: string | null; billing_subscription_id?: string | null }) {
  const key = env('BILLING_SECRET_KEY')
  if (!key || !profile.billing_subscription_id) return
  if ((profile.billing_provider ?? 'mercadopago') !== 'mercadopago') return
  try {
    await fetch(`https://api.mercadopago.com/preapproval/${encodeURIComponent(profile.billing_subscription_id)}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    })
  } catch (error) {
    log('warn', 'billing_cancel', errorInfo(error))
  }
}

async function deleteAccount(userId: string) {
  const admin = supabaseAdmin()
  const { data: integrations } = await admin.from('integrations').select('*').eq('user_id', userId)
  for (const integration of integrations ?? []) await revokeWithProvider(integration as IntegrationRow)
  const { data: profile } = await admin.from('profiles').select('billing_provider, billing_subscription_id').eq('id', userId).maybeSingle()
  if (profile) await cancelBilling(profile as never)
  const { error } = await admin.auth.admin.deleteUser(userId)
  if (error) throw new Error(`deleteUser: ${error.message}`)
}

async function importLocal(userId: string, payload: unknown) {
  if (!payload || typeof payload !== 'object') throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
  const input = payload as Record<string, unknown>
  const admin = supabaseAdmin()
  const counts: Record<string, number> = {}

  for (const table of IMPORT_ORDER) {
    const rows = input[table]
    if (!Array.isArray(rows) || rows.length === 0) continue
    const limit = IMPORT_LIMITS[table] ?? 500
    const clean = rows
      .slice(0, limit)
      .map((row) => pick(row, IMPORT_COLUMNS[table]))
      .filter((row): row is Record<string, unknown> => row !== null && typeof row.id === 'string' && UUID.test(row.id))
      .map((row): Record<string, unknown> => ({ ...row, user_id: userId }))
    if (clean.length === 0) continue
    // Referencias solo a lugares y recursos propios (el servicio salta RLS).
    if (['tasks', 'fixed_blocks', 'resources', 'location_reminders', 'constraints'].includes(table)) {
      const [{ data: places }, { data: resources }] = await Promise.all([
        admin.from('places').select('id').eq('user_id', userId),
        admin.from('resources').select('id').eq('user_id', userId),
      ])
      const own = new Set([...(places ?? []), ...(resources ?? [])].map((row) => row.id as string))
      for (const row of clean) {
        for (const ref of ['place_id', 'resource_id']) if (typeof row[ref] === 'string' && !own.has(row[ref] as string)) row[ref] = null
      }
    }
    // Las tareas dependen de sí mismas (series, subtareas): primero las raíces.
    const ordered = table === 'tasks' ? [...clean].sort((a, b) => Number(Boolean(a.series_id || a.parent_id)) - Number(Boolean(b.series_id || b.parent_id))) : clean
    for (let i = 0; i < ordered.length; i += 200) {
      const { error } = await admin.from(table).upsert(ordered.slice(i, i + 200), { onConflict: 'id', ignoreDuplicates: true })
      if (error) throw new HttpError(400, 'bad_request', `No pudimos subir ${table}: revisa los datos.`, { table })
    }
    counts[table] = clean.length
  }

  const profile = pick(input.profile, PROFILE_COLUMNS)
  if (profile && Object.keys(profile).length > 0) await admin.from('profiles').update(profile).eq('id', userId)
  const prefs = pick(input.preferences, PREFERENCE_COLUMNS)
  if (prefs && Object.keys(prefs).length > 0) await admin.from('preferences').update(prefs).eq('user_id', userId)
  const availability = pick(input.availability, AVAILABILITY_COLUMNS)
  if (availability && Object.keys(availability).length > 0) await admin.from('availability').update(availability).eq('user_id', userId)
  return { imported: counts }
}

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
    const auth = await requireUser(req)
    const parsed = Body.safeParse(await readJson(req, IMPORT_MAX_BYTES))
    if (!parsed.success) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
    const body = parsed.data as AccountRequest

    if (body.op === 'export') return json(req, 200, { ok: true, data: await exportData(auth.id) } satisfies AccountResponse)
    if (body.op === 'import_local') return json(req, 200, { ok: true, data: await importLocal(auth.id, body.payload) } satisfies AccountResponse)

    const confirm = (body.payload as { confirm?: unknown } | undefined)?.confirm
    if (confirm !== 'BORRAR') return fail(req, 400, 'confirmation_required', 'Para borrar tu cuenta escribe BORRAR.')
    await deleteAccount(auth.id)
    return json(req, 200, { ok: true } satisfies AccountResponse)
  }),
)
