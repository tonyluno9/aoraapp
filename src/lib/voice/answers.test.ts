import { describe, expect, it } from 'vitest'
import type { Task } from '../types'
import { DEFAULT_PROFILE } from '../profile'
import { answerFor, type AnswerState } from './answers'
import { matchChoice } from './actions'
import { parseVoiceCommand } from './commands'

// Domingo 29 de noviembre de 2026, 18:00.
const NOW = new Date(2026, 10, 29, 18, 0)

function task(id: string, title: string, at: Date | null, status: Task['status'] = 'programada'): Task {
  return {
    id,
    title,
    category: 'escuela',
    priority: 'media',
    status,
    durationMin: 60,
    scheduledAt: at ? at.toISOString() : null,
    deadline: null,
    locked: false,
    source: 'texto',
  }
}

const STATE: AnswerState = {
  tasks: [
    task('a', 'Entregar el reporte', new Date(2026, 10, 30, 7, 0)),
    task('b', 'Estudiar para el examen', new Date(2026, 10, 30, 16, 0)),
    task('c', 'Comprar regalo', null, 'pendiente'),
  ],
  availability: { days: [0, 1, 2, 3, 4, 5, 6], startMin: 7 * 60, endMin: 22 * 60, fixedBlocks: [] },
  profile: DEFAULT_PROFILE,
  places: [],
  transport: [],
  resources: [],
  sleepLogs: [],
  dayConstraints: [],
}

const ask = (text: string) => {
  const intent = parseVoiceCommand(text, NOW)
  if (intent.kind !== 'answer') throw new Error(`no es pregunta: ${intent.kind}`)
  return answerFor(intent, STATE, NOW)
}

describe('answerFor', () => {
  it('qué tienes mañana, con horas', () => {
    expect(ask('¿qué tengo mañana?')).toBe('Mañana tienes 2 tareas: Entregar el reporte a las 07:00 y Estudiar para el examen a las 16:00.')
  })

  it('qué sigue', () => {
    expect(ask('qué sigue')).toMatch(/^Sigue Entregar el reporte, mañana a las 07:00\./)
  })

  it('pendientes sin acomodar', () => {
    expect(ask('¿cuántos pendientes tengo?')).toBe('Tienes un pendiente sin acomodar: Comprar regalo.')
  })

  it('sueño sin registros', () => {
    expect(ask('¿cómo voy de sueño?')).toMatch(/^Todavía no tengo registros de tu sueño/)
  })

  it('cómo vas y la sobrecarga', () => {
    expect(ask('¿cómo voy?')).toMatch(/^Vas al \d+% de tu semana/)
    expect(ask('¿qué pasa si me saturo?')).toMatch(/te propongo qué mover/)
  })
})

describe('matchChoice', () => {
  const labels = ['Cambiar la app', 'Anotarlo como tarea']
  it('por orden o por palabras', () => {
    expect(matchChoice('la primera', labels)).toBe(0)
    expect(matchChoice('anótalo como tarea', labels)).toBe(1)
    expect(matchChoice('cambiar la app', labels)).toBe(0)
    expect(matchChoice('quién sabe', labels)).toBeNull()
  })
})
