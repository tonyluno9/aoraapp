import { useAppStore, type AppState } from '@/store/useAppStore'
import type { Profile, Task } from '../types'
import { formatDuration, formatShortDay, formatTime, minutesToClock } from '../dates'
import { ruleOf } from '../recurrence'
import { describeRule } from '../recurrenceLabel'

/**
 * Qué cambió Aura con un mensaje (docs/20): se compara la agenda de antes con la de después. De
 * ahí salen la tarjeta del chat ("Bazar · mié 23, 18:00 · cada día") y un deshacer que regresa
 * justo eso, aunque hayan sido varios cambios, sin tocar lo que hiciste después.
 */

export type ChangeKind = 'nueva' | 'cambiada' | 'hecha' | 'borrada' | 'meta' | 'ajuste'

export interface Change {
  kind: ChangeKind
  /** Tarea que se puede abrir (no en las borradas). */
  taskId?: string
  title: string
  detail: string
}

const KEYS = ['tasks', 'profile', 'availability', 'places', 'transport', 'resources', 'sleepLogs', 'dayConstraints', 'locationReminders'] as const
export type Snapshot = Pick<AppState, (typeof KEYS)[number]>

export function takeSnapshot(): Snapshot {
  const state = useAppStore.getState()
  return Object.fromEntries(KEYS.map((key) => [key, state[key]])) as unknown as Snapshot
}

/** "mié 23, 18:00–21:00 · cada día" o "Pendientes, sin hora". */
export function describeWhen(task: Task): string {
  const rule = ruleOf(task)
  const repeat = rule ? ` · ${describeRule(rule).toLowerCase()}` : ''
  if (!task.scheduledAt) return task.deadline ? `Pendiente · vence ${formatShortDay(task.deadline)}${repeat}` : `Pendientes, sin hora${repeat}`
  const end = new Date(new Date(task.scheduledAt).getTime() + task.durationMin * 60000)
  return `${formatShortDay(task.scheduledAt)}, ${formatTime(task.scheduledAt)}–${formatTime(end)}${repeat}`
}

function describeChange(before: Task, after: Task): string {
  const parts: string[] = []
  if (before.scheduledAt !== after.scheduledAt || JSON.stringify(ruleOf(before)?.days) !== JSON.stringify(ruleOf(after)?.days)) parts.push(describeWhen(after))
  if (before.title !== after.title) parts.push(`antes «${before.title}»`)
  if (before.durationMin !== after.durationMin) parts.push(`dura ${formatDuration(after.durationMin)}`)
  if (before.category !== after.category) parts.push(after.category)
  if (before.priority !== after.priority) parts.push(`prioridad ${after.priority}`)
  if (before.reminderMin !== after.reminderMin && after.reminderMin !== undefined) {
    parts.push(after.reminderMin ? `aviso ${formatDuration(after.reminderMin)} antes` : 'aviso a la hora')
  }
  if (before.deadline !== after.deadline && after.deadline) parts.push(`vence ${formatShortDay(after.deadline)}`)
  if (before.placeId !== after.placeId) parts.push('lugar actualizado')
  if (before.notes !== after.notes) parts.push('descripción nueva')
  return parts.join(' · ')
}

