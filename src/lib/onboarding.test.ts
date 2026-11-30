import { describe, expect, it } from 'vitest'
import { describeDays, placesFor, planPhrase, scheduleFor, sleepMinutes, DEFAULT_SCHEDULE } from './onboarding'
import { DEFAULT_PROFILE } from './profile'

describe('scheduleFor', () => {
  it('sin ocupación: lunes a viernes de 9 a 18', () => {
    expect(scheduleFor([])).toEqual(DEFAULT_SCHEDULE)
  })

  it('estudiante: clases de L a V de 8 a 14', () => {
    const schedule = scheduleFor(['estudiante'])
    expect(schedule.blocks).toEqual([{ label: 'Clases', days: [1, 2, 3, 4, 5], startMin: 480, endMin: 840 }])
  })

  it('dos ocupaciones suman días, horas y bloques', () => {
    const schedule = scheduleFor(['estudiante', 'turnos'])
    expect(schedule.days).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(schedule.blocks.map((block) => block.label)).toEqual(['Clases', 'Turno'])
  })
})

describe('placesFor', () => {
  it('no repite Casa', () => {
    expect(placesFor(['estudiante', 'oficina']).map((place) => place.name)).toEqual(['Casa', 'Escuela', 'Trabajo'])
  })
})

describe('describeDays y sleepMinutes', () => {
  it('describe los días como se dicen', () => {
    expect(describeDays([1, 2, 3, 4, 5])).toBe('L a V')
    expect(describeDays([0, 1, 2, 3, 4, 5, 6])).toBe('todos los días')
    expect(describeDays([1, 3, 5])).toBe('L, M y V')
  })

  it('cuenta el sueño que cruza la medianoche', () => {
    expect(sleepMinutes(23 * 60, 7 * 60)).toBe(480)
  })
})

describe('planPhrase', () => {
  it('arma tareas con la frase, sin IA', () => {
    const now = new Date(2026, 10, 30, 9, 0)
    const tasks = planPhrase(
      'El viernes voy al dentista a las 5 y el miércoles entrego el reporte',
      [],
      { availability: { ...scheduleFor(['oficina']), fixedBlocks: [] }, profile: DEFAULT_PROFILE, from: now },
      now,
    )
    expect(tasks.length).toBe(2)
    expect(tasks.every((task) => task.scheduledAt)).toBe(true)
  })
})
