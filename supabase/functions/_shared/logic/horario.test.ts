import { describe, expect, it } from 'vitest'
import { cleanHorario } from './horario'

describe('horario leído por la IA', () => {
  it('deja solo bloques válidos', () => {
    const result = cleanHorario({
      legible: true,
      blocks: [
        { label: '  Cálculo   diferencial ', days: [1, 3, 3, 9], start: '07:00', end: '09:00' },
        { label: 'Física', days: [2], start: '10:00', end: '09:00' },
        { label: 'Química', days: [], start: '10:00', end: '11:00' },
        { label: 'Inglés', days: [5], start: '7:00', end: '08:00' },
      ],
    })
    expect(result).toEqual({ legible: true, blocks: [{ label: 'Cálculo diferencial', days: [1, 3], start: '07:00', end: '09:00' }] })
  })

  it('sin bloques válidos no es legible', () => {
    expect(cleanHorario({ legible: true, blocks: [] }).legible).toBe(false)
  })
})
