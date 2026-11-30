import type { Availability, Goal, NudgeLevel, Profile, Task } from './types'
import { addDays, dayKey, formatTime, startOfDay, toDate } from './dates'
import { computeDayCapacity } from './capacity'
import { goalProgress, weekStart } from './goals'
import type { PlannedNotification } from './notifications/schedule'

/**
 * Avisos de Aura por su cuenta (docs/17 §3.4), como las sugerencias de Muse pero con "listón
 * alto": pocos, útiles, nunca en tus horas de sueño, con un tope por día según el nivel que elige
 * la persona. Sin IA (gratis). Salen por el mismo camino que los recordatorios: locales con la
 * app abierta y por push desde el servidor con la app cerrada.
 *
 *   seguimiento        10 min después de que termina una tarea sin marcar: "¿La hiciste?"
 *   empezar            (solo "mucho") 10 min después de que empieza una tarea larga
 *   sobrecarga_manana  20:00 (o antes de dormir) si mañana no cabe todo
 *   meta               (normal y mucho) en la mañana, si una meta va atrasada esta semana
 */

export const NUDGE_LEVELS: Array<{ value: NudgeLevel; label: string; hint: string }> = [
  { value: 'apagado', label: 'Apagado', hint: 'Aura no te avisa nada por su cuenta.' },
  { value: 'poco', label: 'Poco', hint: 'Solo lo importante: si mañana no te cabe todo y hasta 2 seguimientos al día.' },
  { value: 'normal', label: 'Normal', hint: 'También tus metas atrasadas; hasta 4 avisos al día.' },
  { value: 'mucho', label: 'Mucho', hint: 'También te recuerda empezar lo largo; hasta 8 al día.' },
]

const DAILY_CAP: Record<NudgeLevel, number> = { apagado: 0, poco: 2, normal: 4, mucho: 8 }

export interface NudgeContext {
  profile: Profile
  availability: Availability
  goals?: Goal[]
}

const asleep = (minutes: number, profile: Profile) => {
  const { bedtimeMin: bed, wakeMin: wake } = profile
  return bed > wake ? minutes >= bed || minutes < wake : minutes >= bed && minutes < wake
}

/** Si cae en horas de sueño, se pasa a 30 min después de despertar (o se descarta si es tarde). */
function awake(at: Date, profile: Profile): Date | null {
  const minutes = at.getHours() * 60 + at.getMinutes()
  if (!asleep(minutes, profile)) return at
  const wake = new Date(at.getFullYear(), at.getMonth(), at.getDate(), Math.floor(profile.wakeMin / 60), profile.wakeMin % 60)
  const moved = new Date(wake.getTime() + 30 * 60000 + (wake.getTime() <= at.getTime() ? 86_400_000 : 0))
  return moved.getTime() - at.getTime() > 12 * 3_600_000 ? null : moved
}

const movable = (task: Task) => !task.locked && !task.externalOrigin && task.status !== 'completada' && Boolean(task.scheduledAt)

