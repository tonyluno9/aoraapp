import type { Availability, CapacityState, Profile, Resource, SleepLog, Task } from './types'
import {
  DAY_NAME,
  addDays,
  atMinutes,
  dayKey,
  differenceInCalendarDays,
  formatDuration,
  isSameDate,
  roundToQuarter,
  toDate,
} from './dates'
import { personMinutes, subtractSlot, type Slot, type TravelBlock } from './scheduler'
import { travelBetween, type TravelOptions } from './travel'

export interface DayCapacity {
  dateISO: string
  percent: number
  state: CapacityState
  /** Carga total del día: tareas más traslados. */
  scheduledMin: number
  /** Minutos de tareas (en desatendidas, solo arrancar y retirar). */
  taskMin: number
  /** Minutos de traslado entre lugares distintos. */
  travelMin: number
  availableMin: number
  freeMin: number
  taskCount: number
  /** Hay más tareas que tiempo; también cuando el día no tiene horario y aun así tiene tareas. */
  overloaded: boolean
}

export function capacityState(percent: number): CapacityState {
  if (percent > 100) return 'sobrecargado'
  if (percent >= 90) return 'apretado'
  if (percent >= 60) return 'equilibrado'
  return 'holgado'
}

/** Minutos disponibles de un día: horario menos bloques fijos. */
export function dayAvailableMinutes(day: string | Date, availability: Availability): number {
  const date = toDate(day)
  const weekday = date.getDay()
  if (!availability.days.includes(weekday)) return 0

  // Se restan como tramos, no sumando duraciones: dos bloques que se enciman no cuentan doble.
  let slots: Slot[] = [{ startMin: availability.startMin, endMin: availability.endMin }]
  for (const block of availability.fixedBlocks) {
    if (!block.days.includes(weekday)) continue
    slots = subtractSlot(slots, { startMin: block.startMin, endMin: block.endMin })
  }
  return slots.reduce((sum, slot) => sum + Math.max(0, slot.endMin - slot.startMin), 0)
}

export function tasksOfDay(day: string | Date, tasks: Task[]): Task[] {
  return tasks
    .filter((task) => task.scheduledAt && isSameDate(task.scheduledAt, day))
    .sort((a, b) => (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''))
}

/** Lo que hace falta para contar traslados. Sin nada, una tarea sin lugar no tiene traslado. */
export interface CapacityOptions extends TravelOptions {
  resources?: Resource[]
  /** Traslados ya calculados por el planeador; si vienen, se usan en lugar de recalcular. */
  travelBlocks?: TravelBlock[]
}

/**
 * Minutos de traslado de un día: entre cada par seguido de cosas en lugares distintos
 * (tareas y bloques fijos con lugar). Una tarea sin lugar no genera traslado.
 */
export function dayTravelMinutes(
  day: string | Date,
  tasks: Task[],
  availability: Availability,
  options: CapacityOptions = {},
): number {
  const date = toDate(day)
  if (options.travelBlocks) {
    return options.travelBlocks
      .filter((block) => isSameDate(block.startISO, date))
      .reduce((sum, block) => sum + block.minutes, 0)
  }
  const placeOf = (task: Task) =>
    task.placeId ?? options.resources?.find((item) => item.id === task.resourceId)?.placeId
  const items = [
    ...tasksOfDay(date, tasks)
      .filter((task) => task.status !== 'completada')
      .map((task) => ({ start: toDate(task.scheduledAt as string).getTime(), placeId: placeOf(task) })),
    ...availability.fixedBlocks
      .filter((block) => block.days.includes(date.getDay()))
      .map((block) => ({ start: atMinutes(date, block.startMin).getTime(), placeId: block.placeId })),
  ]
    .filter((item) => item.placeId)
    .sort((a, b) => a.start - b.start)

  let total = 0
  for (let index = 1; index < items.length; index += 1) {
    const leg = travelBetween(items[index - 1].placeId, items[index].placeId, date, options)
    total += leg?.minutes ?? 0
  }
  return total
}

