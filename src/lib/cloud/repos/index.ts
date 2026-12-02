import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  Availability,
  DayConstraint,
  FixedBlock,
  LocationReminder,
  Place,
  Profile,
  Resource,
  SleepLog,
  Task,
  TransportMode,
  User,
} from '../../types'
import type { OutboxOp, OutboxSender } from '../outbox'
import { rowId } from '../ids'
import { isDemoTask, taskFromRow, taskToRow } from './tasks'
import {
  placeFromRow,
  placeToRow,
  resourceFromRow,
  resourceToRow,
  transportFromRow,
  transportToRow,
} from './places'
import { dayConstraintRowIds, dayConstraintToRows, dayConstraintsFromRows } from './constraints'
import {
  availabilityFromRows,
  availabilityToRow,
  fixedBlockToRow,
  isDemoBlock,
  preferencesToRow,
  profileFromRows,
  profileToRow,
  sleepLogFromRow,
  sleepLogToRow,
} from './profile'
import { reminderFromRow, reminderToRow } from './reminders'
import type {
  AvailabilityRow,
  ConstraintRow,
  FixedBlockRow,
  LocationReminderRow,
  PlaceRow,
  PreferencesRow,
  ProfileRow,
  ResourceRow,
  SleepLogRow,
  TableName,
  TaskRow,
  TransportRow,
} from './rows'

export * from './rows'
export { isDemoTask } from './tasks'
export { isDemoBlock } from './profile'

