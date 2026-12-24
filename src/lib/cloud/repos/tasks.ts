import type { Category, Priority, RecurrenceRule, Task, TaskSource } from '../../types'
import { CATEGORIES, PRIORITIES } from '../../types'
import { dayKey } from '../../dates'
import { ruleOf } from '../../recurrence'
import { refId, rowId } from '../ids'
import type { RecurrenceJson, TaskRow } from './rows'

/** Títulos que se completan solos al llegar (docs/06 §7.3). */
const ARRIVAL_TITLE = /^(ir a|llegar a|pasar a|recoger en)\b/i

const FREQ_TO_ROW: Record<RecurrenceRule['freq'], RecurrenceJson['freq']> = {
  diaria: 'daily',
  semanal: 'weekly',
  mensual: 'monthly',
}
const FREQ_FROM_ROW: Record<RecurrenceJson['freq'], RecurrenceRule['freq']> = {
  daily: 'diaria',
  weekly: 'semanal',
  monthly: 'mensual',
}

export function recurrenceToRow(rule: RecurrenceRule | null): RecurrenceJson | null {
  if (!rule) return null
  return {
    freq: FREQ_TO_ROW[rule.freq],
    interval: 1,
    by_day: rule.days ?? [],
    by_month_day: rule.dayOfMonth ?? null,
    time_min: null,
    until: rule.until ? dayKey(rule.until) : null,
    count: null,
    ...(rule.skip?.length ? { skip: rule.skip } : {}),
  }
}

export function recurrenceFromRow(json: RecurrenceJson | null): RecurrenceRule | undefined {
  if (!json) return undefined
  const rule: RecurrenceRule = { freq: FREQ_FROM_ROW[json.freq] ?? 'semanal' }
  if (json.by_day.length > 0) rule.days = json.by_day
  if (json.by_month_day !== null) rule.dayOfMonth = json.by_month_day
  if (json.until) rule.until = new Date(`${json.until}T23:59:00`).toISOString()
  if (Array.isArray(json.skip) && json.skip.length) rule.skip = json.skip
  return rule
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(value)))

/** ¿La tarea es parte de la demostración? No se sube a una cuenta real. */
export function isDemoTask(task: Task): boolean {
  return task.id.startsWith('seed-') || Boolean(task.seriesId?.startsWith('seed-')) || Boolean(task.externalOrigin)
}

export function taskToRow(task: Task, userId: string): TaskRow {
  // La plantilla de una serie guarda su regla; las repeticiones, su serie y su día.
  const isInstance = Boolean(task.seriesId && task.seriesId !== task.id)
  const rule = isInstance ? null : ruleOf(task)
  return {
    id: rowId(userId, task.id),
    user_id: userId,
    title: task.title.slice(0, 200),
    notes: task.notes ?? null,
    category: task.category,
    priority: task.priority,
    duration_min: clamp(task.durationMin, 5, 1440),
    duration_estimated: false,
    scheduled_at: task.scheduledAt,
    deadline: task.deadline,
    preferred_day: null,
    locked: task.locked,
    source: task.source,
    place_id: refId(userId, task.placeId),
    attendance: task.attendance === 'desatendida' && task.resourceId ? 'desatendida' : 'presente',
    resource_id: refId(userId, task.resourceId),
    setup_min: task.setupMin ?? null,
    teardown_min: task.teardownMin ?? null,
    parent_id: refId(userId, task.parentId),
    series_id: isInstance ? refId(userId, task.seriesId) : null,
    recurrence: recurrenceToRow(rule),
    occurrence_date: isInstance && task.scheduledAt ? dayKey(task.scheduledAt) : null,
    completion_rule: ARRIVAL_TITLE.test(task.title) ? 'al_llegar' : 'manual',
    reminder_min: task.reminderMin ?? null,
    goal_id: task.goalId ?? null,
    completed_at: task.status === 'completada' ? new Date().toISOString() : null,
  }
}

const SOURCES: TaskSource[] = ['voz', 'texto', 'manual', 'calendario']

export function taskFromRow(row: TaskRow): Task {
  const task: Task = {
    id: row.id,
    title: row.title,
    category: (CATEGORIES as string[]).includes(row.category) ? (row.category as Category) : 'personal',
    priority: (PRIORITIES as string[]).includes(row.priority) ? (row.priority as Priority) : 'media',
    status: row.completed_at ? 'completada' : row.scheduled_at ? 'programada' : 'pendiente',
    durationMin: row.duration_min,
    scheduledAt: row.scheduled_at,
    deadline: row.deadline,
    locked: row.locked,
    // 'integracion' e 'ia' del servidor se muestran como calendario y texto.
    source: (SOURCES as string[]).includes(row.source)
      ? (row.source as TaskSource)
      : row.source === 'integracion'
        ? 'calendario'
        : 'texto',
  }
  if (row.notes) task.notes = row.notes
  if (row.place_id) task.placeId = row.place_id
  if (row.attendance === 'desatendida') task.attendance = 'desatendida'
  if (row.resource_id) task.resourceId = row.resource_id
  if (row.setup_min !== null) task.setupMin = row.setup_min
  if (row.teardown_min !== null) task.teardownMin = row.teardown_min
  if (row.parent_id) task.parentId = row.parent_id
  if (row.series_id) task.seriesId = row.series_id
  const rule = recurrenceFromRow(row.recurrence)
  if (rule) task.recurrenceRule = rule
  if (row.reminder_min !== null) task.reminderMin = row.reminder_min
  if (row.goal_id) task.goalId = row.goal_id
  return task
}