export function computeDayCapacity(
  day: string | Date,
  tasks: Task[],
  availability: Availability,
  options: CapacityOptions = {},
): DayCapacity {
  const availableMin = dayAvailableMinutes(day, availability)
  const dayTasks = tasksOfDay(day, tasks).filter((task) => task.status !== 'completada')
  // Una tarea desatendida solo carga el tiempo de arrancarla y retirarla.
  const taskMin = dayTasks.reduce((sum, task) => sum + personMinutes(task), 0)
  const travelMin = dayTravelMinutes(day, tasks, availability, options)
  const scheduledMin = taskMin + travelMin
  // Un día sin horario (el fin de semana de un estudiante) no se satura: lo que la persona puso
  // ahí con su hora (una fiesta, un partido) es su vida, no carga que el planeador le metió.
  const overloaded = availableMin > 0 && scheduledMin > availableMin
  const rounded = availableMin > 0 ? Math.round((scheduledMin / availableMin) * 100) : 0
  // Pasarse por un minuto ya es sobrecarga: el número no puede decir 100% junto a "sobrecargado".
  const percent = overloaded && availableMin > 0 ? Math.max(101, rounded) : rounded

  return {
    dateISO: dayKey(day),
    percent,
    state: overloaded ? 'sobrecargado' : capacityState(percent),
    overloaded,
    scheduledMin,
    taskMin,
    travelMin,
    availableMin,
    freeMin: Math.max(0, availableMin - scheduledMin),
    taskCount: dayTasks.length,
  }
}

export type SuggestionKind = 'mover' | 'recortar' | 'eliminar'

export interface Suggestion {
  id: string
  kind: SuggestionKind
  title: string
  detail: string
  taskId: string
  /** Día destino para "mover". */
  targetDateISO?: string
  /** Nueva duración para "recortar". */
  newDurationMin?: number
  /** Porcentaje del día después de aplicar la sugerencia. */
  resultPercent: number
}

const PRIORITY_WEIGHT: Record<Task['priority'], number> = { alta: 3, media: 2, baja: 1 }

/** Tres sugerencias concretas hechas con las tareas reales del día. */
export function overloadSuggestions(
  day: string | Date,
  tasks: Task[],
  availability: Availability,
  options: CapacityOptions = {},
): Suggestion[] {
  const capacity = computeDayCapacity(day, tasks, availability, options)
  const movable = tasksOfDay(day, tasks).filter(
    (task) => task.status !== 'completada' && !task.locked,
  )
  if (movable.length === 0 || capacity.availableMin === 0) return []

  const suggestions: Suggestion[] = []
  const percentAfter = (freedMin: number) =>
    Math.round(((capacity.scheduledMin - freedMin) / capacity.availableMin) * 100)

  // 1. Mover la de menor prioridad al día más holgado de los próximos siete.
  const lowest = [...movable].sort(
    (a, b) =>
      PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority] || a.durationMin - b.durationMin,
  )[0]

  const candidates = Array.from({ length: 7 }, (_, index) => addDays(toDate(day), index + 1))
    // Solo días hasta su fecha límite: moverla después la dejaría vencida.
    .filter(
      (date) => !lowest.deadline || differenceInCalendarDays(date, toDate(lowest.deadline)) <= 0,
    )
    .map((date) => computeDayCapacity(date, tasks, availability, options))
    .filter((option) => option.freeMin >= personMinutes(lowest))
    .sort((a, b) => a.percent - b.percent)

  const target = candidates[0]
  if (target) {
    const targetDate = toDate(target.dateISO)
    suggestions.push({
      id: `mover-${lowest.id}`,
      kind: 'mover',
      title: `Mover "${lowest.title}" al ${DAY_NAME[targetDate.getDay()]}`,
      detail: `Ese día está al ${target.percent}% y le quedan ${formatDuration(target.freeMin)} libres.`,
      taskId: lowest.id,
      targetDateISO: target.dateISO,
      resultPercent: percentAfter(personMinutes(lowest)),
    })
  }

  // 2. Recortar la más larga.
  const longest = [...movable].sort((a, b) => b.durationMin - a.durationMin)[0]
  const trimmed = Math.max(15, roundToQuarter(longest.durationMin * 0.6))
  if (trimmed < longest.durationMin) {
    suggestions.push({
      id: `recortar-${longest.id}`,
      kind: 'recortar',
      title: `Recortar "${longest.title}" a ${formatDuration(trimmed)}`,
      detail: `Ahora tiene ${formatDuration(longest.durationMin)}; liberas ${formatDuration(
        longest.durationMin - trimmed,
      )}.`,
      taskId: longest.id,
      newDurationMin: trimmed,
      resultPercent: percentAfter(longest.durationMin - trimmed),
    })
  }

  // 3. Eliminar la menos valiosa que quede.
  const usedIds = new Set(suggestions.map((item) => item.taskId))
  const disposable =
    [...movable]
      .filter((task) => !usedIds.has(task.id))
      .sort(
        (a, b) =>
          PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority] ||
          b.durationMin - a.durationMin,
      )[0]

  if (disposable) {
    suggestions.push({
      id: `eliminar-${disposable.id}`,
      kind: 'eliminar',
      title: `Eliminar "${disposable.title}"`,
      detail: `Liberas ${formatDuration(personMinutes(disposable))} y bajas la carga del día.`,
      taskId: disposable.id,
      resultPercent: percentAfter(personMinutes(disposable)),
    })
  }

  return suggestions.slice(0, 3)
}

