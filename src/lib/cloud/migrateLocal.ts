import type { AccountRequest } from '../../../supabase/functions/_shared/contracts.ts'
import { callFunction } from './functions'
import type { Outbox } from './outbox'
import { stateToOps, stateToRows, type SyncedState } from './repos'

/**
 * Primera vez que alguien inicia sesión en este dispositivo: sube lo que ya tenía en el
 * navegador (docs/03 §4). Primero intenta la función `account` (`import_local`, que hace
 * todo en una transacción); si no está disponible, deja las filas en la cola de salida.
 * Las tareas de la demostración no se suben.
 */

const FLAG = 'aoraa-migrated-'

export function alreadyMigrated(userId: string, storage: Pick<Storage, 'getItem'> = localStorage): boolean {
  return storage.getItem(`${FLAG}${userId}`) !== null
}

export function markMigrated(userId: string, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(`${FLAG}${userId}`, new Date().toISOString())
}

export interface MigrationResult {
  via: 'import_local' | 'outbox' | 'nada'
  rows: number
}

export async function migrateLocal(
  state: SyncedState,
  userId: string,
  outbox: Outbox,
  call: typeof callFunction = callFunction,
): Promise<MigrationResult> {
  const rows = stateToRows(state, userId)
  const count = Object.values(rows).reduce((total, list) => total + list.length, 0)
  const hasUserData =
    rows.tasks.length > 0 || rows.sleep_logs.length > 0 || rows.location_reminders.length > 0 || rows.resources.length > 0
  if (!hasUserData && rows.places.length === 0) {
    markMigrated(userId)
    return { via: 'nada', rows: 0 }
  }

  // `account` lee cada tabla en la raíz del payload y el perfil, las preferencias y la
  // disponibilidad como objetos (supabase/functions/account importLocal). Antes iban
  // dentro de `rows` y el servidor respondía 200 sin importar nada.
  const { profiles, preferences, availability, ...tables } = rows
  const request: AccountRequest = {
    op: 'import_local',
    payload: { version: 1, ...tables, profile: profiles[0], preferences: preferences[0], availability: availability[0] },
  }
  const response = await call<{ ok: true }>('account', { body: request, timeoutMs: 30000 })
  if (response.ok) {
    markMigrated(userId)
    return { via: 'import_local', rows: count }
  }
  for (const op of stateToOps(state, userId)) outbox.enqueue(op)
  markMigrated(userId)
  return { via: 'outbox', rows: count }
}
