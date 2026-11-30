import { describe, expect, it } from 'vitest'
import type { SleepLog, Task } from './types'
import { addDays, atMinutes } from './dates'
import {
  bestDayOf,
  closingLine,
  compactDuration,
  favoriteOf,
  focusComparison,
  normalizeTitle,
  rangeLabel,
  shareStats,
  shareText,
  signedDelta,
  sleepHeadline,
  sleepOf,
  weekRewind,
} from './weekRewind'

// Lunes 23 de noviembre de 2026.
const MONDAY = new Date(2026, 10, 23, 6, 0)
const TARGET = 8 * 60

let counter = 0
function task(dayOffset: number, patch: Partial<Task> = {}): Task {
  counter += 1
  return {
    id: `t-${counter}`,
    title: `Tarea ${counter}`,
    category: 'escuela',
    priority: 'media',
    status: 'programada',
    durationMin: 60,
    scheduledAt: atMinutes(addDays(MONDAY, dayOffset), 10 * 60).toISOString(),
    deadline: null,
    locked: false,
    source: 'manual',
    ...patch,
  }
}

const done = (dayOffset: number, patch: Partial<Task> = {}) => task(dayOffset, { status: 'completada', ...patch })

function nights(minutes: Array<number | null>): SleepLog[] {
  return minutes.flatMap((value, index) =>
    value === null ? [] : [{ date: `2026-11-${String(23 + index).padStart(2, '0')}`, minutes: value }],
  )
}

describe('weekRewind', () => {
  it('cuenta lo cumplido por día y en la semana, sin tareas de otras semanas', () => {
    const tasks = [
      done(0),
      done(0, { durationMin: 30 }),
      task(0),
      done(3, { durationMin: 90 }),
      task(5),
      done(7), // lunes siguiente
      task(-1, { status: 'completada' }), // domingo anterior
      { ...task(1), scheduledAt: null }, // sin agendar
    ]
    const rewind = weekRewind({ anchor: addDays(MONDAY, 2), tasks, sleepLogs: [], sleepTargetMin: TARGET })

    expect(rewind.start).toBe('2026-11-23')
    expect(rewind.end).toBe('2026-11-29')
    expect(rewind.totals).toEqual({ planned: 5, done: 3, focusMin: 180, plannedMin: 300 })
    expect(rewind.days.map((day) => day.done)).toEqual([2, 0, 0, 1, 0, 0, 0])
    expect(rewind.days[0]).toMatchObject({ planned: 3, done: 2, doneMin: 90 })
    expect(rewind.hasRewind).toBe(true)
  })

  it('cuenta solo el tiempo de la persona en las tareas desatendidas', () => {
    const tasks = [done(1, { attendance: 'desatendida', durationMin: 480, setupMin: 10, teardownMin: 15 })]
    const rewind = weekRewind({ anchor: MONDAY, tasks, sleepLogs: [], sleepTargetMin: TARGET })
    expect(rewind.totals.focusMin).toBe(25)
  })

  it('reparte los minutos planeados y cumplidos por categoría', () => {
    const tasks = [done(0, { category: 'trabajo', durationMin: 45 }), task(1, { category: 'trabajo', durationMin: 30 })]
    const rewind = weekRewind({ anchor: MONDAY, tasks, sleepLogs: [], sleepTargetMin: TARGET })
    expect(rewind.categories.find((item) => item.category === 'trabajo')).toEqual({
      category: 'trabajo',
      plannedMin: 75,
      doneMin: 45,
    })
    expect(rewind.categories.find((item) => item.category === 'salud')).toEqual({
      category: 'salud',
      plannedMin: 0,
      doneMin: 0,
    })
  })

  it('sin nada cumplido no hay Rewind, ni favorito ni mejor día', () => {
    const rewind = weekRewind({ anchor: MONDAY, tasks: [task(0), task(2)], sleepLogs: [], sleepTargetMin: TARGET })
    expect(rewind.hasRewind).toBe(false)
    expect(rewind.favorite).toBeNull()
    expect(rewind.bestDay).toBeNull()
    expect(rewind.previous).toBeNull()
  })

  it('compara con la semana anterior solo si tuvo algo agendado', () => {
    const tasks = [done(0), done(1), done(-7), task(-6)]
    const rewind = weekRewind({
      anchor: MONDAY,
      tasks,
      sleepLogs: [{ date: '2026-11-17', minutes: 420 }],
      sleepTargetMin: TARGET,
    })
    expect(rewind.previous).toEqual({ planned: 2, done: 1, focusMin: 60, plannedMin: 120, sleepAverageMin: 420 })
    expect(focusComparison(rewind)).toBe('1 h más que la semana pasada.')
    expect(rewind.closing).toBe('Hiciste más que la semana pasada. Así se ve el avance.')

    const alone = weekRewind({ anchor: MONDAY, tasks: [done(0)], sleepLogs: [], sleepTargetMin: TARGET })
    expect(alone.previous).toBeNull()
    expect(focusComparison(alone)).toBeNull()
  })
})

