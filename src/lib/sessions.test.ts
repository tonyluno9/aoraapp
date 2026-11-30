import { describe, expect, it } from 'vitest'
import { shouldSplit, splitLongTasks } from './sessions'
import type { ParsedTask } from './parser'

// Lunes 30 de noviembre de 2026, 8:00.
const NOW = new Date(2026, 10, 30, 8, 0)
function task(patch: Partial<ParsedTask>): ParsedTask {
  return {
    id: 't', title: 'Tarea', category: 'escuela', priority: 'media', durationMin: 60, scheduledAt: null,
    deadline: null, preferredDay: null, raw: '', ...patch,
  }
}

describe('sesiones de estudio y trabajo', () => {
  it('"estudiar 6 horas para el examen del jueves" son 4 sesiones del lunes al miércoles', () => {
    const sessions = splitLongTasks(
      [task({ title: 'Estudiar para examen de cálculo', durationMin: 360, deadline: new Date(2026, 11, 3, 23, 59).toISOString() })],
      NOW,
    )
    expect(sessions).toHaveLength(4)
    expect(sessions.reduce((sum, item) => sum + item.durationMin, 0)).toBe(360)
    expect(sessions.map((item) => new Date(item.preferredDay as string).getDate())).toEqual([30, 1, 1, 2])
    expect(sessions[0].title).toBe('Estudiar para examen de cálculo · sesión 1 de 4')
  })

  it('no parte turnos, fiestas, máquinas, tareas con hora ni las cortas', () => {
    expect(shouldSplit(task({ title: 'Turno en el hospital', durationMin: 480 }))).toBe(false)
    expect(shouldSplit(task({ title: 'Fiesta de cumpleaños', durationMin: 300 }))).toBe(false)
    expect(shouldSplit(task({ title: 'Imprimir maqueta', durationMin: 480, attendance: 'desatendida' }))).toBe(false)
    expect(shouldSplit(task({ title: 'Estudiar', durationMin: 240, scheduledAt: NOW.toISOString() }))).toBe(false)
    expect(shouldSplit(task({ title: 'Estudiar', durationMin: 120 }))).toBe(false)
    expect(shouldSplit(task({ title: 'Terminar ensayo de historia', durationMin: 180 }))).toBe(true)
  })
})

describe('lo que ya está en su horario no se duplica', () => {
  const blocks = [
    { label: 'Entrenamiento', days: [2, 4], startMin: 1020, endMin: 1140 },
    { label: 'Trabajo en la tienda', days: [6], startMin: 540, endMin: 900 },
  ]
  it('quita el entrenamiento del martes a las 5 y el trabajo del sábado, deja lo demás', async () => {
    const { dropFixedDuplicates } = await import('./sessions')
    const at = (d: number, h: number) => new Date(2026, 10, 30 + d, h, 0).toISOString()
    const items = [
      task({ title: 'Entrenamiento', scheduledAt: at(1, 17) }),
      task({ title: 'Trabajo en la tienda', scheduledAt: at(5, 9) }),
      task({ title: 'Entrenamiento extra', scheduledAt: at(3, 7) }),
      task({ title: 'Examen de contabilidad', preferredDay: at(4, 0) }),
    ]
    const { kept, dropped } = dropFixedDuplicates(items, blocks)
    expect(dropped.map((item) => item.title)).toEqual(['Entrenamiento', 'Trabajo en la tienda'])
    expect(kept.map((item) => item.title)).toEqual(['Entrenamiento extra', 'Examen de contabilidad'])
  })
})
