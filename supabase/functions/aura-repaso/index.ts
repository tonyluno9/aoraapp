/**
 * Edge Function `aura-repaso` (docs/17 §3.2), con Bearer CRON_SECRET. El repaso nocturno de Aura,
 * como el análisis nocturno de Muse pero visible y con tope: para cada persona con actividad en
 * las últimas 24 h que deja aprender a Aura, Haiku revisa lo que sabe de ella, el resumen de la
 * plática y sus tareas de dos semanas, y ordena la memoria (junta repetidas, corrige) y anota lo
 * que nota (patrones, metas). Lo que anota se marca "notado" y se ve y borra en Ajustes.
 *
 * Corre cada 20 min de 2:00 a 5:40 (Ciudad de México), hasta 40 personas por vuelta, una vez por
 * persona por noche (`preferences.aura_reviewed_at`). Cuenta en la bolsa diaria de Aura.
 */
import { anthropic, anthropicConfigured, defaultModel, logUsage } from '../_shared/anthropic.ts'
import { requireCron } from '../_shared/auth.ts'
import { zodOutputFormat } from '../_shared/deps.ts'
import { HttpError, MESSAGES, handler, json } from '../_shared/errors.ts'
import { errorInfo, log } from '../_shared/log.ts'
import { costUsd } from '../_shared/logic/cost.ts'
import { escapeTags, normalizeText } from '../_shared/logic/text.ts'
import { AURA_NIGHTLY_SYSTEM } from '../_shared/prompts/aura_nightly.ts'
import { consumeQuota, recordAiCost, refundQuota } from '../_shared/quota.ts'
import { AuraNightlyOutput } from '../_shared/schemas/others.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'
import type { AuraMemoryChanges } from '../_shared/contracts.ts'

const PER_RUN = 40
const RUN_BUDGET_MS = 110_000
const MAX_MEMORIES = 40
const KINDS = new Set(['preferencia', 'persona', 'lugar', 'proyecto', 'rutina', 'patron', 'meta', 'otro'])

interface Memory {
  id: string
  text: string
  kind: string
  createdAt: string
  updatedAt: string
  source?: 'dicho' | 'notado'
}

const tag = (name: string, body: string) => `<${name}>\n${body}\n</${name}>`
const clean = (text: string, max: number) => escapeTags(normalizeText(text)).slice(0, max)