/** Lo que se sincroniza del store. */
export interface SyncedState {
  user: User
  availability: Availability
  tasks: Task[]
  profile: Profile
  places: Place[]
  transport: TransportMode[]
  resources: Resource[]
  sleepLogs: SleepLog[]
  dayConstraints: DayConstraint[]
  locationReminders: LocationReminder[]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Altas, cambios y bajas de una lista por id. */
function diffList<T>(
  prev: T[],
  next: T[],
  keyOf: (item: T) => string,
  onUpsert: (item: T) => void,
  onDelete: (item: T) => void,
) {
  const before = new Map(prev.map((item) => [keyOf(item), item]))
  const after = new Map(next.map((item) => [keyOf(item), item]))
  for (const [key, item] of after) {
    const old = before.get(key)
    if (!old || !same(old, item)) onUpsert(item)
  }
  for (const [key, item] of before) if (!after.has(key)) onDelete(item)
}

/**
 * Tablas con llave natural única (un medio por persona y modo, un registro por noche): el
 * servidor pudo crear la fila con otro id (al registrarse), así que se choca por esa llave.
 */
const NATURAL_KEY: Partial<Record<TableName, string>> = {
  transport_modes: 'user_id,mode',
  sleep_logs: 'user_id,night_of',
}

function upsert(table: TableName, row: { id: string } & object, onConflict = NATURAL_KEY[table] ?? 'id'): OutboxOp {
  return { kind: 'upsert', table, key: row.id, row: row as Record<string, unknown>, onConflict }
}

function remove(table: TableName, id: string, soft = false): OutboxOp {
  return { kind: 'delete', table, key: id, id, soft }
}

/**
 * Convierte la diferencia entre dos estados del store en operaciones para la cola.
 * Pura: se prueba sin red. Las tareas de la demostración nunca se suben.
 */
export function diffToOps(prev: SyncedState, next: SyncedState, userId: string): OutboxOp[] {
  const ops: OutboxOp[] = []
  const push = (op: OutboxOp) => ops.push(op)

  // Primero lo que otras filas referencian: lugares y recursos.
  diffList(prev.places, next.places, (item) => item.id,
    (item) => push(upsert('places', placeToRow(item, userId))),
    (item) => push(remove('places', rowId(userId, item.id))))
  diffList(prev.resources, next.resources, (item) => item.id,
    (item) => push(upsert('resources', resourceToRow(item, userId))),
    (item) => push(remove('resources', rowId(userId, item.id))))
  diffList(prev.transport, next.transport, (item) => item.mode,
    (item) => push(upsert('transport_modes', transportToRow(item, userId))),
    () => undefined)

  if (!same(prev.profile, next.profile) || prev.user.name !== next.user.name) {
    const { id, ...patch } = profileToRow(next.profile, next.user.name, userId)
    push({ kind: 'update', table: 'profiles', key: id, patch, match: { id } })
  }
  if (!same(prev.profile, next.profile)) {
    const { user_id, ...patch } = preferencesToRow(next.profile, userId)
    push({ kind: 'update', table: 'preferences', key: user_id, patch, match: { user_id } })
  }
  const prevAvailability = { ...prev.availability, fixedBlocks: [] }
  const nextAvailability = { ...next.availability, fixedBlocks: [] }
  if (!same(prevAvailability, nextAvailability)) {
    const { user_id, ...patch } = availabilityToRow(next.availability, userId)
    push({ kind: 'update', table: 'availability', key: user_id, patch, match: { user_id } })
  }
  diffList<FixedBlock>(prev.availability.fixedBlocks, next.availability.fixedBlocks, (item) => item.id,
    (item) => {
      if (!isDemoBlock(item, userId)) push(upsert('fixed_blocks', fixedBlockToRow(item, userId)))
    },
    (item) => push(remove('fixed_blocks', rowId(userId, item.id))))

  const realPrev = prev.tasks.filter((task) => !isDemoTask(task))
  const realNext = next.tasks.filter((task) => !isDemoTask(task))
  diffList(realPrev, realNext, (item) => item.id,
    (item) => push(upsert('tasks', taskToRow(item, userId))),
    (item) => push(remove('tasks', rowId(userId, item.id), true)))

  diffList(prev.dayConstraints, next.dayConstraints, (item) => item.date,
    (item) => {
      const rows = dayConstraintToRows(item, userId)
      const keep = new Set(rows.map((row) => row.id))
      for (const id of dayConstraintRowIds(item.date, userId)) if (!keep.has(id)) push(remove('constraints', id))
      for (const row of rows) push(upsert('constraints', row))
    },
    (item) => {
      for (const id of dayConstraintRowIds(item.date, userId)) push(remove('constraints', id))
    })

  diffList(prev.sleepLogs, next.sleepLogs, (item) => item.date,
    (item) => push(upsert('sleep_logs', sleepLogToRow(item, userId))),
    (item) => push(remove('sleep_logs', rowId(userId, `sleep:${item.date}`))))

  diffList(prev.locationReminders, next.locationReminders, (item) => item.id,
    (item) => push(upsert('location_reminders', reminderToRow(item, userId))),
    (item) => push(remove('location_reminders', rowId(userId, item.id))))

  return ops
}

/** Todas las filas del estado (para subir los datos locales la primera vez). */
export function stateToRows(state: SyncedState, userId: string) {
  return {
    places: state.places.map((item) => placeToRow(item, userId)),
    resources: state.resources.map((item) => resourceToRow(item, userId)),
    transport_modes: state.transport.map((item) => transportToRow(item, userId)),
    profiles: [profileToRow(state.profile, state.user.name, userId)],
    preferences: [preferencesToRow(state.profile, userId)],
    availability: [availabilityToRow(state.availability, userId)],
    fixed_blocks: state.availability.fixedBlocks
      .filter((item) => !isDemoBlock(item, userId))
      .map((item) => fixedBlockToRow(item, userId)),
    tasks: state.tasks.filter((task) => !isDemoTask(task)).map((item) => taskToRow(item, userId)),
    constraints: state.dayConstraints.flatMap((item) => dayConstraintToRows(item, userId)),
    sleep_logs: state.sleepLogs.map((item) => sleepLogToRow(item, userId)),
    location_reminders: state.locationReminders.map((item) => reminderToRow(item, userId)),
  }
}

/** Las mismas filas como operaciones de la cola (respaldo si `import_local` falla). */
export function stateToOps(state: SyncedState, userId: string): OutboxOp[] {
  const rows = stateToRows(state, userId)
  const ops: OutboxOp[] = []
  const order: Array<keyof typeof rows> = [
    'places', 'resources', 'transport_modes', 'fixed_blocks', 'tasks', 'constraints', 'sleep_logs', 'location_reminders',
  ]
  for (const table of order) {
    for (const row of rows[table]) ops.push(upsert(table, row as { id: string }))
  }
  const { id, ...profilePatch } = rows.profiles[0]
  ops.push({ kind: 'update', table: 'profiles', key: id, patch: profilePatch, match: { id } })
  const { user_id: prefUser, ...prefPatch } = rows.preferences[0]
  ops.push({ kind: 'update', table: 'preferences', key: prefUser, patch: prefPatch, match: { user_id: prefUser } })
  const { user_id: availUser, ...availPatch } = rows.availability[0]
  ops.push({ kind: 'update', table: 'availability', key: availUser, patch: availPatch, match: { user_id: availUser } })
  return ops
}

/** ¿El error de PostgREST/red vale la pena reintentarlo? */
function retryable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  const code = error.code ?? ''
  // 23503: llave foránea (la fila referida puede llegar después). 40001/40P01: concurrencia.
  if (['23503', '40001', '40P01', 'PGRST301'].includes(code)) return true
  // Sin código: suele ser red o tiempo agotado.
  return code === '' || /fetch|network|timeout/i.test(error.message ?? '')
}

