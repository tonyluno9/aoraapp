import { describe, expect, it } from 'vitest'
import type { Availability, Place, Task } from './types'
import { atMinutes } from './dates'
import { buildDayPlan, nextUp } from './dayPlan'
import { DEFAULT_PROFILE } from './profile'
import { computeDayCapacity, type DayCapacity } from './capacity'
import { dayPhrase, unplacedTasks, weekReview, weekSummary } from './weekInsights'

const DAY = new Date(2026, 11, 2) // miércoles 2 de diciembre de 2026

const availability: Availability = { days: [1, 2, 3, 4, 5], startMin: 8 * 60, endMin: 21 * 60, fixedBlocks: [] }
const places: Place[] = [
  { id: 'casa', name: 'Casa', kind: 'casa', radiusM: 100 },
  { id: 'escuela', name: 'Escuela', kind: 'escuela', radiusM: 250 },
]

function task(id: string, startMin: number, durationMin: number, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    category: 'escuela',
    priority: 'media',
    status: 'programada',
    durationMin,
    scheduledAt: atMinutes(DAY, startMin).toISOString(),
    deadline: null,
    locked: false,
    source: 'manual',
    ...extra,
  }
}

const ctx = { availability, profile: DEFAULT_PROFILE, places, transport: [{ mode: 'coche' as const, available: true }] }

describe('buildDayPlan', () => {
  it('deja un traslado estimado entre lugares distintos y dice si no alcanza', () => {
    const tasks = [task('a', 9 * 60, 60, { placeId: 'casa' }), task('b', 10 * 60 + 5, 60, { placeId: 'escuela' })]
    const plan = buildDayPlan(DAY, tasks, ctx)
    expect(plan.travel).toHaveLength(1)
    const leg = plan.travel[0]
    expect(leg.source).toBe('estimado')
    expect(leg.minutes).toBe(15)
    expect(leg.departMin).toBe(10 * 60 + 5 - 15)
    expect(leg.shortByMin).toBe(10)
  })

  it('usa "Google Maps" cuando el tramo está en la caché', () => {
    const tasks = [task('a', 9 * 60, 60, { placeId: 'casa' }), task('b', 12 * 60, 60, { placeId: 'escuela' })]
    const plan = buildDayPlan(DAY, tasks, { ...ctx, lookup: new Map([['casa|escuela|coche', 35]]) })
    expect(plan.travel[0]).toMatchObject({ source: 'maps', minutes: 35, shortByMin: 0 })
  })

  it('una tarea desatendida da dos bloques de la persona y un carril de máquina', () => {
    const print = task('imp', 9 * 60, 8 * 60, { attendance: 'desatendida', setupMin: 15, teardownMin: 30, placeId: 'casa' })
    const plan = buildDayPlan(DAY, [print], ctx)
    expect(plan.segments.map((item) => [item.kind, item.startMin, item.endMin])).toEqual([
      ['arrancar', 540, 555],
      ['retirar', 990, 1020],
    ])
    expect(plan.machines).toEqual([{ taskId: 'imp', title: 'imp', startMin: 540, endMin: 1020, resourceName: undefined }])
  })

  it('protege el sueño y sombrea lo que no se puede ese día', () => {
    const plan = buildDayPlan(DAY, [], {
      ...ctx,
      dayConstraints: [{ date: '2026-12-02', endMin: 20 * 60 }],
    })
    expect(plan.sleep).toEqual([
      { startMin: 0, endMin: 7 * 60, label: 'Sueño' },
      { startMin: 23 * 60, endMin: 24 * 60, label: 'Sueño' },
    ])
    expect(plan.unavailable).toEqual([{ startMin: 20 * 60, endMin: 24 * 60, label: 'No disponible' }])
  })
})

describe('nextUp', () => {
  it('da máximo dos y la hora de salida desde casa para la primera con lugar', () => {
    const tasks = [
      task('a', 10 * 60, 60, { placeId: 'escuela' }),
      task('b', 12 * 60, 30),
      task('c', 15 * 60, 30),
    ]
    const items = nextUp(atMinutes(DAY, 8 * 60), tasks, ctx)
    expect(items.map((item) => item.task.id)).toEqual(['a', 'b'])
    expect(items[0].leave?.atISO).toBe(atMinutes(DAY, 9 * 60 + 45).toISOString())
    expect(items[1].leave).toBeUndefined()
  })
})

function cap(dateISO: string, percent: number, overloaded = percent > 100): DayCapacity {
  return {
    dateISO,
    percent,
    overloaded,
    state: overloaded ? 'sobrecargado' : 'equilibrado',
    scheduledMin: percent * 6,
    taskMin: percent * 6,
    travelMin: 0,
    availableMin: 600,
    freeMin: Math.max(0, 600 - percent * 6),
    taskCount: 1,
  }
}

describe('weekSummary', () => {
  const now = new Date(2026, 11, 2, 9)
  it('la sobrecarga va primero, luego el sueño y lo que no cupo', () => {
    const summary = weekSummary(
      [cap('2026-12-02', 40), cap('2026-12-03', 112), cap('2026-12-04', 95)],
      { averageMin: 400, debtMin: 300, level: 'mal', targetMin: 480, days: 5 },
      3,
      now,
    )
    expect(summary.lines.map((line) => line.kind)).toEqual(['sobrecarga', 'sueno', 'no-cupo', 'apretado'])
    expect(summary.lines[0].text).toBe('Mañana no te cabe: vas al 112%')
    expect(summary.lines[1].text).toBe('Duermes 6 h 40 de 8 h')
    expect(summary.lines[2].text).toBe('3 tareas no cupieron')
    expect(summary.saturated).toBe(true)
  })

  it('sin nada que avisar dice cuánto queda libre', () => {
    const summary = weekSummary([cap('2026-12-02', 50), cap('2026-12-03', 50)], null, 0, now)
    expect(summary.lines).toHaveLength(1)
    expect(summary.lines[0].text).toBe('Vas bien: te quedan 10 h libres')
    expect(summary.percent).toBe(50)
  })

  it('no avisa de un día que ya pasó', () => {
    const summary = weekSummary([cap('2026-12-01', 130), cap('2026-12-02', 20)], null, 0, now)
    expect(summary.lines[0].kind).toBe('bien')
  })

  it('nombra el día', () => {
    expect(dayPhrase('2026-12-02', now)).toBe('Hoy')
    expect(dayPhrase('2026-12-05', now)).toBe('El sábado')
  })
})

describe('repaso semanal', () => {
  it('cuenta hechas, minutos por categoría, sueño y días sobrecargados', () => {
    const tasks = [
      task('a', 9 * 60, 60, { status: 'completada' }),
      task('b', 11 * 60, 90, { category: 'trabajo' }),
      { ...task('c', 0, 30), scheduledAt: null, status: 'pendiente' as const },
    ]
    const capacity = computeDayCapacity(DAY, tasks, availability)
    const review = weekReview([DAY], [capacity], tasks, [{ date: '2026-12-02', minutes: 420 }])
    expect(review.planned).toBe(2)
    expect(review.done).toBe(1)
    expect(review.minutesByCategory.escuela).toBe(60)
    expect(review.minutesByCategory.trabajo).toBe(90)
    expect(review.sleepAverageMin).toBe(420)
    expect(review.overloadedDays).toEqual([])
    expect(unplacedTasks(tasks).map((item) => item.id)).toEqual(['c'])
  })
})
