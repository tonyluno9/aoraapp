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

describe('datos guardados v2 → v3', () => {
  it('llena perfil, lugares, transporte y demás sin perder lo guardado', () => {
    const saved = {
      tasks: [{ id: 'x', title: 'Guardada', status: 'programada' }],
      availability: { days: [1, 2], startMin: 480, endMin: 1200, fixedBlocks: [] },
      user: { name: 'Ana', email: 'ana@correo.com', plan: 'gratis' },
      onboarded: true,
    }
    const migrated = migratePersistedState(saved, 2) as Record<string, unknown> & {
      tasks: Array<{ id: string }>
      profile: Record<string, unknown>
      places: Array<{ name: string }>
      transport: Array<{ mode: string; available: boolean }>
    }
    expect(migrated.tasks[0].id).toBe('x')
    expect(migrated.onboarded).toBe(true)
    expect(migrated.user).toEqual(saved.user)
    expect(migrated.availability).toEqual(saved.availability)
    expect(migrated.profile).toMatchObject({
      sleepTargetMin: 480,
      bedtimeMin: 23 * 60,
      wakeMin: 7 * 60,
      travelBufferMin: 15,
      autoCompleteOnArrival: 'preguntar',
      timezone: 'America/Mexico_City',
    })
    expect(migrated.places.map((place) => place.name)).toEqual(['Casa', 'Escuela', 'Gimnasio', 'Trabajo'])
    expect(migrated.transport.map((item) => item.mode)).toEqual(['coche', 'transporte', 'pie'])
    expect(migrated.resources).toEqual([])
    expect(migrated.sleepLogs).toEqual([])
    expect(migrated.dayConstraints).toEqual([])
  })

  it('conserva un perfil parcial que ya existiera', () => {
    const migrated = migratePersistedState({ profile: { age: 30, wakeMin: 360 } }, 2) as {
      profile: Record<string, unknown>
    }
    expect(migrated.profile).toMatchObject({ age: 30, wakeMin: 360, bedtimeMin: 23 * 60 })
  })

  it('desde v1 también llega completo', () => {
    const migrated = migratePersistedState({ tasks: [] }, 1) as {
      availability: { fixedBlocks: unknown[] }
      places: unknown[]
    }
    expect(migrated.availability.fixedBlocks).toEqual([])
    expect(migrated.places).toHaveLength(4)
  })
})

describe('applyProfileUpdates', () => {
  beforeEach(() => {
    useAppStore.setState({
      transport: [
        { mode: 'coche', available: true },
        { mode: 'transporte', available: true },
      ],
      dayConstraints: [{ date: '2026-11-20', endMin: 600 }],
      resources: [],
      places: [{ id: 'place-casa', name: 'Casa', kind: 'casa', radiusM: 150 }],
    })
  })

  it('el coche en el taller deja de estar disponible hasta el día dicho y vuelve después', () => {
    const until = new Date(2026, 10, 27).toISOString()
    store().applyProfileUpdates([{ kind: 'transporte', mode: 'coche', available: false, until, note: 'en el taller' }])
    expect(store().transport.find((item) => item.mode === 'coche')).toMatchObject({ available: false, until })
    store().applyProfileUpdates([{ kind: 'transporte', mode: 'coche', available: true }])
    expect(store().transport.find((item) => item.mode === 'coche')).toMatchObject({
      available: true,
      until: undefined,
    })
  })

  it('"hoy no puedo después de las 9" se guarda para hoy y el planeador lo respeta', () => {
    store().applyProfileUpdates([{ kind: 'disponibilidad-dia', date: '2026-11-23', endMin: 9 * 60 }])
    // La restricción de un día pasado se limpió de paso.
    expect(store().dayConstraints).toEqual([{ date: '2026-11-23', endMin: 9 * 60 }])
    const pending = store().addTask(base({ durationMin: 60 }))
    store().scheduleAllPending()
    // A las 8:00, con la holgura, lo primero sería 8:15–9:15: ya no cabe hoy.
    expect(new Date(find(pending.id)?.scheduledAt as string).getDate()).toBe(24)
  })

  it('sueño, despertar, edad, límite de un recurso y lugar nuevo', () => {
    store().applyProfileUpdates([
      { kind: 'sueno', sleepTargetMin: 450 },
      { kind: 'despertar', wakeMin: 360 },
      { kind: 'edad', age: 22 },
      { kind: 'limite-recurso', resourceName: 'Claude', untilMin: 900, date: '2026-11-23' },
      { kind: 'lugar', name: 'Panadería', placeKind: 'tienda', known: false },
      { kind: 'lugar', name: 'casa', placeKind: 'casa', known: false },
    ])
    expect(store().profile).toMatchObject({ sleepTargetMin: 450, wakeMin: 360, age: 22 })
    expect(store().resources).toHaveLength(1)
    expect(store().resources[0]).toMatchObject({
      name: 'Claude',
      limits: [{ date: '2026-11-23', untilMin: 900 }],
    })
    // "casa" ya existía: no se duplica.
    expect(store().places.map((place) => place.name)).toEqual(['Casa', 'Panadería'])

    // Un segundo límite para el mismo recurso reemplaza el de ese día.
    store().applyProfileUpdates([
      { kind: 'limite-recurso', resourceName: 'claude', untilMin: 960, date: '2026-11-23' },
    ])
    expect(store().resources[0].limits).toEqual([{ date: '2026-11-23', untilMin: 960 }])
    store().setProfile({ sleepTargetMin: 480, wakeMin: 420, age: undefined })
  })
})