/** Manda una operación de la cola con el cliente de Supabase. */
export function supabaseSender(client: SupabaseClient): OutboxSender {
  return async (op) => {
    let error: { code?: string; message?: string } | null = null
    if (op.kind === 'upsert') {
      ;({ error } = await client.from(op.table).upsert(op.row, { onConflict: op.onConflict ?? 'id' }))
    } else if (op.kind === 'update') {
      ;({ error } = await client.from(op.table).update(op.patch).match(op.match))
    } else if (op.soft) {
      ;({ error } = await client.from(op.table).update({ deleted_at: new Date().toISOString() }).eq('id', op.id))
    } else {
      ;({ error } = await client.from(op.table).delete().eq('id', op.id))
    }
    if (!error) return { ok: true }
    return { ok: false, retry: retryable(error), error: `${error.code ?? ''} ${error.message ?? ''}`.trim() }
  }
}

async function select<T>(client: SupabaseClient, table: TableName, build?: (query: any) => any): Promise<T[]> {
  let query: any = client.from(table).select('*')
  if (build) query = build(query)
  const { data, error } = await query
  if (error) throw new Error(`${table}: ${error.message}`)
  return (data ?? []) as T[]
}

/**
 * Lee todo lo del usuario (docs/03 §4.1: tareas de −30 a +60 días más pendientes sin fecha).
 * Lanza si alguna tabla falla, para no reemplazar el estado local con datos a medias.
 */
export async function loadAll(
  client: SupabaseClient,
  userId: string,
  fallback: SyncedState,
): Promise<SyncedState> {
  const from = new Date(Date.now() - 30 * 86400000).toISOString()
  const until = new Date(Date.now() + 60 * 86400000).toISOString()
  const [
    tasks, unscheduled, places, transport, resources, constraints, profiles, preferences, availability, blocks, sleep, reminders,
  ] = await Promise.all([
    select<TaskRow>(client, 'tasks', (q) => q.is('deleted_at', null).gte('scheduled_at', from).lte('scheduled_at', until)),
    select<TaskRow>(client, 'tasks', (q) => q.is('deleted_at', null).is('scheduled_at', null)),
    select<PlaceRow>(client, 'places'),
    select<TransportRow>(client, 'transport_modes'),
    select<ResourceRow>(client, 'resources'),
    select<ConstraintRow>(client, 'constraints'),
    select<ProfileRow>(client, 'profiles', (q) => q.eq('id', userId)),
    select<PreferencesRow>(client, 'preferences', (q) => q.eq('user_id', userId)),
    select<AvailabilityRow>(client, 'availability', (q) => q.eq('user_id', userId)),
    select<FixedBlockRow>(client, 'fixed_blocks'),
    select<SleepLogRow>(client, 'sleep_logs', (q) => q.order('night_of', { ascending: true }).limit(90)),
    select<LocationReminderRow>(client, 'location_reminders'),
  ])

  const profile = profileFromRows(profiles[0] ?? null, preferences[0] ?? null)
  const transportModes = transport.map(transportFromRow).filter((item): item is TransportMode => item !== null)
  return {
    user: { ...fallback.user, name: profile.name ?? fallback.user.name, plan: profile.plan },
    availability: availabilityFromRows(availability[0] ?? null, blocks, fallback.availability),
    tasks: [...tasks, ...unscheduled].map(taskFromRow),
    profile: profiles[0] ? profile.profile : fallback.profile,
    places: places.length > 0 ? places.map(placeFromRow) : fallback.places,
    transport: transportModes.length > 0 ? transportModes : fallback.transport,
    resources: resources.map(resourceFromRow),
    sleepLogs: sleep.map(sleepLogFromRow),
    dayConstraints: dayConstraintsFromRows(constraints),
    locationReminders: reminders.map(reminderFromRow).filter((item): item is LocationReminder => item !== null),
  }
}
