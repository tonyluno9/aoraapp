import { describe, expect, it, vi } from 'vitest'
import type { Task } from '@/lib/types'
import { DEFAULT_PROFILE } from '@/lib/profile'
import { SEED_AVAILABILITY, SEED_PLACES, SEED_TRANSPORT, SEED_USER } from '@/lib/seed'
import { backoffMs, createOutbox, type OutboxOp, type OutboxStorage } from './outbox'
import { deterministicUuid, isUuid, rowId } from './ids'
import { diffToOps, stateToOps, type SyncedState } from './repos'
import { taskFromRow, taskToRow } from './repos/tasks'
import { DEMO_BLOCK_IDS, isDemoBlock } from './repos/profile'
import { dayConstraintToRows, dayConstraintsFromRows } from './repos/constraints'
import { migrateLocal } from './migrateLocal'

function memory(): OutboxStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) }
}

const op = (key: string, value = 1): OutboxOp => ({ kind: 'upsert', table: 'tasks', key, row: { id: key, value } })

describe('cola de salida', () => {
  it('manda en orden y deja la cola vacía', async () => {
    const outbox = createOutbox({ storage: memory() })
    outbox.enqueue(op('a'))
    outbox.enqueue(op('b'))
    const sent: string[] = []
    const report = await outbox.flush(async (item) => {
      sent.push(item.key)
      return { ok: true }
    })
    expect(sent).toEqual(['a', 'b'])
    expect(report).toMatchObject({ sent: 2, pending: 0 })
  })

  it('junta cambios a la misma fila sin perder su lugar', () => {
    const outbox = createOutbox({ storage: memory() })
    outbox.enqueue(op('a', 1))
    outbox.enqueue(op('b', 1))
    outbox.enqueue(op('a', 2))
    expect(outbox.entries().map((entry) => [entry.op.key, (entry.op as unknown as { row: { value: number } }).row.value])).toEqual([
      ['a', 2],
      ['b', 1],
    ])
  })

  it('reintenta con espera creciente y respeta el orden', async () => {
    let now = 1000
    const outbox = createOutbox({ storage: memory(), now: () => now })
    outbox.enqueue(op('a'))
    outbox.enqueue(op('b'))
    const send = vi.fn().mockResolvedValueOnce({ ok: false, retry: true, error: 'red' }).mockResolvedValue({ ok: true })
    let report = await outbox.flush(send)
    expect(report).toMatchObject({ failed: 1, pending: 2 })
    expect(send).toHaveBeenCalledTimes(1)
    // Antes de la espera no se vuelve a intentar.
    report = await outbox.flush(send)
    expect(send).toHaveBeenCalledTimes(1)
    now += backoffMs(1)
    report = await outbox.flush(send)
    expect(report).toMatchObject({ sent: 2, pending: 0 })
    expect(backoffMs(3)).toBe(4000)
    expect(backoffMs(30)).toBe(5 * 60 * 1000)
  })

  it('descarta lo que el servidor rechaza siempre, sin frenar lo demás', async () => {
    const outbox = createOutbox({ storage: memory(), maxAttempts: 2 })
    outbox.enqueue(op('malo'))
    outbox.enqueue(op('bueno'))
    const send = vi.fn(async (item: OutboxOp) =>
      item.key === 'malo' ? { ok: false as const, retry: false, error: 'permiso' } : { ok: true as const },
    )
    const report = await outbox.flush(send)
    expect(report).toMatchObject({ dropped: 1, sent: 1, pending: 0 })
  })

  it('sobrevive a recargar la página', () => {
    const storage = memory()
    createOutbox({ storage }).enqueue(op('a'))
    expect(createOutbox({ storage }).size()).toBe(1)
  })

  it('un error que lanza el envío se trata como de red', async () => {
    const outbox = createOutbox({ storage: memory() })
    outbox.enqueue(op('a'))
    const report = await outbox.flush(async () => {
      throw new Error('fetch failed')
    })
    expect(report).toMatchObject({ failed: 1, pending: 1 })
    expect(outbox.entries()[0].attempts).toBe(1)
  })
})

