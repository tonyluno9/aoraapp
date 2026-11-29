import type { Category, Task } from './types'
import { CATEGORIES } from './types'
import type { DayCapacity, SleepStatus } from './capacity'
import { weekSaturation } from './capacity'
import { personMinutes } from './scheduler'
import { DAY_NAME, dayKey, differenceInCalendarDays, formatDuration, isSameDate, toDate } from './dates'

/**
 * El tablero de "cómo va tu semana" (docs/09 §4.1). Todo lo calcula la app; la IA no
 * interviene en Inicio. Una frase principal, en este orden de prioridad:
 * 1. un día que no cabe · 2. sueño corto · 3. tareas que no cupieron · 4. un día apretado
 * que viene · 5. "vas bien".
 */

export type InsightKind = 'sobrecarga' | 'sueno' | 'no-cupo' | 'apretado' | 'bien'

export interface InsightLine {
  kind: InsightKind
  text: string
  tone: 'warn' | 'neutral'
  /** A dónde lleva tocarla. */
  href?: string
}

export interface WeekSummary {
  percent: number
  overloaded: boolean
  scheduledMin: number
  availableMin: number
  freeMin: number
  /** En orden de prioridad; siempre hay al menos una. */
  lines: InsightLine[]
  saturated: boolean
}

/** "Hoy", "Mañana" o "El jueves". */
export function dayPhrase(dateISO: string, now: Date): string {
  const date = toDate(`${dateISO}T12:00:00`)
  const diff = differenceInCalendarDays(date, now)
  if (diff === 0) return 'Hoy'
  if (diff === 1) return 'Mañana'
  return `El ${DAY_NAME[date.getDay()]}`
}

/** "6 h 40" sin el "min" del final, para frases cortas. */
function shortDuration(minutes: number): string {
  return formatDuration(minutes).replace(/ min$/, '')
}

export function weekSummary(
  days: DayCapacity[],
  sleep: SleepStatus | null,
  unplacedCount: number,
  now: Date,
): WeekSummary {
  const scheduledMin = days.reduce((sum, day) => sum + day.scheduledMin, 0)
  const availableMin = days.reduce((sum, day) => sum + day.availableMin, 0)
  const percent = availableMin > 0 ? Math.round((scheduledMin / availableMin) * 100) : scheduledMin > 0 ? 100 : 0
  const todayKey = dayKey(now)
  const ahead = days.filter((day) => day.dateISO >= todayKey)
  const lines: InsightLine[] = []

  const overloaded = ahead.filter((day) => day.overloaded)
  if (overloaded.length > 0) {
    const first = overloaded[0]
    const extra = overloaded.length - 1
    lines.push({
      kind: 'sobrecarga',
      tone: 'warn',
      href: `/sobrecarga?dia=${first.dateISO}`,
      text:
        `${dayPhrase(first.dateISO, now)} no te cabe: vas al ${first.percent}%` +
        (extra > 0 ? ` (y ${extra} ${extra === 1 ? 'día más' : 'días más'})` : ''),
    })
  }

  if (sleep && sleep.days > 0 && sleep.targetMin - sleep.averageMin >= 45) {
    lines.push({
      kind: 'sueno',
      tone: 'warn',
      href: '/ajustes/sueno',
      text: `Duermes ${shortDuration(sleep.averageMin)} de ${shortDuration(sleep.targetMin)}`,
    })
  }

  if (unplacedCount > 0) {
    lines.push({
      kind: 'no-cupo',
      tone: 'neutral',
      href: '/pendientes',
      text: unplacedCount === 1 ? '1 tarea no cupo' : `${unplacedCount} tareas no cupieron`,
    })
  }

  const tight = ahead.find((day) => !day.overloaded && day.percent >= 90)
  if (tight) {
    lines.push({
      kind: 'apretado',
      tone: 'neutral',
      href: `/dia/${tight.dateISO}`,
      text: `${dayPhrase(tight.dateISO, now)} va apretado: ${tight.percent}%`,
    })
  }

  const freeMin = Math.max(0, availableMin - scheduledMin)
  if (lines.length === 0) {
    lines.push({
      kind: 'bien',
      tone: 'neutral',
      text: freeMin > 0 ? `Vas bien: te quedan ${formatDuration(freeMin)} libres` : 'Vas bien',
    })
  }

  return {
    percent,
    overloaded: availableMin > 0 ? scheduledMin > availableMin : scheduledMin > 0,
    scheduledMin,
    availableMin,
    freeMin,
    lines,
    saturated: weekSaturation(ahead, sleep ?? undefined).saturated,
  }
}

/** Tareas que no tienen hueco: sin hora (sin completar) o vencidas. */
export function unplacedTasks(tasks: Task[]): Task[] {
  return tasks.filter(
    (task) => (task.status !== 'completada' && !task.scheduledAt) || task.status === 'vencida',
  )
}

// ---------------------------------------------------------------------------
// Repaso semanal
// ---------------------------------------------------------------------------

export interface WeekReview {
  planned: number
  done: number
  /** Minutos de la persona por categoría (en desatendidas, solo arrancar y retirar). */
  minutesByCategory: Record<Category, number>
  travelMin: number
  sleepNights: Array<{ date: string; minutes: number | null }>
  sleepAverageMin: number | null
  overloadedDays: string[]
  busiest: DayCapacity | null
}

export function weekReview(
  days: Date[],
  capacities: DayCapacity[],
  tasks: Task[],
  sleepLogs: Array<{ date: string; minutes: number }>,
): WeekReview {
  const inWeek = tasks.filter(
    (task) => task.scheduledAt && days.some((day) => isSameDate(task.scheduledAt as string, day)),
  )
  const minutesByCategory = Object.fromEntries(CATEGORIES.map((category) => [category, 0])) as Record<
    Category,
    number
  >
  for (const task of inWeek) minutesByCategory[task.category] += personMinutes(task)

  const sleepNights = days.map((day) => {
    const key = dayKey(day)
    const log = sleepLogs.find((item) => item.date === key)
    return { date: key, minutes: log ? log.minutes : null }
  })
  const logged = sleepNights.filter((night) => night.minutes !== null) as Array<{ date: string; minutes: number }>

  const busiest = capacities.length > 0 ? [...capacities].sort((a, b) => b.percent - a.percent)[0] : null

  return {
    planned: inWeek.length,
    done: inWeek.filter((task) => task.status === 'completada').length,
    minutesByCategory,
    travelMin: capacities.reduce((sum, day) => sum + day.travelMin, 0),
    sleepNights,
    sleepAverageMin:
      logged.length > 0 ? Math.round(logged.reduce((sum, night) => sum + night.minutes, 0) / logged.length) : null,
    overloadedDays: capacities.filter((day) => day.overloaded).map((day) => day.dateISO),
    busiest: busiest && busiest.scheduledMin > 0 ? busiest : null,
  }
}
