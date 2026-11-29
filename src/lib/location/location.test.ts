import { describe, expect, it } from 'vitest'
import type { LocationReminder, Place, Task } from '@/lib/types'
import { DEFAULT_PROFILE } from '@/lib/profile'
import { atMinutes } from '@/lib/dates'
import { createArrivalTracker, distanceM, dwellMs, type GeoPlace, type PositionFix } from './arrival'
import { evaluateReminders, headingTowards } from './proximity'
import { tasksAtArrival } from './useLocationEngine'
import { planNotifications } from '@/lib/notifications/schedule'

// Escuela en un campus (radio grande) y una panadería.
const SCHOOL: GeoPlace = { id: 'escuela', lat: 19.4835, lng: -99.2457, radiusM: 250 }
const BAKERY: GeoPlace = { id: 'panaderia', lat: 19.5, lng: -99.25, radiusM: 75 }
const HOME: GeoPlace = { id: 'casa', lat: 19.51, lng: -99.26, radiusM: 100 }

const T0 = new Date(2026, 10, 30, 8, 0).getTime()
const MIN = 60 * 1000

/** Un punto a `meters` al norte del lugar. */
function near(place: GeoPlace, meters: number, at: number, extra: Partial<PositionFix> = {}): PositionFix {
  return { lat: place.lat + meters / 111320, lng: place.lng, accuracy: 30, timestamp: at, speed: 0, ...extra }
}

describe('detección de llegada (docs/06 §7.2)', () => {
  it('llega solo tras la permanencia y dos muestras dentro', () => {
    const tracker = createArrivalTracker()
    expect(tracker.update(near(SCHOOL, 80, T0), [SCHOOL])).toEqual([])
    expect(tracker.status('escuela')).toBe('posible')
    // A los 3 min todavía no: el campus (radio ≥ 250) pide 5 min.
    expect(tracker.update(near(SCHOOL, 60, T0 + 3 * MIN), [SCHOOL])).toEqual([])
    expect(dwellMs(SCHOOL)).toBe(5 * MIN)
    const events = tracker.update(near(SCHOOL, 60, T0 + 5 * MIN), [SCHOOL])
    expect(events).toEqual([{ type: 'llegada', placeId: 'escuela', at: T0 + 5 * MIN }])
    expect(tracker.status('escuela')).toBe('adentro')
    // Ya adentro, no se repite.
    expect(tracker.update(near(SCHOOL, 50, T0 + 8 * MIN), [SCHOOL])).toEqual([])
  })

  it('descarta posiciones imprecisas o viejas', () => {
    const tracker = createArrivalTracker()
    expect(tracker.update(near(HOME, 10, T0, { accuracy: 250 }), [HOME])).toEqual([])
    expect(tracker.status('casa')).toBe('fuera')
    // Una posición de hace 3 minutos no cuenta.
    expect(tracker.update(near(HOME, 10, T0), [HOME], T0 + 3 * MIN)).toEqual([])
    expect(tracker.status('casa')).toBe('fuera')
    // Precisión de 150 m en una casa de radio 100: no se puede asegurar "dentro".
    tracker.update(near(HOME, 10, T0, { accuracy: 150 }), [HOME])
    expect(tracker.status('casa')).toBe('fuera')
  })

  it('no cuenta como llegada si va de paso (rápido) ni si sale antes', () => {
    const tracker = createArrivalTracker()
    tracker.update(near(HOME, 20, T0), [HOME])
    expect(tracker.update(near(HOME, 20, T0 + 4 * MIN, { speed: 8 }), [HOME])).toEqual([])
    // Sale (más allá del radio + 75 m de histéresis): vuelve a "fuera".
    tracker.update(near(HOME, 200, T0 + 5 * MIN), [HOME])
    expect(tracker.status('casa')).toBe('fuera')
  })

  it('la salida pide dos muestras fuera separadas al menos 1 min', () => {
    const tracker = createArrivalTracker()
    tracker.update(near(HOME, 20, T0), [HOME])
    tracker.update(near(HOME, 20, T0 + 3 * MIN), [HOME])
    expect(tracker.status('casa')).toBe('adentro')
    // Dentro del margen de histéresis (radio + 75): no es salida.
    expect(tracker.update(near(HOME, 150, T0 + 4 * MIN), [HOME])).toEqual([])
    expect(tracker.update(near(HOME, 300, T0 + 5 * MIN), [HOME])).toEqual([])
    expect(tracker.update(near(HOME, 320, T0 + 5 * MIN + 30000), [HOME])).toEqual([])
    expect(tracker.update(near(HOME, 340, T0 + 6 * MIN + 1000), [HOME])).toEqual([
      { type: 'salida', placeId: 'casa', at: T0 + 6 * MIN + 1000 },
    ])
  })

  it('mide distancias en metros', () => {
    expect(Math.round(distanceM(near(HOME, 100, T0), HOME))).toBe(100)
  })
})

