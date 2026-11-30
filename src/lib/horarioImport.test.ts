import { describe, expect, it } from 'vitest'
import { scheduleFromImport } from './horarioImport'

describe('horario importado', () => {
  it('pasa a los bloques fijos de la bienvenida', () => {
    const schedule = scheduleFromImport([{ label: 'Clases', days: [1, 6], start: '08:00', end: '14:30' }], {
      days: [1, 2, 3, 4, 5],
      startMin: 540,
      endMin: 1080,
      blocks: [{ label: 'Trabajo', days: [1], startMin: 540, endMin: 1080 }],
    })
    expect(schedule.blocks).toEqual([{ label: 'Clases', days: [1, 6], startMin: 480, endMin: 870 }])
    expect(schedule.days).toEqual([1, 2, 3, 4, 5, 6])
  })

})
