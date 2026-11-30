import { describe, expect, it } from 'vitest'
import type { Task } from '../types'
import { findTask, tasksToClear } from './actions'

const NOW = new Date(2026, 10, 29, 18, 0)

function task(id: string, title: string, scheduledAt: string | null, status: Task['status'] = 'programada'): Task {
  return { id, title, scheduledAt, status, durationMin: 60 } as Task
}

const TASKS: Task[] = [
  task('a', 'Entregar el reporte de Cálculo', new Date(2026, 10, 30, 7).toISOString()),
  task('b', 'Estudiar para el examen', new Date(2026, 11, 1, 14).toISOString()),
  task('c', 'Comprar regalo', null, 'pendiente'),
  task('d', 'Ir al dentista', new Date(2026, 11, 20, 15).toISOString()),
  task('e', 'Junta de ayer', new Date(2026, 10, 28, 10).toISOString(), 'completada'),
]

describe('tasksToClear', () => {
  it('la semana: hoy y los próximos 6 días, sin tocar lo pasado ni lo lejano', () => {
    expect(tasksToClear(TASKS, NOW, { week: true, pending: false }).map((t) => t.id)).toEqual(['a', 'b'])
  })

  it('los pendientes sin acomodar', () => {
    expect(tasksToClear(TASKS, NOW, { week: false, pending: true }).map((t) => t.id)).toEqual(['c'])
  })

  it('las dos cosas', () => {
    expect(tasksToClear(TASKS, NOW, { week: true, pending: true }).map((t) => t.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('findTask', () => {
  it('encuentra por palabras del título, sin acentos', () => {
    expect(findTask(TASKS, 'reporte de calculo')?.id).toBe('a')
    expect(findTask(TASKS, 'dentista')?.id).toBe('d')
  })

  it('no adivina si no se parece', () => {
    expect(findTask(TASKS, 'lavar el coche')).toBeNull()
  })
})
