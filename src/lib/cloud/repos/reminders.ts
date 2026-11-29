import type { LocationReminder, LocationTrigger } from '../../types'
import { rowId } from '../ids'
import type { LocationReminderRow } from './rows'

/** El store dice 'en' (al llegar o estar ahí); la tabla, 'al_llegar'. */
const TO_ROW: Record<LocationTrigger, LocationReminderRow['trigger']> = {
  cerca: 'cerca',
  en: 'al_llegar',
  en_ruta: 'en_ruta',
}

export function reminderToRow(reminder: LocationReminder, userId: string): LocationReminderRow {
  return {
    id: rowId(userId, reminder.id),
    user_id: userId,
    task_id: null,
    place_id: rowId(userId, reminder.placeId),
    trigger: TO_ROW[reminder.trigger],
    radius_m: reminder.radiusM ?? 300,
    message: reminder.text.slice(0, 200),
    active: reminder.active,
    cooldown_min: 240,
    last_fired_at: reminder.lastFiredAt ?? null,
  }
}

/** 'al_salir' todavía no lo maneja la app web: se ignora. */
export function reminderFromRow(row: LocationReminderRow): LocationReminder | null {
  const trigger: LocationTrigger | null =
    row.trigger === 'cerca' ? 'cerca' : row.trigger === 'al_llegar' ? 'en' : row.trigger === 'en_ruta' ? 'en_ruta' : null
  if (!trigger) return null
  const reminder: LocationReminder = {
    id: row.id,
    text: row.message,
    placeId: row.place_id,
    trigger,
    active: row.active,
  }
  if (row.radius_m !== 300) reminder.radiusM = row.radius_m
  if (row.last_fired_at) reminder.lastFiredAt = row.last_fired_at
  return reminder
}
