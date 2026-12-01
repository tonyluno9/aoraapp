import { planContextFrom, useAppStore } from '@/store/useAppStore'
import { dayKey, formatTime, minutesOfDay, toDate } from './dates'
import { findPresenceClash, planCaptured, type PlanContext } from './scheduler'
import type { DayConstraint, ProfileUpdate, Task } from './types'
import { bedtimeBufferMin, bedtimeOfNight } from './science'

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

/**
 * "Acomódame hoy": lo de ese día que ya pasó sin hacerse, que se encima con otra tarea o choca
 * con su horario (clases, turno, la hora a la que se levanta hoy) se vuelve a acomodar: primero
 * ese mismo día después de ahora; si no cabe, los siguientes; si no, a Pendientes. Lo que ya está
 * bien se queda donde está; las citas con hora fija y lo de calendarios conectados no se mueven.
 */
export function tidyDay(dateISO: string, now: Date = new Date()): DayChangeResult & { undo: () => void } {
  const state = useAppStore.getState()
  const day = state.tasks
    .filter((task) => task.scheduledAt && dayKey(task.scheduledAt) === dateISO && task.status !== 'completada')
    .sort((a, b) => (a.scheduledAt as string).localeCompare(b.scheduledAt as string))
  const nowMin = dateISO === dayKey(now) ? now.getHours() * 60 + now.getMinutes() : -1
  const constraint = state.dayConstraints.find((item) => item.date === dateISO)
  // Lo que se queda cuenta para los choques de lo siguiente: de dos encimadas, se mueve la segunda.
  const staying: Task[] = [
    ...state.tasks.filter((task) => !day.includes(task)),
    ...day.filter((task) => !movable(task)),
  ]
  const toMove: Task[] = []
  for (const task of day.filter(movable)) {
    const start = minutesOfDay(task.scheduledAt as string)
    const passed = start < nowMin
    const clash = findPresenceClash(
      { scheduledAt: task.scheduledAt as string, durationMin: task.durationMin, attendance: task.attendance, setupMin: task.setupMin, teardownMin: task.teardownMin },
      staying.filter((other) => other.status !== 'completada'),
      state.availability,
    )
    if (passed || clash || (constraint && outsideDay(task, constraint))) toMove.push(task)
    else staying.push(task)
  }
  if (!toMove.length) return { moved: [], kept: [], undo: () => {} }
  const moving = new Set(toMove.map((task) => task.id))
  const plan = planCaptured(
    toMove.map((task) => ({ task: { ...task, scheduledAt: null }, preferredDay: toDate(`${dateISO}T00:00:00`).toISOString() })),
    state.tasks.filter((task) => !moving.has(task.id)),
    planContextFrom(state, now),
  )
  const previous = new Map(toMove.map((task) => [task.id, { scheduledAt: task.scheduledAt, status: task.status }]))
  const moved: MovedTask[] = toMove.map((task) => ({
    id: task.id,
    title: task.title,
    to: plan.placements.find((entry) => entry.taskId === task.id)?.scheduledAt ?? null,
  }))
  for (const move of moved) state.updateTask(move.id, { scheduledAt: move.to, status: move.to ? 'programada' : 'pendiente' })
  moved.sort((a, b) => (a.to ?? '~').localeCompare(b.to ?? '~'))
  return {
    moved,
    kept: [],
    undo: () => {
      const current = useAppStore.getState()
      for (const [id, old] of previous) current.updateTask(id, old)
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
export function moveDayTasks(
  fromISO: string,
  toISO: string,
  now: Date = new Date(),
): { moved: MovedTask[]; undo: () => void; shifted: number } {
  const target = toDate(`${toISO}T00:00:00`)
  const picked = useAppStore
    .getState()
    .tasks.filter((task) => task.scheduledAt && dayKey(task.scheduledAt) === fromISO && task.status !== 'completada' && !task.externalOrigin)
    .sort((a, b) => (a.scheduledAt as string).localeCompare(b.scheduledAt as string))
  const previous = new Map(picked.map((task) => [task.id, { scheduledAt: task.scheduledAt, status: task.status }]))
  const moved: MovedTask[] = []
  let shifted = 0
  // A la misma hora si cabe; si esa hora ya pasó (pasarlas a hoy a las 11 de la mañana) o choca,
  // el primer hueco libre después de ahora, en el mismo orden en que estaban.
  for (const task of picked) {
    const minutes = minutesOfDay(task.scheduledAt as string)
    const state = useAppStore.getState()
    const slot = findSlot(task, target, state, { prefer: minutes, now })
    const to = slot.toISOString()
    if (slot.getHours() * 60 + slot.getMinutes() !== minutes) shifted += 1
    state.updateTask(task.id, { scheduledAt: to, status: 'programada' })
    moved.push({ id: task.id, title: task.title, to })
  }
  moved.sort((a, b) => (a.to ?? '').localeCompare(b.to ?? ''))
  return {
    moved,
    shifted,
    undo: () => {
      const current = useAppStore.getState()
      for (const [id, old] of previous) current.updateTask(id, old)
    },
  }
}

const PART_WINDOW: Record<'manana' | 'tarde' | 'noche', [number, number]> = {
  manana: [7 * 60, 12 * 60],
  tarde: [12 * 60, 19 * 60],
  noche: [19 * 60, 23 * 60],
}

/**
 * El primer hueco de ese día para la tarea que no choque con su horario, sus bloques fijos ni
 * otras tareas: en una parte del día ("en la tarde"), después de algo ("después del
 * entrenamiento") o a la misma hora si cabe. Si nada cabe, la primera hora posible (con aviso).
 */
export function findSlot(
  task: Task,
  day: Date,
  state: { tasks: Task[]; availability: import('./types').Availability; profile?: Pick<import('./types').Profile, 'bedtimeMin'> },
  options: { part?: 'manana' | 'tarde' | 'noche'; after?: string; prefer?: number | null; now?: Date } = {},
): Date {
  // Lo que dice la ciencia del sueño (docs/18): el ejercicio intenso termina 2 h antes de
  // dormir, la cena 3 h, el café 9 h… Al buscar hueco solo, no se pasa de ahí.
  const buffer = bedtimeBufferMin(task)
  const scienceLimit = state.profile && buffer > 0 ? bedtimeOfNight(state.profile.bedtimeMin) - buffer : Number.POSITIVE_INFINITY
  const others = state.tasks.filter((other) => other.id !== task.id && other.status !== 'completada')
  const weekday = day.getDay()
  let [from, to] = options.part ? PART_WINDOW[options.part] : [state.availability.startMin ?? 7 * 60, state.availability.endMin ?? 22 * 60]
  // Hoy no se agenda en una hora que ya pasó: desde el siguiente cuarto de hora.
  const now = options.now ?? new Date()
  const floor = dayKey(day) === dayKey(now) ? Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15 : 0
  from = Math.max(from, floor)
  const prefer =
    options.prefer !== null && options.prefer !== undefined && options.prefer >= floor && options.prefer + task.durationMin <= scienceLimit ? options.prefer : null
  // "Después del entrenamiento": cuando termina ese bloque fijo o esa tarea de ese día.
  if (options.after) {
    const wanted = options.after.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    const block = state.availability.fixedBlocks.find(
      (item) => item.days.includes(weekday) && wanted.includes(item.label.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(' ')[0]),
    )
    const sameDay = others.find(
      (other) => other.scheduledAt && dayKey(other.scheduledAt) === dayKey(day) && wanted.includes(other.title.toLowerCase().split(' ')[0]),
    )
    const end = block ? block.endMin : sameDay ? minutesOfDay(sameDay.scheduledAt as string) + sameDay.durationMin : null
    if (end !== null) {
      from = Math.max(from, end)
      to = Math.max(to, from + task.durationMin)
    }
  }
  const fits = (minutes: number) =>
    !findPresenceClash(
      { scheduledAt: new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60).toISOString(), durationMin: task.durationMin, attendance: task.attendance, setupMin: task.setupMin, teardownMin: task.teardownMin },
      others,
      state.availability,
    )
  const at = (minutes: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60)
  if (prefer !== null && fits(prefer)) return at(prefer)
  for (let minutes = from; minutes + task.durationMin <= Math.min(Math.max(to, from + task.durationMin), scienceLimit); minutes += 15) {
    if (fits(minutes)) return at(minutes)
  }
  // Nada cabe en esa ventana: el resto del día, y si tampoco, el inicio de la ventana.
  for (let minutes = Math.max(to, from); minutes + task.durationMin <= Math.min(23 * 60, scienceLimit); minutes += 15) {
    if (fits(minutes)) return at(minutes)
  }
  return at(prefer ?? from)
}