describe('ids y filas', () => {
  it('un id local da siempre el mismo UUID por usuario; un UUID se queda igual', () => {
    const uuid = rowId('user-1', 'place-casa')
    expect(isUuid(uuid)).toBe(true)
    expect(rowId('user-1', 'place-casa')).toBe(uuid)
    expect(rowId('user-2', 'place-casa')).not.toBe(uuid)
    const real = '0f8fad5b-d9cb-469f-a165-70867728950e'
    expect(rowId('user-1', real)).toBe(real)
    expect(deterministicUuid('x')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  it('una tarea va y viene sin perder lo importante', () => {
    const task: Task = {
      id: 'task-1',
      title: 'Imprimir encargo',
      category: 'trabajo',
      priority: 'alta',
      status: 'programada',
      durationMin: 480,
      scheduledAt: new Date(2026, 11, 1, 9).toISOString(),
      deadline: new Date(2026, 11, 4, 9).toISOString(),
      locked: false,
      source: 'voz',
      placeId: 'place-casa',
      attendance: 'desatendida',
      resourceId: 'resource-1',
      setupMin: 15,
      teardownMin: 15,
      recurrenceRule: { freq: 'semanal', days: [1, 3] },
    }
    const row = taskToRow(task, 'u')
    expect(row.place_id).toBe(rowId('u', 'place-casa'))
    expect(row.recurrence).toMatchObject({ freq: 'weekly', by_day: [1, 3] })
    const back = taskFromRow(row)
    expect(back).toMatchObject({
      title: 'Imprimir encargo',
      durationMin: 480,
      attendance: 'desatendida',
      setupMin: 15,
      recurrenceRule: { freq: 'semanal', days: [1, 3] },
      status: 'programada',
    })
  })

  it('las restricciones de un día van y vienen', () => {
    const rows = dayConstraintToRows({ date: '2026-12-01', startMin: 600, endMin: 1200 }, 'u')
    expect(rows.map((row) => row.kind)).toEqual(['no_antes_de', 'no_despues_de'])
    expect(dayConstraintsFromRows(rows, new Date(2026, 10, 30))).toEqual([{ date: '2026-12-01', startMin: 600, endMin: 1200 }])
  })
})

function baseState(): SyncedState {
  return {
    user: { ...SEED_USER },
    availability: { ...SEED_AVAILABILITY, fixedBlocks: [] },
    tasks: [],
    profile: { ...DEFAULT_PROFILE, preferredWindows: {} },
    places: SEED_PLACES.map((place) => ({ ...place })),
    transport: SEED_TRANSPORT.map((item) => ({ ...item })),
    resources: [],
    sleepLogs: [],
    dayConstraints: [],
    locationReminders: [],
  }
}

describe('sincronización por diferencias', () => {
  const task: Task = {
    id: 'task-9', title: 'Leer', category: 'personal', priority: 'media', status: 'pendiente', durationMin: 30,
    scheduledAt: null, deadline: null, locked: false, source: 'texto',
  }

  it('alta, cambio y baja lógica de una tarea; la demo nunca se sube', () => {
    const before = baseState()
    const added = { ...before, tasks: [task, { ...task, id: 'seed-01' }] }
    const ops = diffToOps(before, added, 'u')
    expect(ops).toHaveLength(1)
    expect(ops[0]).toMatchObject({ kind: 'upsert', table: 'tasks', key: rowId('u', 'task-9') })
    const removed = diffToOps(added, before, 'u')
    expect(removed).toEqual([{ kind: 'delete', table: 'tasks', key: rowId('u', 'task-9'), id: rowId('u', 'task-9'), soft: true }])
    expect(diffToOps(added, added, 'u')).toEqual([])
  })

  it('los bloques de la demostración ("Clases", "Turno en la cafetería") nunca se suben', () => {
    expect(DEMO_BLOCK_IDS).toEqual(SEED_AVAILABILITY.fixedBlocks.map((block) => block.id))
    const before = baseState()
    const mine = { id: 'block-abc-0', label: 'Bazar', days: [1], startMin: 1080, endMin: 1260 }
    const withDemo: SyncedState = {
      ...before,
      availability: { ...before.availability, fixedBlocks: [...SEED_AVAILABILITY.fixedBlocks, mine] },
    }
    const ops = diffToOps(before, withDemo, 'u')
    expect(ops.filter((op) => op.table === 'fixed_blocks')).toEqual([
      expect.objectContaining({ kind: 'upsert', key: rowId('u', 'block-abc-0') }),
    ])
    expect(stateToOps(withDemo, 'u').filter((op) => op.table === 'fixed_blocks')).toHaveLength(1)

    // Los que ya se colaron vuelven de la nube con su UUID: se reconocen y se borran.
    const pulled = { id: rowId('u', 'block-cafeteria') }
    expect(isDemoBlock(pulled, 'u')).toBe(true)
    expect(isDemoBlock({ id: rowId('u', 'block-abc-0') }, 'u')).toBe(false)
    const cleaned = diffToOps(
      { ...before, availability: { ...before.availability, fixedBlocks: [{ ...SEED_AVAILABILITY.fixedBlocks[1], id: pulled.id }] } },
      before,
      'u',
    )
    expect(cleaned).toEqual([expect.objectContaining({ kind: 'delete', table: 'fixed_blocks', key: pulled.id })])
  })

  it('perfil, transporte y restricciones', () => {
    const before = baseState()
    const after: SyncedState = {
      ...before,
      profile: { ...before.profile, sleepTargetMin: 420 },
      transport: before.transport.map((item) => (item.mode === 'coche' ? { ...item, available: false } : item)),
      dayConstraints: [{ date: '2026-12-01', blocked: true }],
    }
    const ops = diffToOps(before, after, 'u')
    const tables = ops.map((item) => `${item.kind}:${item.table}`)
    expect(tables).toEqual(
      expect.arrayContaining(['upsert:transport_modes', 'update:profiles', 'update:preferences', 'upsert:constraints', 'delete:constraints']),
    )
  })

  it('import_local manda las tablas en la raíz, como las lee la función account', async () => {
    const storage = memory()
    const outbox = createOutbox({ storage })
    const state = { ...baseState(), tasks: [task] }
    const call = vi.fn().mockResolvedValue({ ok: true, data: {} })
    await migrateLocal(state, 'user-y', outbox, call as never)
    const payload = call.mock.calls[0][1].body.payload
    expect(payload.rows).toBeUndefined()
    expect(payload.tasks).toHaveLength(1)
    expect(payload.profile).toBeTypeOf('object')
    expect(Array.isArray(payload.profile)).toBe(false)
    expect(payload.availability).toBeTypeOf('object')
  })

  it('si import_local falla, la subida inicial queda en la cola', async () => {
    const storage = memory()
    const outbox = createOutbox({ storage })
    const state = { ...baseState(), tasks: [task] }
    const call = vi.fn().mockResolvedValue({ ok: false, error: 'offline', message_es: 'Sin internet.' })
    const result = await migrateLocal(state, 'user-x', outbox, call as never)
    expect(result.via).toBe('outbox')
    expect(outbox.size()).toBe(stateToOps(state, 'user-x').length)
    expect(localStorage.getItem('aoraa-migrated-user-x')).not.toBeNull()
  })
})

describe('lugares por defecto al iniciar sesión', () => {
  it('se generan upserts de lugares y transportes aunque nunca hayan "cambiado"', () => {
    const state: SyncedState = {
      user: SEED_USER,
      availability: SEED_AVAILABILITY,
      tasks: [],
      profile: DEFAULT_PROFILE,
      places: SEED_PLACES,
      transport: SEED_TRANSPORT,
      resources: [],
      sleepLogs: [],
      dayConstraints: [],
      locationReminders: [],
    }
    // Lo mismo que hace sendReferences: comparar contra un estado sin referencias.
    const ops = diffToOps({ ...state, places: [], resources: [], transport: [] }, state, 'u')
    const places = ops.filter((op) => op.kind === 'upsert' && op.table === 'places')
    const transport = ops.filter((op) => op.kind === 'upsert' && op.table === 'transport_modes')
    expect(places).toHaveLength(SEED_PLACES.length)
    expect(transport).toHaveLength(SEED_TRANSPORT.length)
    // Solo referencias: nada de tareas ni perfil.
    expect(ops.every((op) => ['places', 'resources', 'transport_modes'].includes(op.table))).toBe(true)
  })
})
