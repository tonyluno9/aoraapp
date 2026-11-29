import type { DayConstraint } from '../../types'
import { dayKey } from '../../dates'
import { rowId } from '../ids'
import type { ConstraintRow } from './rows'

/**
 * Las restricciones de un día ("hoy no puedo después de las 8") se guardan como filas de
 * `constraints` con vigencia de ese día. Una restricción del store puede dar hasta dos
 * filas (antes de y después de) o una de bloqueo.
 */

function base(userId: string, item: DayConstraint, kind: ConstraintRow['kind']): ConstraintRow {
  const from = new Date(`${item.date}T00:00:00`)
  const until = new Date(`${item.date}T23:59:59`)
  return {
    id: rowId(userId, `dc:${item.date}:${kind}`),
    user_id: userId,
    kind,
    resource_id: null,
    category: null,
    start_min: null,
    end_min: null,
    days: [],
    valid_from: from.toISOString(),
    valid_until: until.toISOString(),
    source: 'regla',
    source_text: item.note?.slice(0, 200) ?? null,
  }
}

export function dayConstraintToRows(item: DayConstraint, userId: string): ConstraintRow[] {
  if (item.blocked) return [base(userId, item, 'bloqueo')]
  const rows: ConstraintRow[] = []
  // docs/06 §5.4: ambas usan `start_min` como la hora del límite.
  if (item.startMin !== undefined) rows.push({ ...base(userId, item, 'no_antes_de'), start_min: item.startMin })
  if (item.endMin !== undefined) rows.push({ ...base(userId, item, 'no_despues_de'), start_min: item.endMin })
  return rows
}

/** Ids de todas las filas posibles de un día (para borrarlas aunque ya no existan en el store). */
export function dayConstraintRowIds(date: string, userId: string): string[] {
  return (['no_antes_de', 'no_despues_de', 'bloqueo'] as const).map((kind) => rowId(userId, `dc:${date}:${kind}`))
}

/** Junta las filas de un día en una restricción del store. Las de otro tipo se ignoran. */
export function dayConstraintsFromRows(rows: ConstraintRow[], now = new Date()): DayConstraint[] {
  const today = dayKey(now)
  const byDate = new Map<string, DayConstraint>()
  for (const row of rows) {
    if (!row.valid_from) continue
    if (row.kind !== 'no_antes_de' && row.kind !== 'no_despues_de' && row.kind !== 'bloqueo') continue
    if (row.days.length > 0) continue
    const date = dayKey(row.valid_from)
    if (date < today) continue
    const item = byDate.get(date) ?? { date }
    if (row.kind === 'bloqueo') item.blocked = true
    const minutes = row.start_min ?? row.end_min
    if (row.kind === 'no_antes_de' && minutes !== null) item.startMin = minutes
    if (row.kind === 'no_despues_de' && minutes !== null) item.endMin = minutes
    if (row.source_text) item.note = row.source_text
    byDate.set(date, item)
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}