export function planNudges(tasks: Task[], ctx: NudgeContext, now: number = Date.now(), horizonMs = 24 * 3_600_000): PlannedNotification[] {
  const level = ctx.profile.auraNudges ?? 'normal'
  if (level === 'apagado') return []
  const out: Array<PlannedNotification & { weight: number }> = []
  const until = now + horizonMs

  for (const task of tasks) {
    if (!movable(task) || task.durationMin < 20) continue
    const start = toDate(task.scheduledAt as string).getTime()
    const end = start + task.durationMin * 60000
    const url = `/tarea/${task.id}`
    // ¿La hiciste? Al terminar (sin marcar). Las de una meta también: la meta lo agradece.
    const follow = awake(new Date(end + 10 * 60000), ctx.profile)
    if (follow && follow.getTime() > now && follow.getTime() <= until) {
      out.push({
        key: `${task.id}:seguimiento`,
        kind: 'seguimiento',
        taskId: task.id,
        at: follow.getTime(),
        title: `¿Hiciste "${task.title}"?`,
        body: 'Si no se pudo, la acomodo en tu siguiente hueco libre.',
        url,
        actions: [
          { action: 'hecho', title: 'Ya lo hice' },
          { action: 'reacomodar', title: 'Reacomódala' },
        ],
        weight: task.priority === 'alta' ? 3 : task.goalId ? 2 : 1,
      })
    }
    // ¿Ya empezaste? Solo en "mucho" y para lo largo.
    if (level === 'mucho' && task.durationMin >= 45) {
      const nudge = awake(new Date(start + 10 * 60000), ctx.profile)
      if (nudge && nudge.getTime() > now && nudge.getTime() <= until && nudge.getTime() < end) {
        out.push({
          key: `${task.id}:empezar`,
          kind: 'empezar',
          taskId: task.id,
          at: nudge.getTime(),
          title: `¿Ya empezaste "${task.title}"?`,
          body: `Era a las ${formatTime(task.scheduledAt as string)}. Si hoy no se puede, la reacomodo.`,
          url,
          actions: [
            { action: 'abrir', title: 'Ya voy' },
            { action: 'reacomodar', title: 'Reacomódala' },
          ],
          weight: 0,
        })
      }
    }
  }

  // Mañana no te cabe todo: a las 20:00 (o una hora antes de dormir, si te duermes antes).
  const today = startOfDay(new Date(now))
  const tomorrow = addDays(today, 1)
  const capacity = computeDayCapacity(tomorrow, tasks, ctx.availability)
  if (capacity.overloaded) {
    const bedtime = ctx.profile.bedtimeMin > 12 * 60 ? ctx.profile.bedtimeMin - 60 : 20 * 60
    const minutes = Math.min(20 * 60, bedtime)
    const at = new Date(today.getFullYear(), today.getMonth(), today.getDate(), Math.floor(minutes / 60), minutes % 60)
    if (at.getTime() > now && at.getTime() <= until) {
      out.push({
        key: `aura:sobrecarga_manana:${dayKey(tomorrow)}`,
        kind: 'sobrecarga_manana',
        at: at.getTime(),
        title: 'Mañana no te cabe todo',
        body: `Vas al ${capacity.percent} %. Toca para ver qué te propongo mover.`,
        url: '/aura',
        weight: 4,
      })
    }
  }

  // Una meta atrasada (le faltan más sesiones que días quedan): un aviso en la mañana.
  if (level !== 'poco') {
    const nowDate = new Date(now)
    const daysLeft = Math.round((addDays(weekStart(nowDate), 7).getTime() - today.getTime()) / 86_400_000)
    for (const goal of ctx.goals ?? []) {
      if (goal.status !== 'activa') continue
      const progress = goalProgress(goal, tasks, nowDate)
      const pending = progress.target - progress.done
      // Atrasada = ya no alcanza ni con una sesión por cada día que queda (hoy incluido).
      if (pending <= 0 || pending <= daysLeft) continue
      const morning = new Date(today.getFullYear(), today.getMonth(), today.getDate(), Math.floor(ctx.profile.wakeMin / 60), ctx.profile.wakeMin % 60)
      const at = awake(new Date(Math.max(morning.getTime() + 30 * 60000, now + 60_000)), ctx.profile)
      if (!at || at.getTime() > until) continue
      out.push({
        key: `aura:meta:${goal.id}:${dayKey(weekStart(nowDate))}`,
        kind: 'meta',
        at: at.getTime(),
        title: `"${goal.title}" va atrasada`,
        body: `Llevas ${progress.done} de ${progress.target} esta semana y quedan ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'}. ${progress.planned ? `Ya tienes ${progress.planned} agendada${progress.planned === 1 ? '' : 's'}.` : 'Ya no hay huecos: la siguiente semana la acomodo.'}`,
        url: '/metas',
        weight: 2,
      })
    }
  }

  // Tope por día (los más importantes primero) y en orden.
  const cap = DAILY_CAP[level]
  const byDay = new Map<string, Array<(typeof out)[number]>>()
  for (const item of out) {
    const day = dayKey(new Date(item.at))
    byDay.set(day, [...(byDay.get(day) ?? []), item])
  }
  const kept = [...byDay.values()].flatMap((items) => items.sort((a, b) => b.weight - a.weight || a.at - b.at).slice(0, cap))
  return kept.map(({ weight: _weight, ...item }) => item).sort((a, b) => a.at - b.at)
}
