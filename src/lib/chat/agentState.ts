import { visibleTasks, type AppState } from '@/store/useAppStore'
import type { Goal, Task } from '../types'
import { addDays, dayKey, minutesOfDay, minutesToClock, startOfDay, toDate } from '../dates'
import { freeSlotsForDay, subtractSlot, type Slot } from '../scheduler'
import { computeDayCapacity } from '../capacity'
import { goalProgress } from '../goals'
import { isMealBlock } from '../meals'
import { ruleOf } from '../recurrence'
import { describeRule } from '../recurrenceLabel'

/**
 * Lo que Aura ve de la agenda (docs/20 §3): texto corto con ids cortos (t1, m1) que solo valen en
 * ese mensaje. Los ids reales nunca salen del dispositivo.
 */
export class Handles {
  private readonly byHandle = new Map<string, string>()
  private readonly byId = new Map<string, string>()
  private counts: Record<string, number> = {}

  of(id: string, prefix: 't' | 'm' = 't'): string {
    const known = this.byId.get(id)
    if (known) return known
    this.counts[prefix] = (this.counts[prefix] ?? 0) + 1
    const handle = `${prefix}${this.counts[prefix]}`
    this.byId.set(id, handle)
    this.byHandle.set(handle, id)
    return handle
  }

  id(handle: string): string | undefined {
    return this.byHandle.get(handle.trim().toLowerCase())
  }
}

export const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado']
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/** `t3 18:00-21:00 Bazar [trabajo] cada día · en Casa`. */
export function taskLine(task: Task, state: Pick<AppState, 'places' | 'tasks'>, handles: Handles, withDay = false): string {
  const parts: string[] = [handles.of(task.id)]
  if (task.scheduledAt) {
    const start = minutesOfDay(task.scheduledAt)
    parts.push(`${withDay ? `${dayKey(task.scheduledAt)} ` : ''}${minutesToClock(start)}-${minutesToClock((start + task.durationMin) % 1440)}`)
  } else parts.push(`sin hora ${task.durationMin} min`)
  parts.push(`${clip(task.title, 70)} [${task.category}]`)
  const template = task.seriesId ? state.tasks.find((item) => item.id === task.seriesId) : task
  const rule = template ? ruleOf(template) : null
  const extra = [
    rule ? describeRule(rule).toLowerCase() : task.seriesId ? 'se repite' : '',
    task.status === 'completada' ? 'hecha' : '',
    task.locked || task.externalOrigin ? 'fija, no se mueve' : '',
    task.goalId ? 'de una meta' : '',
    task.priority === 'alta' ? 'prioridad alta' : '',
    task.deadline ? `vence ${dayKey(task.deadline)}` : '',
    task.placeId ? `en ${state.places.find((place) => place.id === task.placeId)?.name ?? 'un lugar'}` : '',
  ].filter(Boolean)
  return `${parts.join(' ')}${extra.length ? ` (${extra.join(', ')})` : ''}`
}

/** Horas libres de un día, ya sin lo que pasó ni lo que limita ese día. */
export function freeSlots(day: Date, state: Pick<AppState, 'tasks' | 'availability' | 'dayConstraints'>, now: Date): Slot[] {
  const constraint = state.dayConstraints.find((item) => item.date === dayKey(day))
  if (constraint?.blocked) return []
  let slots = freeSlotsForDay(day, state.tasks.filter((task) => task.status !== 'completada'), state.availability)
  if (constraint?.startMin !== undefined) slots = subtractSlot(slots, { startMin: 0, endMin: constraint.startMin })
  if (constraint?.endMin !== undefined) slots = subtractSlot(slots, { startMin: constraint.endMin, endMin: 1440 })
  if (dayKey(day) === dayKey(now)) slots = subtractSlot(slots, { startMin: 0, endMin: minutesOfDay(now) })
  return slots.filter((slot) => slot.endMin - slot.startMin >= 15)
}

