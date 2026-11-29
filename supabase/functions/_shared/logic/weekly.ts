/**
 * Repaso semanal (docs/04 §5.7): los números los calcula la app; la IA (solo Pro, por Batch)
 * solo los redacta. Sin IA, la plantilla de aquí es el repaso.
 */
import { addDays, localDate } from './agenda.ts'

export interface WeeklyTask {
  title: string
  category: string
  duration_min: number
  scheduled_at: string | null
  deadline: string | null
  completed_at: string | null
  locked: boolean
}

export interface WeeklySleep {
  night_of: string
  duration_min: number
}

export interface WeeklyStats {
  week_start: string
  planned: number
  completed: number
  completion_pct: number
  minutes_by_category: Record<string, number>
  overdue: number
  busiest_day: string | null
  overloaded_days: number
  sleep_avg_min: number | null
  sleep_target_min: number
  next_week: Array<{ day: string; count: number; minutes: number }>
}

const DAY_NAMES = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab']

function dayName(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return DAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
}

/** Estadísticas de la semana que empieza el lunes `weekStart` (YYYY-MM-DD local). */
export function computeWeeklyStats(params: {
  weekStart: string
  timeZone: string
  tasks: WeeklyTask[]
  sleep: WeeklySleep[]
  sleepTargetMin: number
  /** Minutos disponibles por día para medir sobrecarga (por defecto 10 h). */
  dayCapacityMin?: number
  now: Date
}): WeeklyStats {
  const { weekStart, timeZone } = params
  const weekEnd = addDays(weekStart, 7)
  const nextEnd = addDays(weekStart, 14)
  const capacity = params.dayCapacityMin ?? 600
  const byCategory: Record<string, number> = {}
  const byDay: Record<string, number> = {}
  const next: Record<string, { count: number; minutes: number }> = {}
  let planned = 0
  let completed = 0
  let overdue = 0

  for (const task of params.tasks) {
    const when = task.scheduled_at ?? task.deadline
    if (!when) continue
    const day = localDate(new Date(when), timeZone)
    if (day >= weekStart && day < weekEnd) {
      if (task.locked) {
        byDay[day] = (byDay[day] ?? 0) + task.duration_min
        continue
      }
      planned++
      if (task.completed_at) {
        completed++
        byCategory[task.category] = (byCategory[task.category] ?? 0) + task.duration_min
      } else if (new Date(when).getTime() < params.now.getTime()) {
        overdue++
      }
      byDay[day] = (byDay[day] ?? 0) + task.duration_min
    } else if (day >= weekEnd && day < nextEnd) {
      const entry = next[day] ?? { count: 0, minutes: 0 }
      entry.count++
      entry.minutes += task.duration_min
      next[day] = entry
    }
  }

  const nights = params.sleep.filter((log) => log.night_of >= addDays(weekStart, -1) && log.night_of < weekEnd)
  const sleepAvg = nights.length > 0 ? Math.round(nights.reduce((sum, log) => sum + log.duration_min, 0) / nights.length) : null
  const busiest = Object.entries(byDay).sort((a, b) => b[1] - a[1])[0]

  return {
    week_start: weekStart,
    planned,
    completed,
    completion_pct: planned > 0 ? Math.round((completed / planned) * 100) : 0,
    minutes_by_category: byCategory,
    overdue,
    busiest_day: busiest ? dayName(busiest[0]) : null,
    overloaded_days: Object.values(byDay).filter((minutes) => minutes > capacity * 0.9).length,
    sleep_avg_min: sleepAvg,
    sleep_target_min: params.sleepTargetMin,
    next_week: Object.entries(next)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, value]) => ({ day: dayName(day), count: value.count, minutes: value.minutes })),
  }
}

function hours(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m === 0 ? `${h}h` : h === 0 ? `${m}m` : `${h}h${String(m).padStart(2, '0')}`
}

/** Línea compacta para <estadisticas> (docs/04 §3: sin JSON, gasta menos). */
export function statsText(stats: WeeklyStats): string {
  const categories = Object.entries(stats.minutes_by_category)
    .map(([category, minutes]) => `${category} ${hours(minutes)}`)
    .join(' · ')
  return [
    `semana ${stats.week_start}`,
    `cumplidas ${stats.completed} de ${stats.planned} (${stats.completion_pct}%)`,
    categories ? `horas ${categories}` : 'horas sin registro',
    `vencidas ${stats.overdue}`,
    `dias sobrecargados ${stats.overloaded_days}`,
    stats.busiest_day ? `dia mas cargado ${stats.busiest_day}` : null,
    stats.sleep_avg_min !== null ? `sueno prom ${hours(stats.sleep_avg_min)} meta ${hours(stats.sleep_target_min)}` : 'sueno sin registro',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function nextWeekText(stats: WeeklyStats): string {
  if (stats.next_week.length === 0) return 'sin tareas agendadas'
  return stats.next_week.map((day) => `${day.day} ${day.count} tareas ${hours(day.minutes)}`).join(' · ')
}

/** Repaso sin IA (Gratis o si el batch falla). */
export function templateSummary(stats: WeeklyStats): string {
  const lines: string[] = []
  if (stats.planned === 0) lines.push('Esta semana no tuviste tareas agendadas.')
  else lines.push(`Cumpliste ${stats.completed} de ${stats.planned} tareas (${stats.completion_pct}%).`)
  if (stats.overdue > 0) lines.push(`Quedaron ${stats.overdue} pendientes vencidas: reacomódalas al inicio de la semana.`)
  if (stats.overloaded_days > 0) lines.push(`Tuviste ${stats.overloaded_days} días muy cargados${stats.busiest_day ? `; el más pesado fue el ${stats.busiest_day}` : ''}.`)
  if (stats.sleep_avg_min !== null) {
    const diff = stats.sleep_target_min - stats.sleep_avg_min
    lines.push(
      diff > 30
        ? `Dormiste en promedio ${hours(stats.sleep_avg_min)}, ${hours(diff)} menos que tu meta.`
        : `Dormiste en promedio ${hours(stats.sleep_avg_min)}: cerca de tu meta.`,
    )
  }
  return lines.join(' ')
}

/** Lunes (YYYY-MM-DD local) de la semana que contiene `at`. */
export function mondayOf(at: Date, timeZone: string): string {
  const today = localDate(at, timeZone)
  const [y, m, d] = today.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return addDays(today, -((dow + 6) % 7))
}
