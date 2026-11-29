import { describe, expect, it } from 'vitest'
import type { Availability, Task } from './types'
import { freeSlotsForDay, scheduleTasks } from './scheduler'
import { computeDayCapacity, dayAvailableMinutes, overloadSuggestions } from './capacity'
import { atMinutes, minutesOfDay } from './dates'

// Lunes 23 de noviembre de 2026, 06:00.
const MONDAY = new Date(2026, 10, 23, 6, 0)

const AVAILABILITY: Availability = {
  days: [1, 2, 3, 4, 5, 6],
  startMin: 7 * 60,
  endMin: 22 * 60,
  fixedBlocks: [{ id: 'clases', label: 'Clases', days: [1, 2, 3, 4, 5], startMin: 9 * 60, endMin: 14 * 60 }],
}

let counter = 0
function task(patch: Partial<Task> = {}): Task {
  counter += 1
  return {
    id: `t${counter}`,
    title: `Tarea ${counter}`,
    category: 'personal',
    priority: 'media',
    status: 'pendiente',
    durationMin: 60,
    scheduledAt: null,
    deadline: null,
    locked: false,
    source: 'manual',
    ...patch,
  }
}

describe('scheduleTasks', () => {
  it('deja holgura antes de un bloque fijo', () => {
    const result = scheduleTasks([task({ durationMin: 120 })], [], AVAILABILITY, MONDAY)
    const start = minutesOfDay(result.placements[0].scheduledAt)
    // 07:00–09:00 pegaría con Clases a las 09:00; sin hueco suficiente se va después de clases.
    expect(start).toBeGreaterThanOrEqual(14 * 60 + 10)
  })

  it('pone primero una tarea vencida que una con fecha futura', () => {
    const late = task({ status: 'vencida', priority: 'alta', deadline: null })
    const later = task({
      priority: 'baja',
      deadline: atMinutes(new Date(2026, 10, 25), 23 * 60 + 59).toISOString(),
    })
    const result = scheduleTasks([later, late], [], AVAILABILITY, MONDAY)
    const order = result.placements.map((item) => item.taskId)
    expect(order[0]).toBe(late.id)
  })

  it('nunca mueve una tarea bloqueada', () => {
    const fixed = task({ locked: true })
    const result = scheduleTasks([fixed], [], AVAILABILITY, MONDAY)
    expect(result.placements).toHaveLength(0)
  })
})

describe('capacity', () => {
  it('no resta dos veces los bloques fijos que se enciman', () => {
    const overlapping: Availability = {
      ...AVAILABILITY,
      fixedBlocks: [
        { id: 'a', label: 'A', days: [1], startMin: 9 * 60, endMin: 12 * 60 },
        { id: 'b', label: 'B', days: [1], startMin: 11 * 60, endMin: 13 * 60 },
      ],
    }
    // 15 h de horario menos 4 h ocupadas (9 a 13).
    expect(dayAvailableMinutes(MONDAY, overlapping)).toBe(11 * 60)
    const slots = freeSlotsForDay(MONDAY, [], overlapping)
    expect(slots.reduce((sum, slot) => sum + slot.endMin - slot.startMin, 0)).toBeLessThanOrEqual(
      11 * 60,
    )
  })

  it('un día apenas pasado de su tiempo no se muestra como 100%', () => {
    const tiny: Availability = { ...AVAILABILITY, fixedBlocks: [], startMin: 0, endMin: 600 }
    const busy = task({ status: 'programada', durationMin: 601, scheduledAt: atMinutes(MONDAY, 0).toISOString() })
    const capacity = computeDayCapacity(MONDAY, [busy], tiny)
    expect(capacity.overloaded).toBe(true)
    expect(capacity.percent).toBeGreaterThan(100)
  })

  it('no sugiere mover una tarea a un día después de su fecha límite', () => {
    const deadline = atMinutes(MONDAY, 23 * 60 + 59).toISOString()
    const tasks = [
      task({ status: 'programada', durationMin: 300, scheduledAt: atMinutes(MONDAY, 14 * 60).toISOString(), deadline }),
      task({ status: 'programada', durationMin: 300, scheduledAt: atMinutes(MONDAY, 7 * 60).toISOString(), deadline, priority: 'alta' }),
    ]
    const suggestions = overloadSuggestions(MONDAY, tasks, AVAILABILITY)
    expect(suggestions.find((item) => item.kind === 'mover')).toBeUndefined()
  })

  it('no propone eliminar una tarea que ya se propuso mover o recortar', () => {
    const only = task({ status: 'programada', durationMin: 700, scheduledAt: atMinutes(MONDAY, 7 * 60).toISOString() })
    const suggestions = overloadSuggestions(MONDAY, [only], AVAILABILITY)
    const removal = suggestions.find((item) => item.kind === 'eliminar')
    const others = suggestions.filter((item) => item.kind !== 'eliminar').map((item) => item.taskId)
    expect(removal && others.includes(removal.taskId)).toBeFalsy()
  })
})

describe('findPresenceClash', () => {
  it('una impresión desatendida durante las clases no choca; solo cuentan arranque y recoger', async () => {
    const { findPresenceClash } = await import('./scheduler')
    const friday = new Date(2026, 11, 4)
    const job = {
      scheduledAt: atMinutes(friday, 7 * 60).toISOString(),
      durationMin: 8 * 60,
      attendance: 'desatendida' as const,
      setupMin: 15,
      teardownMin: 15,
    }
    expect(findPresenceClash(job, [], AVAILABILITY)).toBeNull()
    // Si el recoger cae en plena clase, sí avisa.
    const late = { ...job, scheduledAt: atMinutes(friday, 8 * 60).toISOString(), durationMin: 3 * 60 }
    expect(findPresenceClash(late, [], AVAILABILITY)).toMatch(/Clases/)
  })
})
