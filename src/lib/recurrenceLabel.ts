import type { RecurrenceRule, Task } from './types'
import { DAY_NAME, WEEK_DAY_ORDER, toDate } from './dates'
import { ruleOf } from './recurrence'

/** "Cada día", "Lunes y miércoles", "Cada mes, el 15". */
export function describeRule(rule: RecurrenceRule | null | undefined): string {
  if (!rule) return 'No se repite'
  if (rule.freq === 'mensual') return rule.dayOfMonth ? `Cada mes, el ${rule.dayOfMonth}` : 'Cada mes'
  const days = [...(rule.days ?? [])].sort((a, b) => WEEK_DAY_ORDER.indexOf(a) - WEEK_DAY_ORDER.indexOf(b))
  if (rule.freq === 'diaria') {
    if (days.length === 0 || days.length === 7) return 'Cada día'
    if (days.length === 5 && !days.includes(0) && !days.includes(6)) return 'Entre semana'
  }
  if (days.length === 0) return rule.freq === 'semanal' ? 'Cada semana' : 'Cada día'
  const names = days.map((day) => DAY_NAME[day])
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`
  return `Cada ${list}`
}

/** Regla de la tarea (la nueva o la de v2) para mostrar. */
export function taskRuleLabel(task: Pick<Task, 'recurrence' | 'recurrenceRule' | 'scheduledAt'> & Partial<Task>): string {
  const rule = ruleOf(task as Task)
  return describeRule(rule)
}

export type RuleKind = 'ninguna' | 'diaria' | 'semanal' | 'mensual'

/** Cambia el tipo de repetición conservando lo que se pueda. */
export function ruleWithKind(kind: RuleKind, current: RecurrenceRule | undefined, anchorISO: string | null): RecurrenceRule | undefined {
  if (kind === 'ninguna') return undefined
  const anchor = anchorISO ? toDate(anchorISO) : new Date()
  if (kind === 'diaria') return { freq: 'diaria' }
  if (kind === 'semanal') {
    const days = current?.freq === 'semanal' && current.days?.length ? current.days : [anchor.getDay()]
    return { freq: 'semanal', days, until: current?.until }
  }
  return { freq: 'mensual', dayOfMonth: current?.dayOfMonth ?? anchor.getDate(), until: current?.until }
}