describe('recordatorios por lugar (docs/06 §8)', () => {
  const reminder = (patch: Partial<LocationReminder>): LocationReminder => ({
    id: 'r1',
    text: 'Comprar pan',
    placeId: 'panaderia',
    trigger: 'cerca',
    active: true,
    ...patch,
  })

  it('"cerca": dentro de 300 m con buena precisión, con enfriamiento', () => {
    const base = { history: [], places: [BAKERY], arrivals: [] }
    expect(evaluateReminders({ ...base, fix: near(BAKERY, 250, T0), reminders: [reminder({})] })).toHaveLength(1)
    expect(evaluateReminders({ ...base, fix: near(BAKERY, 400, T0), reminders: [reminder({})] })).toHaveLength(0)
    expect(
      evaluateReminders({ ...base, fix: near(BAKERY, 250, T0, { accuracy: 180 }), reminders: [reminder({})] }),
    ).toHaveLength(0)
    const recent = reminder({ lastFiredAt: new Date(T0 - 60 * MIN).toISOString() })
    expect(evaluateReminders({ ...base, fix: near(BAKERY, 100, T0), reminders: [recent] })).toHaveLength(0)
    const old = reminder({ lastFiredAt: new Date(T0 - 300 * MIN).toISOString() })
    expect(evaluateReminders({ ...base, fix: near(BAKERY, 100, T0), reminders: [old] })).toHaveLength(1)
    expect(evaluateReminders({ ...base, fix: near(BAKERY, 100, T0), reminders: [reminder({ active: false })] })).toHaveLength(0)
  })

  it('"en": solo con el evento de llegada', () => {
    const input = { history: [], places: [BAKERY], reminders: [reminder({ trigger: 'en' })], fix: near(BAKERY, 10, T0) }
    expect(evaluateReminders({ ...input, arrivals: [] })).toHaveLength(0)
    expect(evaluateReminders({ ...input, arrivals: [{ type: 'llegada', placeId: 'panaderia', at: T0 }] })).toEqual([
      { reminderId: 'r1', trigger: 'en', placeId: 'panaderia', text: 'Comprar pan' },
    ])
  })

  it('"en ruta": la distancia baja ≥ 300 m en ≥ 3 muestras y ≥ 2 min', () => {
    const history = [near(BAKERY, 1500, T0, { speed: 5 }), near(BAKERY, 1200, T0 + MIN, { speed: 5 })]
    const fix = near(BAKERY, 900, T0 + 2 * MIN, { speed: 5 })
    const fired = evaluateReminders({ fix, history, places: [BAKERY], arrivals: [], reminders: [reminder({ trigger: 'en_ruta' })] })
    expect(fired).toHaveLength(1)
    // Alejándose no cuenta; muy rápido en el tiempo tampoco.
    expect(headingTowards([near(BAKERY, 900, T0), near(BAKERY, 1200, T0 + MIN), near(BAKERY, 1500, T0 + 2 * MIN)], BAKERY)).toBe(false)
    expect(headingTowards([near(BAKERY, 1500, T0), near(BAKERY, 1200, T0 + 20000), near(BAKERY, 900, T0 + 40000)], BAKERY)).toBe(false)
  })
})

describe('al llegar y "sal ahora"', () => {
  const place: Place = { id: 'escuela', name: 'Escuela', kind: 'escuela', radiusM: 250, lat: SCHOOL.lat, lng: SCHOOL.lng }
  const home: Place = { id: 'casa', name: 'Casa', kind: 'casa', radiusM: 100, lat: HOME.lat, lng: HOME.lng }
  const task = (patch: Partial<Task>): Task => ({
    id: 't1',
    title: 'Ir a la escuela',
    category: 'escuela',
    priority: 'media',
    status: 'programada',
    durationMin: 60,
    scheduledAt: atMinutes(new Date(T0), 9 * 60).toISOString(),
    deadline: null,
    locked: false,
    source: 'texto',
    placeId: 'escuela',
    ...patch,
  })

  it('las tareas del lugar en [inicio − 45, fin + 30] son las candidatas', () => {
    const start = atMinutes(new Date(T0), 9 * 60).getTime()
    expect(tasksAtArrival([task({})], 'escuela', start - 40 * MIN)).toHaveLength(1)
    expect(tasksAtArrival([task({})], 'escuela', start - 50 * MIN)).toHaveLength(0)
    expect(tasksAtArrival([task({})], 'escuela', start + 85 * MIN)).toHaveLength(1)
    expect(tasksAtArrival([task({ status: 'completada' })], 'escuela', start)).toHaveLength(0)
  })

  it('"sal ahora" = inicio − traslado − 5 min, y "sal pronto" 5 min antes', () => {
    const items = planNotifications(
      [task({})],
      {
        profile: { ...DEFAULT_PROFILE, preferredWindows: {} },
        places: [place, home],
        transport: [{ mode: 'coche', available: true }],
        availability: { days: [1], startMin: 420, endMin: 1320, fixedBlocks: [] },
        locationReminders: [{ id: 'x', text: 'la credencial', placeId: 'escuela', trigger: 'en_ruta', active: true }],
      },
      T0,
    )
    const start = atMinutes(new Date(T0), 9 * 60).getTime()
    const leave = items.find((item) => item.kind === 'sal_ahora')!
    const soon = items.find((item) => item.kind === 'sal_pronto')!
    const reminderItem = items.find((item) => item.kind === 'recordatorio')!
    const travel = (start - leave.at) / MIN - 5
    expect(travel).toBeGreaterThanOrEqual(10)
    expect(soon.at).toBe(leave.at - 5 * MIN)
    expect(reminderItem.at).toBe(start - 10 * MIN)
    expect(leave.body).toMatch(/^Sal ahora para llegar a Escuela a las 09:00 · \d+ min en coche\. Recuerda: la credencial\.$/)
    expect(leave.key).toBe('t1:sal_ahora')
  })
})