export function dayLines(day: Date, state: AppState, handles: Handles, now: Date): string[] {
  const key = dayKey(day)
  const tasks = visibleTasks(state.tasks, state.integrations)
  const own = tasks
    .filter((task) => task.scheduledAt && dayKey(task.scheduledAt) === key)
    .sort((a, b) => toDate(a.scheduledAt as string).getTime() - toDate(b.scheduledAt as string).getTime())
  const load = computeDayCapacity(day, tasks, state.availability)
  const constraint = state.dayConstraints.find((item) => item.date === key)
  const offset = Math.round((startOfDay(day).getTime() - startOfDay(now).getTime()) / 86_400_000)
  const label = offset === 0 ? ' HOY' : offset === 1 ? ' MAÑANA' : ''
  const free = freeSlots(day, { ...state, tasks }, now)
    .slice(0, 6)
    .map((slot) => `${minutesToClock(slot.startMin)}-${minutesToClock(slot.endMin)}`)
  const limits = constraint?.blocked
    ? ' · día libre, no agendar'
    : constraint
      ? ` · solo ${constraint.startMin !== undefined ? `desde ${minutesToClock(constraint.startMin)} ` : ''}${constraint.endMin !== undefined ? `hasta ${minutesToClock(constraint.endMin)}` : ''}`.trimEnd()
      : ''
  return [
    `${key} ${DAY_NAMES[day.getDay()]}${label} · carga ${load.percent}%${limits} · libre ${free.join(', ') || 'nada'}`,
    ...own.map((task) => `  ${taskLine(task, state, handles)}`),
  ]
}

function goalLine(goal: Goal, state: AppState, handles: Handles, now: Date): string {
  return `${handles.of(goal.id, 'm')} ${clip(goal.title, 60)} (${goal.status}, ${goal.perWeek} por semana de ${goal.sessionMin} min${goal.deadline ? `, para ${goal.deadline}` : ''}) ${goalProgress(goal, state.tasks, now).line}`
}

/** Hoy y los siguientes 6 días, lo atrasado, los pendientes, la rutina, las metas y los lugares. */
export function describeAgenda(state: AppState, handles: Handles, now: Date): string {
  const tasks = visibleTasks(state.tasks, state.integrations)
  const today = startOfDay(now)
  const lines: string[] = [`AHORA ${dayKey(now)} ${DAY_NAMES[now.getDay()]} ${minutesToClock(minutesOfDay(now))}`, '', 'SEMANA']
  for (let index = 0; index < 7; index += 1) lines.push(...dayLines(addDays(today, index), state, handles, now))

  const since = addDays(today, -7).getTime()
  const late = tasks
    .filter((task) => task.scheduledAt && task.status !== 'completada' && !task.externalOrigin)
    .filter((task) => {
      const at = toDate(task.scheduledAt as string).getTime()
      return at >= since && at < today.getTime()
    })
    .slice(-10)
  if (late.length) lines.push('', 'DE DÍAS PASADOS SIN HACER', ...late.map((task) => `  ${taskLine(task, state, handles, true)}`))

  const pending = tasks.filter((task) => !task.scheduledAt && task.status !== 'completada')
  if (pending.length) {
    lines.push('', `PENDIENTES SIN HORA (${pending.length})`, ...pending.slice(0, 25).map((task) => `  ${taskLine(task, state, handles)}`))
  }

  const { availability, profile } = state
  const days = (list: number[]) => (list.length === 7 ? 'todos los días' : list.map((day) => DAY_NAMES[day]).join(', '))
  lines.push(
    '',
    'RUTINA',
    `Duerme ${minutesToClock(profile.bedtimeMin)}, despierta ${minutesToClock(profile.wakeMin)}. Disponible ${minutesToClock(availability.startMin)}-${minutesToClock(availability.endMin)}, ${days(availability.days)}.`,
    ...availability.fixedBlocks
      .slice(0, 20)
      .map((block) => `${isMealBlock(block) ? 'Comida' : 'Bloque'}: ${clip(block.label, 40)} ${minutesToClock(block.startMin)}-${minutesToClock(block.endMin)}, ${days(block.days)}`),
  )
  const goals = profile.goals ?? []
  if (goals.length) lines.push('', 'METAS', ...goals.slice(0, 10).map((goal) => goalLine(goal, state, handles, now)))
  if (state.places.length) {
    lines.push(
      '',
      `LUGARES ${state.places
        .slice(0, 15)
        .map((place) => `${place.name} (${place.kind}${place.kind !== 'casa' ? `, ${place.mode ? `va en ${place.mode}` : 'no se sabe en qué va'}` : ''})`)
        .join('; ')}`,
    )
  }
  // El servidor acepta 16,000 caracteres; una semana muy llena pierde lo del final, no el día.
  return lines.join('\n').slice(0, 15_500)
}