/** Lo mismo que se ve al mirar las dos agendas; las repeticiones de una serie cuentan una vez. */
export function diffSnapshots(before: Snapshot, after: Snapshot): Change[] {
  const changes: Change[] = []
  if (before.tasks !== after.tasks) {
    const old = new Map(before.tasks.map((task) => [task.id, task]))
    const current = new Map(after.tasks.map((task) => [task.id, task]))
    const added = after.tasks.filter((task) => !old.has(task.id))
    const addedIds = new Set(added.map((task) => task.id))
    for (const task of added) {
      // Una repetición de algo que ya se cuenta (o que ya existía) no es una tarea nueva.
      if (task.seriesId && task.seriesId !== task.id && (addedIds.has(task.seriesId) || old.has(task.seriesId))) continue
      changes.push({ kind: 'nueva', taskId: task.id, title: task.title, detail: describeWhen(task) })
    }
    for (const task of after.tasks) {
      const previous = old.get(task.id)
      if (!previous || previous === task) continue
      if (previous.status !== 'completada' && task.status === 'completada') {
        changes.push({ kind: 'hecha', taskId: task.id, title: task.title, detail: 'Hecha' })
        continue
      }
      const detail = previous.status === 'completada' && task.status !== 'completada' ? 'Otra vez pendiente' : describeChange(previous, task)
      if (detail) changes.push({ kind: 'cambiada', taskId: task.id, title: task.title, detail })
    }
    const removedRoots = new Set<string>()
    for (const task of before.tasks) {
      if (current.has(task.id)) continue
      const root = task.seriesId ?? (ruleOf(task) ? task.id : null)
      // Si la serie sigue viva y se reconstruyó (cambió la hora de todos), no es algo borrado.
      if (root && root !== task.id && current.has(root) && added.some((item) => item.seriesId === root)) continue
      if (root) {
        if (removedRoots.has(root)) continue
        removedRoots.add(root)
        const all = before.tasks.filter((item) => !current.has(item.id) && (item.id === root || item.seriesId === root)).length
        changes.push({ kind: 'borrada', title: task.title, detail: all > 1 ? `${all} repeticiones` : describeWhen({ ...task, recurrence: null, recurrenceRule: undefined }) })
        continue
      }
      changes.push({ kind: 'borrada', title: task.title, detail: describeWhen(task) })
    }
  }
  if (before.profile !== after.profile) changes.push(...profileChanges(before.profile, after.profile))
  if (before.availability !== after.availability) {
    const a = before.availability
    const b = after.availability
    if (a.startMin !== b.startMin || a.endMin !== b.endMin || a.days !== b.days) {
      changes.push({ kind: 'ajuste', title: 'Tu horario', detail: `${minutesToClock(b.startMin)}–${minutesToClock(b.endMin)}` })
    }
    const key = (block: (typeof a.fixedBlocks)[number]) => `${block.label}|${block.startMin}|${block.endMin}|${[...block.days].sort().join('')}`
    const had = new Set(a.fixedBlocks.map(key))
    const has = new Set(b.fixedBlocks.map(key))
    for (const block of b.fixedBlocks) {
      if (!had.has(key(block))) changes.push({ kind: 'ajuste', title: block.label, detail: `${minutesToClock(block.startMin)}–${minutesToClock(block.endMin)} · ${describeRule({ freq: 'diaria', days: block.days }).toLowerCase()}` })
    }
    const names = new Set(b.fixedBlocks.map((block) => block.label))
    for (const block of a.fixedBlocks) if (!has.has(key(block)) && !names.has(block.label)) changes.push({ kind: 'borrada', title: block.label, detail: 'Bloque de tu horario' })
  }
  if (before.places !== after.places) {
    const had = new Set(before.places.map((place) => place.id))
    for (const place of after.places) if (!had.has(place.id)) changes.push({ kind: 'ajuste', title: place.name, detail: 'Lugar nuevo' })
  }
  if (before.dayConstraints !== after.dayConstraints) {
    const had = new Set(before.dayConstraints.map((item) => JSON.stringify(item)))
    for (const item of after.dayConstraints) {
      if (had.has(JSON.stringify(item))) continue
      const detail = item.blocked
        ? 'Día libre: no agendo nada'
        : [item.startMin !== undefined ? `desde las ${minutesToClock(item.startMin)}` : '', item.endMin !== undefined ? `hasta las ${minutesToClock(item.endMin)}` : ''].filter(Boolean).join(' ')
      changes.push({ kind: 'ajuste', title: `Tu ${formatShortDay(`${item.date}T12:00:00`)}`, detail })
    }
  }
  if (before.locationReminders !== after.locationReminders) {
    const had = new Set(before.locationReminders.map((item) => item.id))
    for (const item of after.locationReminders) if (!had.has(item.id)) changes.push({ kind: 'ajuste', title: item.text, detail: 'Recordatorio por lugar' })
  }
  return changes
}

function profileChanges(before: Profile, after: Profile): Change[] {
  const out: Change[] = []
  if (before.bedtimeMin !== after.bedtimeMin || before.wakeMin !== after.wakeMin) {
    out.push({ kind: 'ajuste', title: 'Tu sueño', detail: `${minutesToClock(after.bedtimeMin)}–${minutesToClock(after.wakeMin)}` })
  }
  if (before.goals !== after.goals) {
    const old = new Map((before.goals ?? []).map((goal) => [goal.id, goal]))
    const now = new Set((after.goals ?? []).map((goal) => goal.id))
    for (const goal of after.goals ?? []) {
      const previous = old.get(goal.id)
      const pace = `${goal.perWeek} ${goal.perWeek === 1 ? 'vez' : 'veces'} por semana, ${formatDuration(goal.sessionMin)}`
      if (!previous) out.push({ kind: 'meta', title: goal.title, detail: pace })
      else if (previous !== goal) out.push({ kind: 'meta', title: goal.title, detail: goal.status === 'activa' ? pace : `Meta ${goal.status}` })
    }
    for (const goal of before.goals ?? []) if (!now.has(goal.id)) out.push({ kind: 'borrada', title: goal.title, detail: 'Meta' })
  }
  return out
}

/** Regresa lo que cambió entre las dos fotos, dejando en paz lo que se hizo después. */
export function undoSnapshots(before: Snapshot, after: Snapshot): void {
  useAppStore.setState((state) => {
    const patch: Partial<Snapshot> = {}
    if (before.tasks !== after.tasks) {
      const old = new Map(before.tasks.map((task) => [task.id, task]))
      const made = new Set(after.tasks.filter((task) => !old.has(task.id)).map((task) => task.id))
      const afterMap = new Map(after.tasks.map((task) => [task.id, task]))
      const kept = state.tasks
        // Lo creado se va, con las repeticiones que hayan salido de ahí.
        .filter((task) => !made.has(task.id) && !(task.seriesId && made.has(task.seriesId)))
        .map((task) => {
          const previous = old.get(task.id)
          return previous && afterMap.get(task.id) !== previous ? previous : task
        })
      const present = new Set(kept.map((task) => task.id))
      const back = before.tasks.filter((task) => !afterMap.has(task.id) && !present.has(task.id))
      patch.tasks = [...kept, ...back]
    }
    if (before.profile !== after.profile) {
      const profile = { ...state.profile } as Record<string, unknown>
      for (const key of new Set([...Object.keys(before.profile), ...Object.keys(after.profile)]) as Set<keyof Profile>) {
        if (before.profile[key] !== after.profile[key]) profile[key] = before.profile[key]
      }
      patch.profile = profile as unknown as Profile
    }
    for (const key of KEYS) {
      if (key === 'tasks' || key === 'profile') continue
      if (before[key] !== after[key]) Object.assign(patch, { [key]: before[key] })
    }
    return patch
  })
}
