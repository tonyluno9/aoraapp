import type { Category, SleepLog, Task } from './types'
import { CATEGORIES } from './types'
import { personMinutes } from './scheduler'
import { DAY_NAME, addDays, dayKey, formatDuration, isSameDate, toDate, weekDates } from './dates'

/**
 * El Rewind de la semana (docs/09 §18): las cifras de "cómo te fue" para el repaso con
 * gráficas y para la secuencia tipo historias. Todo sale de las tareas y del sueño que la
 * persona registró; si algo no tiene datos, queda en `null` y la pantalla lo dice.
 */

export const CATEGORY_TITLE: Record<Category, string> = {
  escuela: 'Escuela',
  trabajo: 'Trabajo',
  salud: 'Salud',
  personal: 'Personal',
  deporte: 'Deporte',
}

/** Una noche cuenta como "dormiste bien" si llega a la meta con 30 min de tolerancia. */
export const SLEEP_TOLERANCE_MIN = 30

export interface RewindDay {
  dateISO: string
  /** Tareas agendadas ese día. */
  planned: number
  /** De esas, las completadas. */
  done: number
  /** Minutos de la persona en lo completado. */
  doneMin: number
}

export interface RewindFavorite {
  /** 'actividad' cuando una misma tarea se repitió; si no, la categoría con más tiempo. */
  kind: 'actividad' | 'categoria'
  label: string
  category: Category
  count: number
  minutes: number
}

export type SleepVerdict = 'sin-datos' | 'bien' | 'casi' | 'corto'

export interface RewindSleep {
  nights: Array<{ date: string; minutes: number | null; ok: boolean | null }>
  logged: number
  onTarget: number
  averageMin: number | null
  targetMin: number
  verdict: SleepVerdict
}

export interface RewindTotals {
  planned: number
  done: number
  /** Minutos de concentración: lo que de verdad le dedicaste a lo que terminaste. */
  focusMin: number
  /** Minutos planeados en la semana (hechos o no). */
  plannedMin: number
}

export interface WeekRewind {
  start: string
  end: string
  days: RewindDay[]
  totals: RewindTotals
  /** Minutos planeados y cumplidos por categoría. */
  categories: Array<{ category: Category; plannedMin: number; doneMin: number }>
  favorite: RewindFavorite | null
  bestDay: RewindDay | null
  sleep: RewindSleep
  /** La semana anterior; null si no tuvo nada agendado. */
  previous: (RewindTotals & { sleepAverageMin: number | null }) | null
  closing: string
  /** Hay algo que presumir: al menos una tarea completada. */
  hasRewind: boolean
}

export interface RewindInput {
  /** Cualquier día de la semana a repasar (empieza en lunes). */
  anchor: Date
  tasks: Task[]
  sleepLogs: SleepLog[]
  sleepTargetMin: number
}

function tasksInWeek(days: Date[], tasks: Task[]): Task[] {
  return tasks.filter(
    (task) => task.scheduledAt && days.some((day) => isSameDate(task.scheduledAt as string, day)),
  )
}

function totalsOf(tasks: Task[]): RewindTotals {
  const done = tasks.filter((task) => task.status === 'completada')
  return {
    planned: tasks.length,
    done: done.length,
    focusMin: done.reduce((sum, task) => sum + personMinutes(task), 0),
    plannedMin: tasks.reduce((sum, task) => sum + personMinutes(task), 0),
  }
}

/** "Programar", "programar " y "Programár" cuentan como la misma actividad. */
export function normalizeTitle(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
}

export function favoriteOf(done: Task[]): RewindFavorite | null {
  if (done.length === 0) return null

  const groups = new Map<string, Task[]>()
  for (const task of done) {
    const key = normalizeTitle(task.title)
    groups.set(key, [...(groups.get(key) ?? []), task])
  }
  const repeated = [...groups.values()]
    .filter((group) => group.length >= 2)
    .map((group) => ({ group, minutes: group.reduce((sum, task) => sum + personMinutes(task), 0) }))
    .sort((a, b) => b.group.length - a.group.length || b.minutes - a.minutes)[0]
  if (repeated) {
    const first = repeated.group[0]
    return {
      kind: 'actividad',
      label: first.title.trim(),
      category: first.category,
      count: repeated.group.length,
      minutes: repeated.minutes,
    }
  }

  const byCategory = CATEGORIES.map((category) => {
    const items = done.filter((task) => task.category === category)
    return { category, count: items.length, minutes: items.reduce((sum, task) => sum + personMinutes(task), 0) }
  })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.minutes - a.minutes || b.count - a.count)[0]
  return {
    kind: 'categoria',
    label: CATEGORY_TITLE[byCategory.category],
    category: byCategory.category,
    count: byCategory.count,
    minutes: byCategory.minutes,
  }
}

