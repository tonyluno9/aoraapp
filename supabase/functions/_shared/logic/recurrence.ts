/**
 * Expansión de series recurrentes en el servidor (maintenance: 21 días hacia adelante).
 * Formato de tasks.recurrence (docs/03 §5.2):
 *   { freq: 'daily'|'weekly'|'monthly', interval, by_day: [0..6], by_month_day, time_min, until, count }
 * Un día 31 en un mes corto se omite (no se recorre al último día).
 */
import { addDays } from './agenda.ts'
import { zonedTimeToUtc } from './quota.ts'

export interface RecurrenceRule {
  freq: 'daily' | 'weekly' | 'monthly'
  interval?: number
  by_day?: number[]
  by_month_day?: number | null
  time_min?: number | null
  until?: string | null
  count?: number | null
  /** Días que la persona quitó o movió: no se vuelven a crear. */
  skip?: string[]
}

export interface Occurrence {
  occurrence_date: string
  /** ISO UTC de inicio, o null si la serie no tiene hora. */
  scheduled_at: string | null
}

function weekday(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

function daysBetween(a: string, b: string): number {
  const toMs = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((toMs(b) - toMs(a)) / 86_400_000)
}

function monthsBetween(a: string, b: string): number {
  const [ay, am] = a.split('-').map(Number)
  const [by, bm] = b.split('-').map(Number)
  return (by - ay) * 12 + (bm - am)
}

/** ¿La fecha cae en la regla, contando desde `anchor` (primer día de la serie)? */
export function matchesRule(rule: RecurrenceRule, anchor: string, date: string): boolean {
  if (date < anchor) return false
  if (rule.until && date > rule.until) return false
  if (rule.skip?.includes(date)) return false
  const interval = Math.max(1, Math.floor(rule.interval ?? 1))
  // "Entre semana" es diaria con días: los demás no cuentan.
  if (rule.freq === 'daily') {
    if (rule.by_day && rule.by_day.length > 0 && !rule.by_day.includes(weekday(date))) return false
    return daysBetween(anchor, date) % interval === 0
  }
  if (rule.freq === 'weekly') {
    const days = rule.by_day && rule.by_day.length > 0 ? rule.by_day : [weekday(anchor)]
    if (!days.includes(weekday(date))) return false
    // Semanas desde el lunes de la semana del ancla.
    const anchorMonday = addDays(anchor, -((weekday(anchor) + 6) % 7))
    const weeks = Math.floor(daysBetween(anchorMonday, date) / 7)
    return weeks % interval === 0
  }
  const dayOfMonth = rule.by_month_day ?? Number(anchor.slice(8, 10))
  if (Number(date.slice(8, 10)) !== dayOfMonth) return false
  return monthsBetween(anchor, date) % interval === 0
}

/**
 * Ocurrencias entre `from` y `to` (incluidos, YYYY-MM-DD). Respeta `count` contando desde el ancla.
 */
export function expandRecurrence(
  rule: RecurrenceRule,
  anchor: string,
  from: string,
  to: string,
  timeZone: string,
): Occurrence[] {
  const out: Occurrence[] = []
  const maxCount = rule.count && rule.count > 0 ? rule.count : Infinity
  let seen = 0
  const start = anchor
  const limit = Math.min(daysBetween(start, to), 3660)
  for (let i = 0; i <= limit; i++) {
    const date = addDays(start, i)
    if (!matchesRule(rule, anchor, date)) continue
    seen++
    if (seen > maxCount) break
    if (date < from) continue
    let scheduledAt: string | null = null
    if (typeof rule.time_min === 'number' && rule.time_min >= 0 && rule.time_min < 1440) {
      const [y, m, d] = date.split('-').map(Number)
      scheduledAt = zonedTimeToUtc(y, m, d, Math.floor(rule.time_min / 60), rule.time_min % 60, timeZone).toISOString()
    }
    out.push({ occurrence_date: date, scheduled_at: scheduledAt })
  }
  return out
}
