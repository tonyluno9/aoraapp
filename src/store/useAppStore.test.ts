import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Task } from '@/lib/types'
import { atMinutes } from '@/lib/dates'
import { migratePersistedState, useAppStore } from './useAppStore'

// Lunes 23 de noviembre de 2026, 08:00.
const NOW = new Date(2026, 10, 23, 8, 0)

function base(patch: Partial<Task>): Omit<Task, 'id'> {
  return {
    title: 'Prueba',
    category: 'personal',
    priority: 'media',
    status: 'pendiente',
    durationMin: 60,
    scheduledAt: null,
    deadline: null,
    locked: false,
    source: 'manual',
    ...patch,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  useAppStore.setState({ tasks: [] })
})

afterEach(() => {
  vi.useRealTimers()
})

const store = () => useAppStore.getState()
const find = (id: string) => store().tasks.find((task) => task.id === id)

describe('eliminar y deshacer', () => {
  it('deshacer regresa la tarea de ese aviso aunque se haya borrado otra después', () => {
    const a = store().addTask(base({ title: 'A' }))
    const b = store().addTask(base({ title: 'B' }))
    const removedA = store().removeTask(a.id)
    store().removeTask(b.id)
    if (removedA) store().restoreTask(removedA)
    expect(find(a.id)?.title).toBe('A')
    expect(find(b.id)).toBeUndefined()
  })
})

describe('posponer', () => {
  it('no reabre una tarea completada', () => {
    const done = store().addTask(
      base({ status: 'completada', scheduledAt: atMinutes(NOW, 10 * 60).toISOString() }),
    )
    store().postponeTask(done.id, 30)
    expect(find(done.id)?.status).toBe('completada')
    expect(find(done.id)?.scheduledAt).toBe(done.scheduledAt)
  })

  it('no mueve una tarea bloqueada', () => {
    const fixed = store().addTask(
      base({ locked: true, status: 'programada', scheduledAt: atMinutes(NOW, 10 * 60).toISOString() }),
    )
    store().postponeTask(fixed.id, 30)
    store().moveTask(fixed.id, atMinutes(NOW, 15 * 60).toISOString())
    expect(find(fixed.id)?.scheduledAt).toBe(fixed.scheduledAt)
  })
})

describe('updateTask', () => {
  it('quitar la hora deja la tarea pendiente', () => {
    const task = store().addTask(
      base({ status: 'programada', scheduledAt: atMinutes(NOW, 10 * 60).toISOString() }),
    )
    store().updateTask(task.id, { scheduledAt: null })
    expect(find(task.id)?.status).toBe('pendiente')
  })
})

describe('refreshStatuses', () => {
  it('marca vencida una tarea movible cuya hora ya pasó aunque no tenga fecha límite', () => {
    const past = store().addTask(
      base({ status: 'programada', scheduledAt: atMinutes(new Date(2026, 10, 20), 10 * 60).toISOString() }),
    )
    const event = store().addTask(
      base({
        locked: true,
        status: 'programada',
        scheduledAt: atMinutes(new Date(2026, 10, 20), 10 * 60).toISOString(),
      }),
    )
    store().refreshStatuses()
    expect(find(past.id)?.status).toBe('vencida')
    // Un evento del calendario que ya pasó simplemente ocurrió: no se reacomoda.
    expect(find(event.id)?.status).toBe('programada')
  })
})

describe('scheduleAllPending', () => {
  it('no toca las tareas bloqueadas vencidas', () => {
    const fixed = store().addTask(
      base({
        locked: true,
        status: 'vencida',
        scheduledAt: atMinutes(new Date(2026, 10, 20), 10 * 60).toISOString(),
        deadline: atMinutes(new Date(2026, 10, 20), 11 * 60).toISOString(),
      }),
    )
    store().scheduleAllPending()
    expect(find(fixed.id)?.scheduledAt).toBe(fixed.scheduledAt)
  })
})

describe('applySuggestion: mover', () => {
  it('si no cabe en el día destino, no la encima con otra tarea', () => {
    const availability = store().availability
    const day = new Date(2026, 10, 26)
    // Llena el día destino completo.
    store().addTask(
      base({
        status: 'programada',
        durationMin: availability.endMin - availability.startMin,
        scheduledAt: atMinutes(day, availability.startMin).toISOString(),
      }),
    )
    const moving = store().addTask(
      base({ status: 'programada', scheduledAt: atMinutes(new Date(2026, 10, 24), 15 * 60).toISOString() }),
    )
    const moved = store().applySuggestion({
      id: 'mover',
      kind: 'mover',
      title: '',
      detail: '',
      taskId: moving.id,
      targetDateISO: '2026-11-26',
      resultPercent: 0,
    })
    expect(moved).toBe(false)
    expect(find(moving.id)?.scheduledAt).toBe(moving.scheduledAt)
  })
})

describe('datos guardados', () => {
  it('la versión anterior se migra sin perder las tareas', () => {
    const saved = {
      tasks: [{ id: 'x', title: 'Guardada' }],
      availability: { days: [1], startMin: 420, endMin: 1320 },
      authed: true,
    }
    const migrated = migratePersistedState(saved, 1) as {
      tasks: Array<{ id: string }>
      availability: { fixedBlocks: unknown[] }
      authed: boolean
    }
    expect(migrated.tasks[0].id).toBe('x')
    expect(migrated.authed).toBe(true)
    expect(migrated.availability.fixedBlocks).toEqual([])
  })
})
