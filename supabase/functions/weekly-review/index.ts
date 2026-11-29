/**
 * Edge Function `weekly-review` (docs/04 §5.7), con Bearer CRON_SECRET:
 *  - { op: 'submit' } (domingo 18:00 CDMX): calcula los números de la semana para cada persona con
 *    actividad y guarda el repaso con plantilla. Para Pro con ai_weekly_review = true y cuota,
 *    arma un Message Batch con Haiku (50 % de descuento) — custom_id = weekly_reviews.id.
 *  - { op: 'collect' } (cada 15 min): si el batch terminó, lee los resultados por custom_id
 *    (llegan en cualquier orden), valida y guarda; si falla o vence, se queda la plantilla.
 */
import { anthropic, anthropicConfigured, defaultModel, logUsage } from '../_shared/anthropic.ts'
import { requireCron } from '../_shared/auth.ts'
import { z, zodOutputFormat } from '../_shared/deps.ts'
import { HttpError, MESSAGES, handler, json, readJson } from '../_shared/errors.ts'
import { errorInfo, log } from '../_shared/log.ts'
import { ACTION_BUDGETS, MAX_BODY_BYTES } from '../_shared/logic/budgets.ts'
import { costUsd } from '../_shared/logic/cost.ts'
import { charLength, truncate } from '../_shared/logic/text.ts'
import { buildUserContent } from '../_shared/logic/userContent.ts'
import { numbersIn } from '../_shared/logic/validate.ts'
import { computeWeeklyStats, mondayOf, nextWeekText, statsText, templateSummary } from '../_shared/logic/weekly.ts'
import { addDays } from '../_shared/logic/agenda.ts'
import { WEEKLY_REVIEW_SYSTEM } from '../_shared/prompts/index.ts'
import { consumeQuota, recordAiCost, refundQuota } from '../_shared/quota.ts'
import { type WeeklyReviewContent, WeeklyReviewOutput } from '../_shared/schemas/index.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'

const Body = z.object({ op: z.enum(['submit', 'collect']) })
const MAX_USERS_PER_RUN = 2000

