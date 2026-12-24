import type { Recurrence, RecurrenceRule, Task } from './types'
import { addDays, dayKey, differenceInCalendarDays, startOfDay, toDate } from './dates'

/** Convierte la repetición antigua ('diaria' | 'semanal') en una regla. */
export function ruleFromLegacy(recurrence: Recurrence | undefined, anchor: Date): RecurrenceRule | null {
  if (recurrence === 'diaria') return { freq: 'diaria' }
  if (recurrence === 'semanal') return { freq: 'semanal', days: [anchor.getDay()] }
  return null
}

/** Fecha de referencia de una tarea: su hora, o si no tiene, su fecha límite. */
function anchorOf(task: Task): Date | null {
  const value = task.scheduledAt ?? task.deadline
  return value ? toDate(value) : null
}

/** La regla de una tarea, nueva o antigua. */
export function ruleOf(task: Task): RecurrenceRule | null {
  if (task.recurrenceRule) return task.recurrenceRule
  const anchor = anchorOf(task)
  return anchor ? ruleFromLegacy(task.recurrence, anchor) : null
}

/** ¿Hay repetición ese día según la regla? `anchor` es el día de la plantilla. */
export function occursOn(rule: RecurrenceRule, date: Date, anchor: Date): boolean {
  const day = startOfDay(date)
  if (differenceInCalendarDays(day, anchor) < 0) return false
  if (rule.until && differenceInCalendarDays(day, toDate(rule.until)) > 0) return false
  if (rule.skip?.includes(dayKey(day))) return false
  switch (rule.freq) {
    case 'diaria':
      return !rule.days || rule.days.length === 0 || rule.days.includes(day.getDay())
    case 'semanal': {
      const days = rule.days && rule.days.length > 0 ? rule.days : [anchor.getDay()]
      return days.includes(day.getDay())
    }
    case 'mensual':
      // Si el mes no tiene ese día (31 en noviembre), ese mes se salta.
      return day.getDate() === (rule.dayOfMonth ?? anchor.getDate())
  }
}

/** ¿La tarea es la plantilla de una serie (y no una repetición ya creada)? */
function isTemplate(task: Task): boolean {
  if (task.seriesId && task.seriesId !== task.id) return false
  return ruleOf(task) !== null && anchorOf(task) !== null
}

/** Id determinista de la repetición de una serie en un día. */
export function instanceId(seriesId: string, date: Date): string {
  return `${seriesId}@${dayKey(date)}`
}

/**
 * Crea las repeticiones de las tareas que se repiten entre `from` y `from + horizonDays`.
 * Es idempotente: una repetición que ya existe (por id o por serie y día) no se duplica, y
 * una que la persona movió a otra hora u otro día se reconoce por su id. Las que se borraron
 * están en `skip` de la regla (ver `detachFromSeries`) y no vuelven.
 * Devuelve la lista completa: las tareas originales más las repeticiones nuevas.
 */
export function expandRecurring(tasks: Task[], from: Date, horizonDays: number): Task[] {
  const ids = new Set(tasks.map((task) => task.id))
  // Días que ya tienen repetición de cada serie (aunque se haya movido de hora).
  const taken = new Set<string>()
  for (const task of tasks) {
    const series = task.seriesId ?? (isTemplate(task) ? task.id : null)
    const anchor = anchorOf(task)
    if (series && anchor) taken.add(`${series}|${dayKey(anchor)}`)
  }

  const created: Task[] = []
  const start = startOfDay(from)
  for (const template of tasks) {
    if (!isTemplate(template)) continue
    const rule = ruleOf(template) as RecurrenceRule
    const anchor = anchorOf(template) as Date
    const anchorDay = startOfDay(anchor)
    const seriesId = template.seriesId ?? template.id

    for (let offset = 0; offset <= horizonDays; offset += 1) {
      const day = addDays(start, offset)
      if (differenceInCalendarDays(day, anchorDay) <= 0) continue
      if (!occursOn(rule, day, anchorDay)) continue
      const id = instanceId(seriesId, day)
      if (ids.has(id) || taken.has(`${seriesId}|${dayKey(day)}`)) continue

      const shift = differenceInCalendarDays(day, anchorDay)
      const move = (value: string | null) => (value ? addDays(toDate(value), shift).toISOString() : null)
      const scheduledAt = move(template.scheduledAt)
      created.push({
        ...template,
        id,
        seriesId,
        scheduledAt,
        deadline: move(template.deadline),
        status: scheduledAt ? 'programada' : 'pendiente',
        // La repetición no es plantilla: no genera más repeticiones.
        recurrence: null,
        recurrenceRule: undefined,
      })
      ids.add(id)
      taken.add(`${seriesId}|${dayKey(day)}`)
    }
  }
  return created.length > 0 ? [...tasks, ...created] : tasks
}

