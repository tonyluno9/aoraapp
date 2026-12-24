import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '@/store/useAppStore'
import { useChatStore } from '@/store/useChatStore'
import { useVisitStore } from '@/store/useVisitStore'
import type { Task } from '../types'

const T0 = new Date('2026-12-02T16:00:00').getTime()
const MIN = 60_000
const HOME = { lat: 19.4, lng: -99.1 }
const GYM = { lat: 19.42, lng: -99.1 }
const CAFE = { lat: 19.44, lng: -99.1 }
const app = () => useAppStore.getState()
const visits = () => useVisitStore.getState().visits
const fix = (at: { lat: number; lng: number }, minute: number, extra = {}) =>
  useVisitStore.getState().observe({ ...at, accuracy: 40, timestamp: T0 + minute * MIN, speed: 0, ...extra }, T0 + minute * MIN)
const stay = (at: { lat: number; lng: number }, from = 0, to = 30) => {
  for (let minute = from; minute <= to; minute += 3) fix(at, minute)
}
const task = (patch: Partial<Task>) =>
  app().addTask({ title: 'Algo', category: 'personal', priority: 'media', status: 'programada', durationMin: 60, scheduledAt: new Date(T0).toISOString(), deadline: null, locked: false, source: 'texto', ...patch })

beforeEach(() => {
  useAppStore.setState((state) => ({
    tasks: [], arrivalMutedPlaceIds: [], availability: { ...state.availability, fixedBlocks: [] },
    places: [{ id: 'casa', name: 'Casa', kind: 'casa', radiusM: 150, ...HOME }, { id: 'gym', name: 'Gimnasio', kind: 'gimnasio', radiusM: 150, ...GYM }],
  }))
  useChatStore.getState().clear()
  useVisitStore.getState().clear()
  useVisitStore.getState().setEnabled(true)
})

describe('visitas no planeadas', () => {
  it('nota un lugar guardado una sola vez, la alarga y la dice en el chat', () => {
    stay(GYM)
    expect(visits()).toHaveLength(1)
    expect(visits()[0]).toMatchObject({ placeId: 'gym', status: 'pendiente', endAt: T0 + 30 * MIN })
    expect(useChatStore.getState().messages).toHaveLength(1)
    expect(app().tasks).toHaveLength(0)
  })

  it('no cuenta pasar por ahí, tu casa, un lugar silenciado ni una lectura imprecisa', () => {
    stay(GYM, 0, 6)
    stay(HOME, 9, 60)
    useAppStore.setState({ arrivalMutedPlaceIds: ['gym'] })
    stay(GYM, 63, 90)
    for (let minute = 93; minute < 130; minute += 3) fix(CAFE, minute, { accuracy: 180 })
    expect(visits()).toHaveLength(0)
  })

  it('no pregunta por lo que sí estaba en la agenda', () => {
    task({ placeId: 'gym' })
    stay(GYM)
    expect(visits()).toHaveLength(0)
  })

  it('una tarea o un bloque sin lugar lo explica si se parece; si no, pregunta', () => {
    const gym = task({ title: 'Entrenar', category: 'deporte' })
    stay(GYM)
    expect(visits()).toHaveLength(0)
    app().removeTask(gym.id)
    useAppStore.setState((state) => ({
      places: [...state.places, { id: 'escuela', name: 'Escuela', kind: 'escuela', radiusM: 150, ...CAFE }],
      availability: { ...state.availability, fixedBlocks: [{ id: 'b', label: 'Clases', days: [3], startMin: 960, endMin: 1200 }] },
    }))
    stay(CAFE, 33, 60)
    expect(visits()).toHaveLength(0)
    stay(GYM, 63, 90)
    expect(visits()).toHaveLength(1)
  })

  it('en un lugar desconocido, una tarea sin lugar lo explica; una en otro lugar no', () => {
    const dentist = task({ title: 'Dentista' })
    stay(CAFE)
    expect(visits()).toHaveLength(0)
    app().removeTask(dentist.id)
    task({ placeId: 'gym' })
    stay(CAFE, 33, 60)
    expect(visits()).toHaveLength(1)
  })

  it('sin la dirección de tu casa no inventa lugares desconocidos', () => {
    useAppStore.setState((state) => ({ places: state.places.filter((place) => place.id !== 'casa') }))
    stay(CAFE)
    expect(visits()).toHaveLength(0)
  })

  it('con la app cerrada en medio se une si vuelves pronto, y no si pasó mucho', () => {
    fix(GYM, 0)
    fix(GYM, 50)
    expect(visits()).toHaveLength(1)
    useVisitStore.setState({ visits: [], stay: null })
    fix(GYM, 100)
    fix(GYM, 400)
    expect(visits()).toHaveLength(0)
  })

  it('confirmar crea una tarea hecha que crece si sigues ahí; deshacer la regresa a gris', () => {
    stay(GYM)
    const undo = useVisitStore.getState().confirm(visits()[0].id)
    expect(app().tasks[0]).toMatchObject({ title: 'Gimnasio', status: 'completada', category: 'deporte', placeId: 'gym', durationMin: 30 })
    stay(GYM, 33, 60)
    expect(app().tasks[0].durationMin).toBe(60)
    undo?.()
    expect(app().tasks).toHaveLength(0)
    expect(visits()[0].status).toBe('pendiente')
  })

  it('a un lugar nuevo se le pone nombre y se recuerda', () => {
    stay(CAFE)
    const id = visits()[0].id
    expect(useVisitStore.getState().confirm(id)).toBeNull()
    const undo = useVisitStore.getState().confirm(id, { name: 'Café', kind: 'otro', save: true })
    expect(app().places.some((place) => place.name === 'Café' && place.lat === CAFE.lat)).toBe(true)
    undo?.()
    expect(app().places.some((place) => place.name === 'Café')).toBe(false)
  })

  it('descartada no vuelve; apagar y el paso de los días borran lo guardado', () => {
    stay(GYM)
    useVisitStore.getState().discard(visits()[0].id)
    stay(GYM, 33, 60)
    expect(visits().map((visit) => visit.status)).toEqual(['descartada'])
    useVisitStore.getState().prune(T0 + 5 * 86_400_000)
    expect(visits()).toHaveLength(0)
    stay(GYM)
    useVisitStore.getState().setEnabled(false)
    expect(useVisitStore.getState()).toMatchObject({ visits: [], stay: null })
  })
})
