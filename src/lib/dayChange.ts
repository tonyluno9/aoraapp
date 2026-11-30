import { planContextFrom, useAppStore } from '@/store/useAppStore'
import { dayKey, formatTime, minutesOfDay, toDate } from './dates'
import { planCaptured, type PlanContext } from './scheduler'
import type { DayConstraint, ProfileUpdate, Task } from './types'

/**
 * Cuando cambia el día ("hoy me levanto a las 10", "hoy no puedo después de las 6", "el sábado
 * no puedo"), lo que ya estaba agendado fuera de la nueva ventana se vuelve a acomodar solo
 * (docs/09 §4.4): primero ese mismo día, si cabe; si no, los siguientes; si no, a Pendientes.
 * Las citas con hora fija (`locked`), lo hecho y lo de calendarios conectados no se mueve.
 */

export interface MovedTask {
  id: string
  title: string
  /** Nueva hora, o null si quedó en Pendientes. */
  to: string | null
}

export interface DayChangeResult {
  moved: MovedTask[]
  /** Citas fijas que quedaron fuera y no se movieron (se avisa). */
  kept: Array<{ id: string; title: string; at: string }>
}

/** ¿La tarea queda fuera de lo que ese día permite ahora? */
export function outsideDay(task: Task, constraint: DayConstraint): boolean {
  if (!task.scheduledAt || dayKey(task.scheduledAt) !== constraint.date) return false
  if (constraint.blocked) return true
  const start = minutesOfDay(task.scheduledAt)
  const end = start + task.durationMin
  if (constraint.startMin !== undefined && start < constraint.startMin) return true
  if (constraint.endMin !== undefined && end > constraint.endMin) return true
  return false
}

const movable = (task: Task) => task.status !== 'completada' && !task.locked && !task.externalOrigin

/**
 * Nuevas horas para lo que quedó fuera (pura: no toca el store). `ctx` ya debe traer las
 * restricciones nuevas del día.
 */
export function planDayRescue(tasks: Task[], constraints: DayConstraint[], ctx: PlanContext): DayChangeResult {
  const out = tasks.filter((task) => task.status !== 'completada' && constraints.some((constraint) => outsideDay(task, constraint)))
  const toMove = out.filter(movable)
  const kept = out.filter((task) => !movable(task) && task.status !== 'completada').map((task) => ({ id: task.id, title: task.title, at: task.scheduledAt as string }))
  if (!toMove.length) return { moved: [], kept }
  const moving = new Set(toMove.map((task) => task.id))
  const result = planCaptured(
    toMove.map((task) => ({
      task: { ...task, scheduledAt: null },
      // Primero el mismo día (después de la nueva hora de inicio); si no cabe, los siguientes.
      preferredDay: toDate(`${dayKey(task.scheduledAt as string)}T00:00:00`).toISOString(),
    })),
    tasks.filter((task) => !moving.has(task.id)),
    ctx,
  )
  return {
    moved: toMove.map((task) => ({
      id: task.id,
      title: task.title,
      to: result.placements.find((entry) => entry.taskId === task.id)?.scheduledAt ?? null,
    })),
    kept,
  }
}

/**
 * Aplica los cambios del perfil y vuelve a acomodar lo que quedó fuera. Devuelve qué movió y
 * cómo deshacerlo todo (las tareas y el día).
 */
export function applyDayChange(
  updates: ProfileUpdate[],
  now: Date = new Date(),
  /** Días que revisar aunque no cambien (para re-acomodar lo que se movió ahí). */
  alsoDates: string[] = [],
): DayChangeResult & { undo: () => void } {
  const before = useAppStore.getState()
  const snapshot = { dayConstraints: before.dayConstraints, profile: before.profile, availability: before.availability }
  before.applyProfileUpdates(updates)
  const state = useAppStore.getState()
  const dates = new Set([
    ...updates.flatMap((update) => (update.kind === 'disponibilidad-dia' || update.kind === 'bloqueo-dia' ? [update.date] : [])),
    ...alsoDates,
  ])
  const constraints = state.dayConstraints.filter((constraint) => dates.has(constraint.date))
  const result = planDayRescue(state.tasks, constraints, planContextFrom(state, now))

  const previous = new Map(state.tasks.map((task) => [task.id, { scheduledAt: task.scheduledAt, status: task.status }]))
  for (const move of result.moved) {
    state.updateTask(move.id, { scheduledAt: move.to, status: move.to ? 'programada' : 'pendiente' })
  }
  return {
    ...result,
    undo: () => {
      const current = useAppStore.getState()
      for (const move of result.moved) {
        const old = previous.get(move.id)
        if (old) current.updateTask(move.id, old)
      }
      useAppStore.setState(snapshot)
    },
  }
}

/** "Moví 3 tareas: Gimnasio a las 10:00, Tarea de cálculo a las 11:15 y Leer a las 12:30." */
export function describeDayChange(result: DayChangeResult, now: Date = new Date()): string {
  const parts: string[] = []
  if (result.moved.length) {
    const items = result.moved.slice(0, 3).map((move) => {
      if (!move.to) return `${move.title} a Pendientes`
      const sameDay = dayKey(move.to) === dayKey(now)
      return `${move.title} ${sameDay ? 'a las' : 'el'} ${sameDay ? formatTime(move.to) : `${toDate(move.to).toLocaleDateString('es-MX', { weekday: 'long' })} a las ${formatTime(move.to)}`}`
    })
    const more = result.moved.length > 3 ? ` y ${result.moved.length - 3} más` : ''
    const list = items.length > 1 ? `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}` : items[0]
    parts.push(`Moví ${result.moved.length === 1 ? 'una tarea' : `${result.moved.length} tareas`}: ${list}${more}.`)
  } else {
    parts.push('No tenías nada antes de esa hora.')
  }
  if (result.kept.length) {
    const names = result.kept.map((item) => `${item.title} (${formatTime(item.at)})`).join(', ')
    parts.push(`${result.kept.length === 1 ? 'No moví' : 'No moví estas citas'}: ${names}; ${result.kept.length === 1 ? 'es una cita con hora' : 'tienen hora fija'}.`)
  }
  return parts.join(' ')
}

/**
 * "Mueve todas las tareas del martes a hoy": todo lo de un día (sin hacer y que no venga de un
 * calendario conectado) pasa al otro a la misma hora. Devuelve qué movió y cómo deshacerlo.
 */
export function moveDayTasks(fromISO: string, toISO: string): { moved: MovedTask[]; undo: () => void } {
  const state = useAppStore.getState()
  const target = toDate(`${toISO}T00:00:00`)
  const picked = state.tasks.filter(
    (task) => task.scheduledAt && dayKey(task.scheduledAt) === fromISO && task.status !== 'completada' && !task.externalOrigin,
  )
  const previous = new Map(picked.map((task) => [task.id, { scheduledAt: task.scheduledAt, status: task.status }]))
  const moved: MovedTask[] = []
  for (const task of picked) {
    const minutes = minutesOfDay(task.scheduledAt as string)
    const to = new Date(target.getFullYear(), target.getMonth(), target.getDate(), Math.floor(minutes / 60), minutes % 60).toISOString()
    state.updateTask(task.id, { scheduledAt: to, status: 'programada' })
    moved.push({ id: task.id, title: task.title, to })
  }
  moved.sort((a, b) => (a.to ?? '').localeCompare(b.to ?? ''))
  return {
    moved,
    undo: () => {
      const current = useAppStore.getState()
      for (const [id, old] of previous) current.updateTask(id, old)
    },
  }
}
