import { describe, expect, it } from 'vitest'
import { STORE_VERSION, migratePersistedState, useAppStore } from './useAppStore'

describe('migración del store v3 → v4', () => {
  it('conserva todo y agrega los recordatorios por lugar', () => {
    const saved = {
      user: { name: 'Ana', email: 'ana@correo.com', plan: 'gratis' },
      tasks: [{ id: 'x', title: 'Leer' }],
      places: [{ id: 'p1', name: 'Casa', kind: 'casa', radiusM: 100 }],
      transport: [{ mode: 'coche', available: false }],
      resources: [{ id: 'r1', name: 'Impresora 3D' }],
      sleepLogs: [{ date: '2026-11-29', minutes: 400 }],
      dayConstraints: [{ date: '2026-11-30', endMin: 1200 }],
      profile: { sleepTargetMin: 420 },
      authed: true,
      onboarded: true,
    }
    const migrated = migratePersistedState(saved, 3) as Record<string, unknown>
    expect(STORE_VERSION).toBe(5)
    expect(migrated.locationReminders).toEqual([])
    for (const key of Object.keys(saved)) {
      expect(migrated[key], key).toEqual(saved[key as keyof typeof saved])
    }
  })

  it('v4 → v5: tema del sistema y sin lugares silenciados, sin tocar lo demás', () => {
    const saved = { tasks: [{ id: 't' }], locationReminders: [], profile: { sleepTargetMin: 480 } }
    const migrated = migratePersistedState(saved, 4) as Record<string, unknown>
    expect(migrated.theme).toBe('sistema')
    expect(migrated.arrivalMutedPlaceIds).toEqual([])
    expect(migrated.tasks).toEqual(saved.tasks)
    expect(migrated.profile).toEqual(saved.profile)
  })

  it('v4 → v5 conserva un tema ya elegido', () => {
    const migrated = migratePersistedState({ theme: 'claro', arrivalMutedPlaceIds: ['p1'] }, 4) as Record<string, unknown>
    expect(migrated.theme).toBe('claro')
    expect(migrated.arrivalMutedPlaceIds).toEqual(['p1'])
  })

  it('no toca recordatorios que ya existen', () => {
    const reminders = [{ id: 'r', text: 'Pan', placeId: 'p', trigger: 'cerca', active: true }]
    const migrated = migratePersistedState({ locationReminders: reminders }, 3) as Record<string, unknown>
    expect(migrated.locationReminders).toEqual(reminders)
  })

  it('desde v1 llega hasta v4 sin perder tareas', () => {
    const migrated = migratePersistedState({ tasks: [{ id: 'a' }] }, 1) as Record<string, unknown>
    expect(migrated.tasks).toEqual([{ id: 'a' }])
    expect(migrated.locationReminders).toEqual([])
    expect(Array.isArray(migrated.places)).toBe(true)
  })

  it('las acciones de recordatorios y aplicar una frase con recordatorio por lugar', () => {
    const store = useAppStore.getState()
    store.resetDemo()
    store.applyProfileUpdates([
      { kind: 'recordatorio-lugar', text: 'El pan', placeName: 'Panadería', placeKind: 'tienda', trigger: 'cerca', placeId: 'place-pan' },
    ])
    const state = useAppStore.getState()
    expect(state.places.find((place) => place.id === 'place-pan')?.name).toBe('Panadería')
    expect(state.locationReminders).toHaveLength(1)
    const [reminder] = state.locationReminders
    expect(reminder).toMatchObject({ text: 'El pan', placeId: 'place-pan', trigger: 'cerca', active: true })
    state.updateLocationReminder(reminder.id, { active: false })
    expect(useAppStore.getState().locationReminders[0].active).toBe(false)
    useAppStore.getState().removePlace('place-pan')
    expect(useAppStore.getState().locationReminders).toEqual([])
  })
})