function fold(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Lo mismo que `applyMemoryChanges` de la app (src/lib/memory.ts), del lado del servidor. */
export function applyChanges(memories: Memory[], changes: AuraMemoryChanges, now: Date): { memories: Memory[]; changed: number } {
  const at = now.toISOString()
  const list = memories.map((memory) => ({ ...memory }))
  const byRef = (ref: string) => {
    const index = Number(/^n(\d+)$/.exec(ref.trim())?.[1]) - 1
    return index >= 0 && index < list.length ? list[index] : undefined
  }
  const removeIds = new Set(changes.remove.slice(0, 8).map(byRef).filter((m): m is Memory => Boolean(m)).map((m) => m.id))
  let changed = removeIds.size
  for (const change of changes.update.slice(0, 5)) {
    const target = byRef(change.id)
    const text = change.text.replace(/\s+/g, ' ').trim().slice(0, 140)
    if (!target || text.length < 3 || removeIds.has(target.id) || /https?:\/\//i.test(text)) continue
    target.text = text
    target.updatedAt = at
    changed++
  }
  let next = list.filter((memory) => !removeIds.has(memory.id))
  for (const item of changes.add.slice(0, 3)) {
    const text = item.text.replace(/\s+/g, ' ').trim().slice(0, 140)
    if (text.length < 3 || /https?:\/\//i.test(text) || next.some((memory) => fold(memory.text) === fold(text))) continue
    next.push({
      id: `mem-${now.getTime().toString(36)}-${crypto.randomUUID().slice(0, 6)}`,
      text: text.charAt(0).toLocaleUpperCase('es-MX') + text.slice(1),
      kind: KINDS.has(item.kind) ? item.kind : 'otro',
      createdAt: at,
      updatedAt: at,
      source: 'notado',
    })
    changed++
  }
  if (next.length > MAX_MEMORIES) {
    const keep = new Set([...next].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, MAX_MEMORIES).map((m) => m.id))
    next = next.filter((memory) => keep.has(memory.id))
  }
  return { memories: next, changed }
}

function taskLine(row: Record<string, unknown>, now: Date, timeZone: string): string {
  const at = new Date(row.scheduled_at as string)
  const when = new Intl.DateTimeFormat('es-MX', { timeZone, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(at)
  const done = row.completed_at ? 'hecha' : at.getTime() < now.getTime() ? 'no hecha' : 'por venir'
  return `${when} · ${row.duration_min} min · ${clean(String(row.title), 80)} (${row.category}) · ${done}`
}

async function reviewOne(userId: string, prefs: Record<string, unknown>, timeZone: string, now: Date): Promise<'ok' | 'skip' | 'error'> {
  const admin = supabaseAdmin()
  const memories = (Array.isArray(prefs.aura_memory) ? prefs.aura_memory : []) as Memory[]
  const summary = (prefs.aura_summary as { text?: string } | null)?.text ?? ''
  const { data: tasks } = await admin
    .from('tasks')
    .select('title, category, duration_min, scheduled_at, completed_at')
    .eq('user_id', userId)
    .is('deleted_at', null)
    .not('scheduled_at', 'is', null)
    .gte('scheduled_at', new Date(now.getTime() - 14 * 86_400_000).toISOString())
    .lte('scheduled_at', new Date(now.getTime() + 7 * 86_400_000).toISOString())
    .order('scheduled_at', { ascending: true })
    .limit(200)
  if (!tasks?.length && !summary && !memories.length) return 'skip'

  const learned = Object.values((prefs.learned_durations ?? {}) as Record<string, { label: string; ratio: number; samples: number }>)
    .filter((entry) => entry && entry.samples >= 3)
    .slice(0, 10)
    .map((entry) => `${clean(entry.label, 40)}: ${Number(entry.ratio).toFixed(1)}x lo planeado (${entry.samples} veces)`)
  const content = [
    tag('memoria', memories.slice(0, MAX_MEMORIES).map((m, i) => `n${i + 1} [${m.kind}] ${clean(m.text, 140)}`).join('\n') || '(nada aún)'),
    tag('resumen', clean(summary, 700) || '(sin plática reciente)'),
    tag('tareas', (tasks ?? []).map((row) => taskLine(row, now, timeZone)).join('\n') || '(sin tareas)'),
    tag('tiempos', learned.join('\n') || '(nada medido aún)'),
    tag(
      'metas',
      ((Array.isArray(prefs.goals) ? prefs.goals : []) as Array<{ title?: string; status?: string }>)
        .filter((goal) => goal?.status === 'activa' && typeof goal.title === 'string')
        .slice(0, 10)
        .map((goal) => clean(goal.title as string, 80))
        .join('\n') || '(ninguna)',
    ),
  ].join('\n\n')

  const decision = await consumeQuota(userId, 'aura', { estimatedCost: 0.004 })
  if (!decision.ok) return 'skip'
  const model = defaultModel()
  try {
    // deno-lint-ignore no-explicit-any
    const response: any = await anthropic(20_000).messages.parse({
      model,
      max_tokens: 700,
      thinking: { type: 'disabled' },
      system: [{ type: 'text', text: AURA_NIGHTLY_SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content }],
      // deno-lint-ignore no-explicit-any
      output_config: { format: zodOutputFormat(AuraNightlyOutput) as any, effort: 'low' },
    })
    const usage = response.usage ?? {}
    const cost = costUsd(model, usage)
    await recordAiCost(userId, cost)
    const parsed = response.parsed_output as { memory: AuraMemoryChanges } | null
    if (!parsed) {
      await logUsage({ userId, action: 'aura_repaso', model, status: 'invalid', usage, costUsd: cost })
      return 'error'
    }
    const result = applyChanges(memories, parsed.memory, now)
    await admin
      .from('preferences')
      .update({ ...(result.changed ? { aura_memory: result.memories } : {}), aura_reviewed_at: now.toISOString() })
      .eq('user_id', userId)
    await logUsage({ userId, action: 'aura_repaso', model, status: 'ok', usage, costUsd: cost })
    return 'ok'
  } catch (error) {
    log('warn', 'aura_repaso', { ...errorInfo(error) })
    await refundQuota(userId, 'aura')
    await logUsage({ userId, action: 'aura_repaso', model, status: 'error' })
    return 'error'
  }
}

async function run(now: Date) {
  const admin = supabaseAdmin()
  const since = new Date(now.getTime() - 24 * 3_600_000).toISOString()
  const [{ data: touched }, { data: talked }] = await Promise.all([
    admin.from('tasks').select('user_id').gte('updated_at', since).limit(5000),
    admin.from('ai_usage').select('user_id').eq('action', 'aura').gte('created_at', since).limit(5000),
  ])
  const active = Array.from(new Set([...(touched ?? []), ...(talked ?? [])].map((row) => row.user_id as string).filter(Boolean)))
  if (!active.length) return { reviewed: 0, pending: 0 }
  // Una vez por noche: lo revisado en las últimas 18 h ya no entra.
  const { data: prefs } = await admin
    .from('preferences')
    .select('user_id, aura_memory, aura_summary, learned_durations, aura_reviewed_at, goals')
    .in('user_id', active.slice(0, 1000))
    .eq('memory_enabled', true)
    .or(`aura_reviewed_at.is.null,aura_reviewed_at.lt.${new Date(now.getTime() - 18 * 3_600_000).toISOString()}`)
    .limit(PER_RUN)
  if (!prefs?.length) return { reviewed: 0, pending: 0 }
  const { data: profiles } = await admin.from('profiles').select('id, timezone, age').in('id', prefs.map((p) => p.user_id as string))
  const profileOf = new Map((profiles ?? []).map((p) => [p.id as string, p]))

  const started = Date.now()
  let reviewed = 0
  for (const row of prefs) {
    if (Date.now() - started > RUN_BUDGET_MS) break
    const userId = row.user_id as string
    const profile = profileOf.get(userId)
    // Menores: sin inferencias de Aura (docs/08 §7); solo se marca para no volver a revisar.
    const minor = typeof profile?.age === 'number' && (profile.age as number) < 18
    const outcome = minor ? 'skip' : await reviewOne(userId, row, (profile?.timezone as string) || 'America/Mexico_City', now)
    if (outcome !== 'ok') await admin.from('preferences').update({ aura_reviewed_at: now.toISOString() }).eq('user_id', userId)
    if (outcome === 'ok') reviewed++
  }
  return { reviewed, pending: prefs.length - reviewed }
}

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
    requireCron(req)
    if (!anthropicConfigured()) return json(req, 200, { ok: true, reviewed: 0 })
    return json(req, 200, { ok: true, ...(await run(new Date())) })
  }),
)