describe('perfil, lugares, recursos y sueño', () => {
  it('quitar un lugar lo desliga de las tareas', () => {
    const place = store().addPlace({ name: 'Biblioteca', kind: 'escuela', radiusM: 100 })
    const task = store().addTask(base({ placeId: place.id }))
    store().updatePlace(place.id, { address: 'Av. Siempre Viva 1' })
    expect(store().places.find((item) => item.id === place.id)?.address).toBe('Av. Siempre Viva 1')
    store().removePlace(place.id)
    expect(find(task.id)?.placeId).toBeUndefined()
    expect(store().places.some((item) => item.id === place.id)).toBe(false)
  })

  it('setTransport agrega o cambia un medio', () => {
    store().setTransport('bici', { available: true })
    store().setTransport('coche', { available: false, note: 'sin gasolina' })
    expect(store().transport.find((item) => item.mode === 'bici')?.available).toBe(true)
    expect(store().transport.find((item) => item.mode === 'coche')).toMatchObject({
      available: false,
      note: 'sin gasolina',
    })
  })

  it('recursos: agregar, cambiar y quitar', () => {
    const printer = store().addResource({ name: 'Impresora 3D', placeId: 'place-casa' })
    const job = store().addTask(base({ resourceId: printer.id, attendance: 'desatendida', durationMin: 480 }))
    store().updateResource(printer.id, { name: 'Prusa' })
    expect(store().resources.find((item) => item.id === printer.id)?.name).toBe('Prusa')
    store().removeResource(printer.id)
    expect(find(job.id)?.resourceId).toBeUndefined()
  })

  it('logSleep guarda un registro por día', () => {
    useAppStore.setState({ sleepLogs: [] })
    store().logSleep('2026-11-22', 420)
    store().logSleep('2026-11-22', 450)
    store().logSleep('2026-11-21', 480)
    expect(store().sleepLogs).toEqual([
      { date: '2026-11-21', minutes: 480 },
      { date: '2026-11-22', minutes: 450 },
    ])
  })

  it('setProfile cambia solo lo indicado', () => {
    store().setProfile({ bedtimeMin: 22 * 60 })
    expect(store().profile.bedtimeMin).toBe(22 * 60)
    expect(store().profile.timezone).toBe('America/Mexico_City')
    store().setProfile({ bedtimeMin: 23 * 60 })
  })

  it('expandRecurrences crea las repeticiones una sola vez', () => {
    store().addTask(
      base({ status: 'programada', recurrence: 'diaria', scheduledAt: atMinutes(NOW, 19 * 60).toISOString() }),
    )
    store().expandRecurrences(3)
    store().expandRecurrences(3)
    expect(store().tasks).toHaveLength(4)
  })
})