/** El día con más tareas cumplidas; en empate, el de más minutos y luego el primero. */
export function bestDayOf(days: RewindDay[]): RewindDay | null {
  const best = [...days].sort((a, b) => b.done - a.done || b.doneMin - a.doneMin || a.dateISO.localeCompare(b.dateISO))[0]
  return best && best.done > 0 ? best : null
}

export function sleepOf(days: Date[], sleepLogs: SleepLog[], targetMin: number): RewindSleep {
  const nights = days.map((day) => {
    const date = dayKey(day)
    const log = sleepLogs.find((item) => item.date === date)
    const minutes = log ? log.minutes : null
    return { date, minutes, ok: minutes === null ? null : minutes >= targetMin - SLEEP_TOLERANCE_MIN }
  })
  const logged = nights.filter((night) => night.minutes !== null)
  const onTarget = logged.filter((night) => night.ok).length
  const short = logged.length - onTarget
  const verdict: SleepVerdict =
    logged.length === 0 ? 'sin-datos' : short === 0 ? 'bien' : short <= 2 ? 'casi' : 'corto'
  return {
    nights,
    logged: logged.length,
    onTarget,
    averageMin:
      logged.length > 0
        ? Math.round(logged.reduce((sum, night) => sum + (night.minutes as number), 0) / logged.length)
        : null,
    targetMin,
    verdict,
  }
}

/** La frase de cierre, escogida con las cifras (nunca al azar, para que sea la misma al volver). */
export function closingLine(rewind: Pick<WeekRewind, 'totals' | 'previous' | 'sleep' | 'favorite'>): string {
  const { totals, previous, sleep, favorite } = rewind
  if (totals.done === 0) return 'La semana que viene empieza en blanco. Dime qué tienes y la acomodamos.'
  const share = totals.planned > 0 ? totals.done / totals.planned : 0
  if (previous && totals.done > previous.done) return 'Hiciste más que la semana pasada. Así se ve el avance.'
  if (share >= 0.9 && sleep.verdict === 'bien') return 'Cumpliste casi todo y además dormiste bien. Semana redonda.'
  if (share >= 0.9) return 'Cumpliste casi todo lo que te propusiste.'
  if (sleep.verdict === 'bien') return 'Tu sueño se mantuvo firme toda la semana. Eso también cuenta.'
  if (favorite?.kind === 'actividad') return `Le diste constancia a ${favorite.label.toLowerCase()}. Eso se nota.`
  return 'Cada tarea cumplida es tiempo que ya es tuyo. Bien hecho.'
}

export function weekRewind({ anchor, tasks, sleepLogs, sleepTargetMin }: RewindInput): WeekRewind {
  const dates = weekDates(anchor)
  const inWeek = tasksInWeek(dates, tasks)
  const done = inWeek.filter((task) => task.status === 'completada')

  const days: RewindDay[] = dates.map((date) => {
    const ofDay = inWeek.filter((task) => isSameDate(task.scheduledAt as string, date))
    const doneOfDay = ofDay.filter((task) => task.status === 'completada')
    return {
      dateISO: dayKey(date),
      planned: ofDay.length,
      done: doneOfDay.length,
      doneMin: doneOfDay.reduce((sum, task) => sum + personMinutes(task), 0),
    }
  })

  const categories = CATEGORIES.map((category) => {
    const items = inWeek.filter((task) => task.category === category)
    return {
      category,
      plannedMin: items.reduce((sum, task) => sum + personMinutes(task), 0),
      doneMin: items
        .filter((task) => task.status === 'completada')
        .reduce((sum, task) => sum + personMinutes(task), 0),
    }
  })

  const previousDates = dates.map((date) => addDays(date, -7))
  const previousTasks = tasksInWeek(previousDates, tasks)
  const previous =
    previousTasks.length > 0
      ? { ...totalsOf(previousTasks), sleepAverageMin: sleepOf(previousDates, sleepLogs, sleepTargetMin).averageMin }
      : null

  const totals = totalsOf(inWeek)
  const favorite = favoriteOf(done)
  const sleep = sleepOf(dates, sleepLogs, sleepTargetMin)

  return {
    start: dayKey(dates[0]),
    end: dayKey(dates[6]),
    days,
    totals,
    categories,
    favorite,
    bestDay: bestDayOf(days),
    sleep,
    previous,
    closing: closingLine({ totals, previous, sleep, favorite }),
    hasRewind: totals.done > 0,
  }
}

