import { describe, expect, it } from 'vitest'
import type { Availability, Task } from './types'
import { planTasks, isHeavy } from './scheduler'
import { DEFAULT_PROFILE } from './profile'
import { toDate } from './dates'

// Lunes 23 de noviembre de 2026, 20:30: la calma empieza a las 21:00 (dormir a las 23:00).
const NOW = new Date(2026, 10, 23, 20, 30)
const AVAILABILITY: Availability = { days: [0, 1, 2, 3, 4, 5, 6], startMin: 7 * 60, endMin: 23 * 60, fixedBlocks: [] }
const PROFILE = { ...DEFAULT_PROFILE, bedtimeMin: 23 * 60, wakeMin: 7 * 60 }

function task(patch: Partial<Task>): Task {
  return {
    id: patch.id ?? 't',
    title: 'Tarea',
    category: 'escuela',
    priority: 'media',
    status: 'pendiente',
    durationMin: 60,
    scheduledAt: null,
    deadline: null,
    locked: false,
    source: 'texto',
    ...patch,
  }
}

const plan = (item: Task) => planTasks([item], [], { availability: AVAILABILITY, profile: PROFILE, from: NOW })
const hourOf = (iso: string) => toDate(iso).getHours()

describe('nada pesado antes de dormir', () => {
  it('estudiar no se pone en las 2 horas antes de dormir: pasa al día siguiente', () => {
    const [placement] = plan(task({ id: 'estudiar', title: 'Estudiar cálculo' })).placements
    expect(toDate(placement.scheduledAt).getDate()).toBe(24)
  })

  it('algo ligero sí cabe en la noche', () => {
    const [placement] = plan(task({ id: 'ropa', title: 'Doblar la ropa', category: 'personal', durationMin: 30 })).placements
    expect(toDate(placement.scheduledAt).getDate()).toBe(23)
    expect(hourOf(placement.scheduledAt)).toBeGreaterThanOrEqual(20)
  })

  it('si la fecha límite es hoy y no hay otro hueco, se pone de todos modos', () => {
    const deadline = new Date(2026, 10, 23, 23, 0).toISOString()
    const [placement] = plan(task({ id: 'entrega', title: 'Terminar el ensayo', deadline })).placements
    expect(placement).toBeDefined()
    expect(toDate(placement.scheduledAt).getDate()).toBe(23)
  })

  it('qué cuenta como pesado', () => {
    expect(isHeavy({ category: 'trabajo', durationMin: 60 })).toBe(true)
    expect(isHeavy({ category: 'escuela', durationMin: 15 })).toBe(false)
    expect(isHeavy({ category: 'deporte', durationMin: 90 })).toBe(false)
    expect(isHeavy({ category: 'trabajo', durationMin: 240, attendance: 'desatendida' })).toBe(false)
  })
})