async function submit(now: Date) {
  const admin = supabaseAdmin()
  // Personas con actividad en las últimas 2 semanas.
  const { data: active } = await admin
    .from('tasks')
    .select('user_id')
    .gte('updated_at', new Date(now.getTime() - 14 * 86_400_000).toISOString())
    .limit(20_000)
  const userIds = Array.from(new Set((active ?? []).map((row) => row.user_id as string))).slice(0, MAX_USERS_PER_RUN)
  if (userIds.length === 0) return { reviews: 0, batch_id: null }

  const { data: profiles } = await admin.from('profiles').select('id, plan_id, timezone, sleep_target_min, age').in('id', userIds)
  const { data: prefs } = await admin.from('preferences').select('user_id, ai_weekly_review').in('user_id', userIds)
  const wantsAi = new Map((prefs ?? []).map((p) => [p.user_id as string, p.ai_weekly_review !== false]))
  const format = zodOutputFormat(WeeklyReviewOutput)
  const requests: Array<{ custom_id: string; params: Record<string, unknown> }> = []
  let reviews = 0

  for (const profile of profiles ?? []) {
    const timeZone = (profile.timezone as string | undefined) ?? 'America/Mexico_City'
    const weekStart = mondayOf(now, timeZone)
    const [{ data: tasks }, { data: sleep }] = await Promise.all([
      admin
        .from('tasks')
        .select('title, category, duration_min, scheduled_at, deadline, completed_at, locked')
        .eq('user_id', profile.id)
        .is('deleted_at', null)
        .or(`scheduled_at.gte.${addDays(weekStart, -1)},deadline.gte.${addDays(weekStart, -1)}`)
        .limit(1000),
      admin.from('sleep_logs').select('night_of, duration_min').eq('user_id', profile.id).gte('night_of', addDays(weekStart, -1)).limit(14),
    ])
    const stats = computeWeeklyStats({
      weekStart,
      timeZone,
      tasks: (tasks ?? []) as never,
      sleep: (sleep ?? []) as never,
      sleepTargetMin: (profile.sleep_target_min as number | undefined) ?? 480,
      now,
    })
    const { data: review } = await admin
      .from('weekly_reviews')
      .upsert({ user_id: profile.id, week_start: weekStart, stats, summary: templateSummary(stats), status: 'calculado' }, { onConflict: 'user_id,week_start' })
      .select('id')
      .single()
    if (!review) continue
    reviews++

    // IA solo en Pro, con el ajuste activo (menores: apagado por defecto, docs/08 §7) y cuota.
    const minor = typeof profile.age === 'number' && (profile.age as number) < 18
    if (profile.plan_id !== 'pro' || !wantsAi.get(profile.id as string) || minor || !anthropicConfigured()) {
      await admin.from('weekly_reviews').update({ status: 'sin_ia' }).eq('id', review.id)
      continue
    }
    const decision = await consumeQuota(profile.id as string, 'weekly_review')
    if (!decision.ok) {
      await admin.from('weekly_reviews').update({ status: 'sin_ia' }).eq('id', review.id)
      continue
    }
    requests.push({
      custom_id: review.id as string,
      params: {
        model: defaultModel(),
        max_tokens: ACTION_BUDGETS.weekly_review.maxTokens,
        // Sin "thinking", igual que en `ai`: con él Haiku agota max_tokens antes de responder.
        thinking: { type: 'disabled' },
        system: [{ type: 'text', text: WEEKLY_REVIEW_SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [
          { role: 'user', content: buildUserContent('weekly_review', { payload: { stats: statsText(stats), next_week: nextWeekText(stats) } }) },
        ],
        output_config: { format: { type: format.type, schema: format.schema }, effort: 'low' },
      },
    })
  }

  if (requests.length === 0) return { reviews, batch_id: null }
  const admin2 = supabaseAdmin()
  try {
    // deno-lint-ignore no-explicit-any
    const batch = await anthropic(60_000).messages.batches.create({ requests: requests as any })
    await admin2.from('ai_batches').insert({ id: batch.id, kind: 'weekly_review', status: batch.processing_status, request_count: requests.length })
    await admin2.from('weekly_reviews').update({ ai_batch_id: batch.id, status: 'en_batch' }).in('id', requests.map((r) => r.custom_id))
    return { reviews, batch_id: batch.id }
  } catch (error) {
    log('error', 'batch_create', errorInfo(error))
    const { data: rows } = await admin2.from('weekly_reviews').select('id, user_id').in('id', requests.map((r) => r.custom_id))
    for (const row of rows ?? []) await refundQuota(row.user_id as string, 'weekly_review')
    await admin2.from('weekly_reviews').update({ status: 'sin_ia' }).in('id', requests.map((r) => r.custom_id))
    return { reviews, batch_id: null }
  }
}

function composeSummary(content: WeeklyReviewContent): string {
  const parts = [content.headline, ...content.wins.map((w) => `✓ ${w}`), ...content.watch.map((w) => `• ${w}`), content.next_week_tip]
  return truncate(parts.filter(Boolean).join('\n'), 2000)
}

function validReview(content: WeeklyReviewContent, statsLine: string): WeeklyReviewContent | null {
  const allowed = new Set(numbersIn(statsLine))
  const clean = (text: string, max: number) => (numbersIn(text).every((n) => allowed.has(n)) && !/https?:\/\//i.test(text) ? truncate(text, max) : null)
  const headline = clean(content.headline, 80)
  const tip = clean(content.next_week_tip, 140)
  if (!headline || charLength(headline) === 0) return null
  return {
    headline,
    wins: content.wins.map((w) => clean(w, 120)).filter((w): w is string => Boolean(w)).slice(0, 3),
    watch: content.watch.map((w) => clean(w, 120)).filter((w): w is string => Boolean(w)).slice(0, 2),
    next_week_tip: tip ?? '',
  }
}

async function collect() {
  const admin = supabaseAdmin()
  const { data: open } = await admin.from('ai_batches').select('id, created_at').is('collected_at', null).limit(10)
  let collected = 0
  for (const row of open ?? []) {
    const client = anthropic(60_000)
    const batch = await client.messages.batches.retrieve(row.id as string)
    await admin.from('ai_batches').update({ status: batch.processing_status }).eq('id', row.id)
    if (batch.processing_status !== 'ended') continue

    const { data: reviews } = await admin.from('weekly_reviews').select('id, user_id, stats').eq('ai_batch_id', row.id)
    const byId = new Map((reviews ?? []).map((r) => [r.id as string, r]))
    for await (const result of await client.messages.batches.results(row.id as string)) {
      const review = byId.get(result.custom_id)
      if (!review) continue
      if (result.result.type !== 'succeeded') {
        await refundQuota(review.user_id as string, 'weekly_review')
        await admin.from('weekly_reviews').update({ status: 'sin_ia' }).eq('id', review.id)
        continue
      }
      const message = result.result.message
      const cost = costUsd(message.model, message.usage as never, { batch: true })
      await recordAiCost(review.user_id as string, cost)
      await logUsage({ userId: review.user_id as string, action: 'weekly_review', model: message.model, status: 'ok', usage: message.usage as never, costUsd: cost, batch: true })
      const text = message.content.find((block) => block.type === 'text')
      let content: WeeklyReviewContent | null = null
      try {
        const parsed = WeeklyReviewOutput.safeParse(JSON.parse(text && 'text' in text ? text.text : ''))
        if (parsed.success) content = validReview(parsed.data, statsText(review.stats as never))
      } catch {
        content = null
      }
      if (content) {
        await admin.from('weekly_reviews').update({ content, summary: composeSummary(content), status: 'listo' }).eq('id', review.id)
        // Aviso de que el repaso está listo.
        await admin.from('notifications').upsert(
          {
            user_id: review.user_id,
            kind: 'repaso',
            send_at: new Date().toISOString(),
            payload: { title: 'Tu repaso de la semana', body: content.headline, url: '/estadisticas' },
            dedupe_key: `repaso:${review.id}`,
          },
          { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true },
        )
      } else {
        await admin.from('weekly_reviews').update({ status: 'sin_ia' }).eq('id', review.id)
      }
      collected++
    }
    await admin.from('ai_batches').update({ ended_at: batch.ended_at ?? new Date().toISOString(), collected_at: new Date().toISOString() }).eq('id', row.id)
  }
  return { collected }
}

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
    requireCron(req)
    const parsed = Body.safeParse(await readJson(req, MAX_BODY_BYTES))
    if (!parsed.success) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
    if (parsed.data.op === 'submit') return json(req, 200, { ok: true, ...(await submit(new Date())) })
    if (!anthropicConfigured()) return json(req, 200, { ok: true, collected: 0 })
    return json(req, 200, { ok: true, ...(await collect()) })
  }),
)
