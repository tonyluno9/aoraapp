import { describe, expect, it } from 'vitest'
import type { Task } from '../types'
import { DEFAULT_PROFILE } from '../profile'
import { answerFor, answerRoute, routeForQuestion, type AnswerState } from './answers'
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

describe('cada respuesta abre donde se ve', () => {
  const ask = (topic: Parameters<typeof answerRoute>[0]['topic'], dateISO?: string) =>
    answerRoute({ kind: 'answer', topic, text: '', ...(dateISO ? { dateISO } : {}) })
  it('pendientes, día, calendario, inicio y sueño', () => {
    expect(ask('pendientes')).toBe('/pendientes')
    expect(ask('dia', '2026-12-01')).toBe('/dia/2026-12-01')
    expect(ask('libre', '2026-12-02')).toBe('/dia/2026-12-02')
    expect(ask('estado')).toBe('/semana')
    expect(ask('siguiente')).toBe('/resumen')
    expect(ask('sueno')).toBe('/ajustes/sueno')
    expect(ask('consejo-estres')).toBeNull()
  })
})

describe('lo que contesta Haiku también abre donde se ve', () => {
  const NOW = new Date(2026, 10, 30, 10, 0)
  it('por la pregunta', () => {
    expect(routeForQuestion('¿qué pendientes tengo para hoy y cómo me organizo?', NOW)).toBe('/dia/2026-11-30')
    expect(routeForQuestion('¿cómo me organizo la tarde?', NOW)).toBe('/dia/2026-11-30')
    expect(routeForQuestion('¿cuáles de mis pendientes son más urgentes?', NOW)).toBe('/pendientes')
    expect(routeForQuestion('¿mi semana está muy cargada?', NOW)).toBe('/semana')
    expect(routeForQuestion('¿qué opinas de levantarme a las 5 para hacer ejercicio?', NOW)).toBeNull()
  })

  it('"¿qué pendientes tengo para hoy?" se contesta sin IA con las tareas del día', () => {
    expect(parseVoiceCommand('¿qué pendientes tengo para hoy?', NOW)).toMatchObject({ kind: 'answer', topic: 'dia', dateISO: '2026-11-30' })
  })
})
