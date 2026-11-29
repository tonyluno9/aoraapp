import { describe, expect, it } from 'vitest'
import { buildSeed } from './seed'

describe('buildSeed', () => {
  it('en domingo, las tareas "de hoy" se agendan el lunes en lugar de quedar todas sin lugar', () => {
    // Domingo 29 de noviembre de 2026, 08:00. El domingo no tiene horario.
    const seed = buildSeed(new Date(2026, 10, 29, 8, 0))
    const focus = seed.tasks.filter((task) => ['seed-26', 'seed-27', 'seed-28'].includes(task.id))
    expect(focus).toHaveLength(3)
    const placed = focus.filter((task) => task.scheduledAt !== null)
    // El lunes ya trae otra tarea del ejemplo: caben dos y la tercera queda en Pendientes.
    expect(placed.length).toBeGreaterThanOrEqual(2)
    for (const task of placed) expect(new Date(task.scheduledAt as string).getDay()).toBe(1)
  })
})