describe('favoriteOf', () => {
  it('elige la actividad que se repitió, aunque cambien mayúsculas y acentos', () => {
    const favorite = favoriteOf([
      done(0, { title: 'Programar', category: 'trabajo', durationMin: 90 }),
      done(1, { title: 'programar ', category: 'trabajo', durationMin: 60 }),
      done(2, { title: 'Programár', category: 'trabajo', durationMin: 30 }),
      done(3, { title: 'Correr', category: 'deporte' }),
      done(4, { title: 'Correr', category: 'deporte' }),
    ])
    expect(favorite).toEqual({ kind: 'actividad', label: 'Programar', category: 'trabajo', count: 3, minutes: 180 })
  })

  it('sin repeticiones, usa la categoría con más tiempo', () => {
    const favorite = favoriteOf([
      done(0, { title: 'Leer', category: 'escuela', durationMin: 30 }),
      done(1, { title: 'Junta', category: 'trabajo', durationMin: 90 }),
      done(2, { title: 'Correo', category: 'trabajo', durationMin: 20 }),
    ])
    expect(favorite).toEqual({ kind: 'categoria', label: 'Trabajo', category: 'trabajo', count: 2, minutes: 110 })
  })

  it('normaliza títulos', () => {
    expect(normalizeTitle('  Ir   al Gimnasio ')).toBe('ir al gimnasio')
    expect(normalizeTitle('Natación')).toBe('natacion')
  })
})

describe('bestDayOf', () => {
  const day = (dateISO: string, done: number, doneMin: number) => ({ dateISO, planned: done, done, doneMin })

  it('gana el de más tareas; en empate, el de más minutos y luego el primero', () => {
    expect(bestDayOf([day('2026-11-23', 2, 60), day('2026-11-24', 3, 30)])?.dateISO).toBe('2026-11-24')
    expect(bestDayOf([day('2026-11-23', 2, 60), day('2026-11-24', 2, 90)])?.dateISO).toBe('2026-11-24')
    expect(bestDayOf([day('2026-11-23', 2, 60), day('2026-11-24', 2, 60)])?.dateISO).toBe('2026-11-23')
  })

  it('sin tareas cumplidas no hay mejor día', () => {
    expect(bestDayOf([day('2026-11-23', 0, 0)])).toBeNull()
  })
})

describe('sleepOf', () => {
  const week = Array.from({ length: 7 }, (_, index) => addDays(MONDAY, index))

  it('sin registros no inventa un veredicto', () => {
    const sleep = sleepOf(week, [], TARGET)
    expect(sleep.verdict).toBe('sin-datos')
    expect(sleep.averageMin).toBeNull()
    expect(sleepHeadline(sleep)).toBe('Esta semana no registraste tu sueño')
  })

  it('toda la semana dentro de la meta (con 30 min de tolerancia)', () => {
    const sleep = sleepOf(week, nights([480, 470, 450, 500, 480, 490, 455]), TARGET)
    expect(sleep).toMatchObject({ logged: 7, onTarget: 7, verdict: 'bien' })
    expect(sleepHeadline(sleep)).toBe('Dormiste bien toda la semana')
  })

  it('distingue "las noches que registraste" de toda la semana', () => {
    const sleep = sleepOf(week, nights([480, null, 470, null, null, null, null]), TARGET)
    expect(sleepHeadline(sleep)).toBe('Dormiste bien todas las noches que registraste')
  })

  it('casi y corto según las noches cortas', () => {
    expect(sleepOf(week, nights([480, 400, 480, 480, 400, 480, 480]), TARGET).verdict).toBe('casi')
    expect(sleepOf(week, nights([400, 400, 400, 480, 480, 480, 480]), TARGET).verdict).toBe('corto')
    expect(sleepOf(week, nights([400, 400, null, null, null, null, null]), TARGET).averageMin).toBe(400)
  })
})

describe('textos', () => {
  it('rango de fechas dentro y entre meses', () => {
    expect(rangeLabel('2026-11-23', '2026-11-29')).toBe('23 al 29 de nov')
    expect(rangeLabel('2026-11-30', '2026-12-06')).toBe('30 de nov al 6 de dic')
  })

  it('duraciones cortas para cifras grandes', () => {
    expect(compactDuration(265)).toBe('4 h 25')
    expect(compactDuration(120)).toBe('2 h')
    expect(compactDuration(38)).toBe('38 min')
  })

  it('diferencias con signo', () => {
    expect(signedDelta(5, 3)).toBe('+2')
    expect(signedDelta(3, 5)).toBe('−2')
    expect(signedDelta(4, 4)).toBe('igual')
  })

  it('la frase de cierre sale de las cifras', () => {
    const base = { previous: null, favorite: null, sleep: sleepOf([MONDAY], [], TARGET) }
    expect(closingLine({ ...base, totals: { planned: 10, done: 10, focusMin: 600, plannedMin: 600 } })).toBe(
      'Cumpliste casi todo lo que te propusiste.',
    )
    expect(closingLine({ ...base, totals: { planned: 0, done: 0, focusMin: 0, plannedMin: 0 } })).toMatch(/en blanco/)
  })

  it('la tarjeta y el texto para compartir usan solo cifras reales', () => {
    const rewind = weekRewind({
      anchor: MONDAY,
      tasks: [done(3, { title: 'Programar', category: 'trabajo', durationMin: 120 }), done(3, { title: 'Programar', category: 'trabajo', durationMin: 25 })],
      sleepLogs: [],
      sleepTargetMin: TARGET,
    })
    expect(shareStats(rewind)).toEqual([
      { label: 'Concentración', value: '2 h 25', measured: true },
      { label: 'Mejor día', value: 'Jueves', measured: false },
      { label: 'Lo que más hice', value: 'Programar', measured: false },
      { label: 'Noches bien dormidas', value: 'Sin registro', measured: false },
    ])
    expect(shareText(rewind)).toBe(
      'Mi semana con AORA (23 al 29 de nov):\n2 actividades cumplidas, 2 h 25 de concentración.\nLo que más hice: Programar.',
    )
  })
})
