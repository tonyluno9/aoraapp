import { describe, expect, it } from 'vitest'
import type { Availability, SleepLog, Task } from './types'
import {
  computeDayCapacity,
  dayTravelMinutes,
  sleepStatus,
  weekSaturation,
  type DayCapacity,
} from './capacity'
import { atMinutes } from './dates'
import { DEFAULT_PROFILE } from './profile'

// Lunes 23 de noviembre de 2026.
const MONDAY = new Date(2026, 10, 23, 6, 0)
const AVAILABILITY: Availability = { days: [1, 2, 3, 4, 5, 6], startMin: 7 * 60, endMin: 22 * 60, fixedBlocks: [] }

let counter = 0
function task(patch: Partial<Task> = {}): Task {
  counter += 1
  return {
    id: `c${counter}`,
    title: `Tarea ${counter}`,
    category: 'personal',
    priority: 'media',
    status: 'programada',
    durationMin: 60,
    scheduledAt: atMinutes(MONDAY, 8 * 60).toISOString(),
    deadline: null,
    locked: false,
    source: 'manual',
    ...patch,
  }
}

describe('carga del día', () => {
  it('cuenta el traslado entre lugares distintos', () => {
    const tasks = [
      task({ placeId: 'escuela', scheduledAt: atMinutes(MONDAY, 8 * 60).toISOString() }),
      task({ placeId: 'gym', scheduledAt: atMinutes(MONDAY, 10 * 60).toISOString() }),
      // Sin lugar: no agrega traslado.
      task({ scheduledAt: atMinutes(MONDAY, 12 * 60).toISOString() }),
    ]
    const capacity = computeDayCapacity(MONDAY, tasks, AVAILABILITY)
    expect(capacity.travelMin).toBe(15)
    expect(capacity.taskMin).toBe(180)
    expect(capacity.scheduledMin).toBe(195)
    expect(capacity.percent).toBe(Math.round((195 / 900) * 100))
  })

  it('cuenta el traslado desde un bloque fijo con lugar y usa el traslado del perfil', () => {
    const availability: Availability = {
      ...AVAILABILITY,
      fixedBlocks: [{ id: 'clases', label: 'Clases', days: [1], startMin: 9 * 60, endMin: 14 * 60, placeId: 'escuela' }],
    }
    const tasks = [task({ placeId: 'gym', scheduledAt: atMinutes(MONDAY, 15 * 60).toISOString() })]
    expect(dayTravelMinutes(MONDAY, tasks, availability, { bufferMin: 25 })).toBe(25)
  })

  it('usa los traslados del planeador si vienen', () => {
    const tasks = [task({ placeId: 'escuela' }), task({ placeId: 'gym', scheduledAt: atMinutes(MONDAY, 10 * 60).toISOString() })]
    const travelBlocks = [
      { fromPlaceId: 'escuela', toPlaceId: 'gym', startISO: atMinutes(MONDAY, 9 * 60 + 30).toISOString(), minutes: 35, mode: 'coche' as const },
      { fromPlaceId: 'gym', toPlaceId: 'casa', startISO: atMinutes(new Date(2026, 10, 24), 9 * 60).toISOString(), minutes: 99, mode: 'coche' as const },
    ]
    expect(computeDayCapacity(MONDAY, tasks, AVAILABILITY, { travelBlocks }).travelMin).toBe(35)
  })

  it('una tarea desatendida solo carga arrancar y retirar', () => {
    const print = task({ durationMin: 8 * 60, attendance: 'desatendida', setupMin: 15, teardownMin: 20 })
    const capacity = computeDayCapacity(MONDAY, [print, task()], AVAILABILITY)
    expect(capacity.taskMin).toBe(35 + 60)
  })
})

describe('sleepStatus', () => {
  const logs = (minutes: number[]): SleepLog[] =>
    minutes.map((value, index) => ({ date: `2026-11-${String(16 + index).padStart(2, '0')}`, minutes: value }))
  const today = new Date(2026, 10, 22, 9, 0)

  it('bien, regular y mal según el promedio contra la meta', () => {
    expect(sleepStatus(logs([480, 470, 460, 480, 475, 470, 480]), DEFAULT_PROFILE, today).level).toBe('bien')
    expect(sleepStatus(logs([420, 420, 420, 420, 420, 420, 420]), DEFAULT_PROFILE, today).level).toBe('regular')
    const bad = sleepStatus(logs([360, 360, 360, 360, 360, 360, 360]), DEFAULT_PROFILE, today)
    expect(bad).toMatchObject({ level: 'mal', averageMin: 360, debtMin: 7 * 120, days: 7 })
  })

  it('usa solo los últimos 7 registros hasta hoy', () => {
    const many: SleepLog[] = [
      { date: '2026-11-10', minutes: 100 },
      ...logs([480, 480, 480, 480, 480, 480, 480]),
      { date: '2026-11-30', minutes: 100 },
    ]
    expect(sleepStatus(many, DEFAULT_PROFILE, today)).toMatchObject({ averageMin: 480, debtMin: 0, days: 7 })
  })

  it('sin registros no dice que duermes mal', () => {
    expect(sleepStatus([], DEFAULT_PROFILE, today)).toMatchObject({ level: 'bien', days: 0 })
  })
})

describe('weekSaturation', () => {
  const day = (percent: number, overloaded = false, index = 0): DayCapacity => ({
    dateISO: `2026-11-${23 + index}`,
    percent,
    state: 'equilibrado',
    overloaded,
    scheduledMin: 0,
    taskMin: 0,
    travelMin: 0,
    availableMin: 600,
    freeMin: 0,
    taskCount: 0,
  })

  it('no está saturada con días holgados y buen sueño', () => {
    const days = [50, 60, 95, 92, 40, 30, 20].map((value, index) => day(value, false, index))
    expect(weekSaturation(days)).toEqual({ saturated: false, reasons: [] })
  })

  it('tres días al 90% o más la saturan', () => {
    const days = [95, 90, 91, 40, 30, 20, 10].map((value, index) => day(value, false, index))
    const result = weekSaturation(days)
    expect(result.saturated).toBe(true)
    expect(result.reasons[0]).toContain('3 de los próximos 7 días')
  })

  it('un día sobrecargado la satura', () => {
    const days = [50, 118, 40].map((value, index) => day(value, value > 100, index))
    const result = weekSaturation(days)
    expect(result.saturated).toBe(true)
    expect(result.reasons[0]).toContain('martes')
  })

  it('dormir mal la satura', () => {
    const sleep = sleepStatus(
      Array.from({ length: 7 }, (_, index) => ({ date: `2026-11-1${index}`, minutes: 300 })),
      DEFAULT_PROFILE,
      new Date(2026, 10, 22),
    )
    const result = weekSaturation([day(20)], sleep)
    expect(result.saturated).toBe(true)
    expect(result.reasons[0]).toContain('5 h')
  })
})