// ---------------------------------------------------------------------------
// Sueño y saturación de la semana
// ---------------------------------------------------------------------------

export type SleepLevel = 'bien' | 'regular' | 'mal'

export interface SleepStatus {
  /** Promedio de los últimos registros (hasta 7), en minutos. */
  averageMin: number
  /** Suma de lo que faltó para la meta en esos días. */
  debtMin: number
  level: SleepLevel
  targetMin: number
  /** Cuántos registros se usaron. Con 0, el nivel todavía no dice nada. */
  days: number
}

/**
 * Cómo va el sueño con los últimos 7 registros hasta hoy.
 * Bien: promedio ≥ 95% de la meta. Regular: ≥ 85%. Mal: menos.
 */
export function sleepStatus(
  logs: SleepLog[],
  profile: Pick<Profile, 'sleepTargetMin'>,
  today: Date,
): SleepStatus {
  const target = profile.sleepTargetMin
  const todayKey = dayKey(today)
  // Un registro por día: si hay dos del mismo día, cuenta el último.
  const byDay = new Map<string, number>()
  for (const log of logs) if (log.date <= todayKey) byDay.set(log.date, log.minutes)
  const recent = [...byDay.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 7)
  if (recent.length === 0) return { averageMin: 0, debtMin: 0, level: 'bien', targetMin: target, days: 0 }

  const total = recent.reduce((sum, [, minutes]) => sum + minutes, 0)
  const averageMin = Math.round(total / recent.length)
  const debtMin = recent.reduce((sum, [, minutes]) => sum + Math.max(0, target - minutes), 0)
  const ratio = target > 0 ? averageMin / target : 1
  const level: SleepLevel = ratio >= 0.95 ? 'bien' : ratio >= 0.85 ? 'regular' : 'mal'
  return { averageMin, debtMin, level, targetMin: target, days: recent.length }
}

export interface WeekSaturation {
  saturated: boolean
  reasons: string[]
}

/**
 * ¿La semana está sobresaturada? Sí cuando 3 o más de los próximos 7 días están al 90% o
 * más, cuando algún día tiene más tareas que tiempo, o cuando el sueño va mal.
 */
export function weekSaturation(days: DayCapacity[], sleep?: SleepStatus): WeekSaturation {
  const next = days.slice(0, 7)
  const reasons: string[] = []
  const tight = next.filter((item) => item.percent >= 90)
  const overloaded = next.filter((item) => item.overloaded)

  if (tight.length >= 3) {
    reasons.push(`${tight.length} de los próximos 7 días están al 90% o más.`)
  }
  for (const item of overloaded) {
    const date = toDate(`${item.dateISO}T12:00:00`)
    reasons.push(`El ${DAY_NAME[date.getDay()]} tiene más tareas que tiempo (${item.percent}%).`)
  }
  const sleepBad = sleep !== undefined && sleep.days > 0 && sleep.level === 'mal'
  if (sleep && sleepBad) {
    reasons.push(
      `Estás durmiendo ${formatDuration(sleep.averageMin)} en promedio; tu meta es ${formatDuration(sleep.targetMin)}.`,
    )
  }
  return { saturated: tight.length >= 3 || overloaded.length > 0 || sleepBad, reasons }
}