// ---------------------------------------------------------------------------
// Textos (compartidos por el repaso, las historias y la tarjeta)
// ---------------------------------------------------------------------------

const MONTH_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** "23 al 29 de nov" o "28 de nov al 4 de dic". */
export function rangeLabel(startISO: string, endISO: string): string {
  const start = toDate(`${startISO}T12:00:00`)
  const end = toDate(`${endISO}T12:00:00`)
  if (start.getMonth() === end.getMonth()) {
    return `${start.getDate()} al ${end.getDate()} de ${MONTH_SHORT[end.getMonth()]}`
  }
  return `${start.getDate()} de ${MONTH_SHORT[start.getMonth()]} al ${end.getDate()} de ${MONTH_SHORT[end.getMonth()]}`
}

export function dayName(dateISO: string): string {
  return DAY_NAME[toDate(`${dateISO}T12:00:00`).getDay()]
}

/** "4 h 25" en lugar de "4 h 25 min", para cifras grandes; "38 min" se queda con su unidad. */
export function compactDuration(minutes: number): string {
  return formatDuration(minutes).replace(/^(\d+ h) (\d+) min$/, '$1 $2')
}

/** "+3", "−2" o "igual". */
export function signedDelta(current: number, previous: number): string {
  const delta = current - previous
  if (delta === 0) return 'igual'
  return delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`
}

/** "1 h 10 min más que la semana pasada", o null si no hay con qué comparar. */
export function focusComparison(rewind: WeekRewind): string | null {
  if (!rewind.previous) return null
  const delta = rewind.totals.focusMin - rewind.previous.focusMin
  if (delta === 0) return 'Lo mismo que la semana pasada.'
  return `${formatDuration(Math.abs(delta))} ${delta > 0 ? 'más' : 'menos'} que la semana pasada.`
}

export function sleepHeadline(sleep: RewindSleep): string {
  switch (sleep.verdict) {
    case 'sin-datos':
      return 'Esta semana no registraste tu sueño'
    case 'bien':
      return sleep.logged === 7 ? 'Dormiste bien toda la semana' : 'Dormiste bien todas las noches que registraste'
    case 'casi':
      return 'Dormiste bien casi toda la semana'
    case 'corto':
      return 'Te faltó sueño esta semana'
  }
}

export function sleepValue(sleep: RewindSleep): string {
  return sleep.verdict === 'sin-datos' ? 'Sin registro' : `${sleep.onTarget} de ${sleep.logged}`
}

/** Las cifras de la tarjeta para compartir, en orden. */
export interface ShareStat {
  label: string
  value: string
  /** La cifra va en la letra de lo medido. */
  measured: boolean
}

export function shareStats(rewind: WeekRewind): ShareStat[] {
  return [
    { label: 'Concentración', value: compactDuration(rewind.totals.focusMin), measured: true },
    {
      label: 'Mejor día',
      value: rewind.bestDay ? capitalize(dayName(rewind.bestDay.dateISO)) : 'Sin datos',
      measured: false,
    },
    { label: 'Lo que más hice', value: rewind.favorite?.label ?? 'Sin datos', measured: false },
    { label: 'Noches bien dormidas', value: sleepValue(rewind.sleep), measured: rewind.sleep.verdict !== 'sin-datos' },
  ]
}

export function shareText(rewind: WeekRewind): string {
  const lines = [
    `Mi semana con AORA (${rangeLabel(rewind.start, rewind.end)}):`,
    `${rewind.totals.done} ${rewind.totals.done === 1 ? 'actividad cumplida' : 'actividades cumplidas'}, ${compactDuration(rewind.totals.focusMin)} de concentración.`,
  ]
  if (rewind.favorite) lines.push(`Lo que más hice: ${rewind.favorite.label}.`)
  return lines.join('\n')
}

export function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}