/** La plantilla de la serie a la que pertenece una tarea (ella misma si es la plantilla). */
export function templateOf(tasks: Task[], task: Task): Task | null {
  if (isTemplate(task)) return task
  if (!task.seriesId) return null
  return tasks.find((item) => item.id === task.seriesId) ?? null
}

/** Los ids de toda la serie (plantilla y repeticiones); solo el suyo si no se repite. */
export function seriesIds(tasks: Task[], id: string): string[] {
  const task = tasks.find((item) => item.id === id)
  if (!task) return []
  const root = isTemplate(task) ? task.id : task.seriesId
  if (!root) return [id]
  return tasks.filter((item) => item.id === root || item.seriesId === root).map((item) => item.id)
}

/** ¿Es parte de algo que se repite? */
export function repeats(task: Task): boolean {
  return isTemplate(task) || Boolean(task.seriesId)
}

/**
 * Saca un solo día de su serie para poder moverlo o borrarlo sin tocar los demás:
 *  - una repetición: su día queda en `skip` de la plantilla (no se vuelve a crear);
 *  - la plantilla (el primer día): la siguiente repetición hereda la regla y el resto la sigue.
 * La tarea se queda como una normal, con su mismo id. Pura: devuelve la lista nueva.
 */
export function detachFromSeries(tasks: Task[], id: string): Task[] {
  const task = tasks.find((item) => item.id === id)
  if (!task) return tasks
  const plain = (item: Task): Task => ({ ...item, seriesId: undefined, recurrence: null, recurrenceRule: undefined })
  if (!isTemplate(task)) {
    if (!task.seriesId) return tasks
    const anchor = anchorOf(task)
    const day = anchor ? dayKey(anchor) : null
    return tasks.map((item) => {
      if (item.id === id) return plain(item)
      if (item.id !== task.seriesId || !day) return item
      const rule = ruleOf(item)
      if (!rule || rule.skip?.includes(day)) return item
      return { ...item, recurrence: null, recurrenceRule: { ...rule, skip: [...(rule.skip ?? []), day].sort().slice(-60) } }
    })
  }
  const rule = ruleOf(task) as RecurrenceRule
  const anchor = anchorOf(task) as Date
  // La que sigue: una ya creada o, si no hay, la próxima que tocaría (hasta 62 días: mensual).
  const full = expandRecurring(tasks, anchor, 62)
  const heir = full
    .filter((item) => item.seriesId === id && item.id !== id && anchorOf(item))
    .sort((a, b) => (anchorOf(a) as Date).getTime() - (anchorOf(b) as Date).getTime())[0]
  if (!heir) return tasks.map((item) => (item.id === id ? plain(item) : item))
  // "Cada mes el 31": al heredar no se pierde el día aunque la siguiente caiga en otro.
  const inherited: RecurrenceRule =
    rule.freq === 'mensual' && !rule.dayOfMonth
      ? { ...rule, dayOfMonth: anchor.getDate() }
      : rule.freq === 'semanal' && !rule.days?.length
        ? { ...rule, days: [anchor.getDay()] }
        : rule
  const base = tasks.some((item) => item.id === heir.id) ? tasks : [...tasks, heir]
  return base.map((item) => {
    if (item.id === id) return plain(item)
    if (item.id === heir.id) return { ...item, seriesId: undefined, recurrence: null, recurrenceRule: inherited }
    return item.seriesId === id ? { ...item, seriesId: heir.id } : item
  })
}
