import { beforeEach, describe, expect, it } from 'vitest'
import { applyDayChange, describeDayChange } from './dayChange'
import { analyzePhrase } from './parser'
import { parseVoiceCommand } from './voice/commands'
import { useAppStore } from '@/store/useAppStore'
import type { Task } from './types'

// Lunes 30 de noviembre de 2026, 6:00: todavía no empieza el día.
const NOW = new Date(2026, 10, 30, 6, 0)
const at = (hour: number, minute = 0) => new Date(2026, 10, 30, hour, minute).toISOString()

function task(id: string, title: string, scheduledAt: string, patch: Partial<Task> = {}): Task {
  return {
    id, title, category: 'personal', priority: 'media', status: 'programada', durationMin: 45,
    scheduledAt, deadline: null, locked: false, source: 'voz', ...patch,
  }
}

describe('"hoy me levanto a las 10": lo de antes se vuelve a acomodar solo', () => {
  beforeEach(() => {
    useAppStore.setState({
      tasks: [
        task('gym', 'Gimnasio', at(7)),
        task('calc', 'Tarea de cálculo', at(8)),
        task('dentista', 'Dentista', at(8, 30), { locked: true }),
        task('leer', 'Leer', at(10)),
        task('hecha', 'Ya hecha', at(7, 30), { status: 'completada' }),
      ],
      dayConstraints: [],
    })
  })

  it('se entiende como un cambio de hoy, sin tareas', () => {
    expect(analyzePhrase('hoy me voy a levantar a las 10 de la mañana', NOW).profileUpdates).toEqual([
      { kind: 'disponibilidad-dia', date: '2026-11-30', startMin: 600 },
    ])
    expect(parseVoiceCommand('hoy me voy a levantar a las 10 de la mañana', NOW)).toMatchObject({ kind: 'day-change' })
    // Sin día y en presente, es su hora de siempre (no mueve nada de hoy).
    expect(analyzePhrase('me levanto a las 7 de la mañana', NOW).profileUpdates).toEqual([{ kind: 'despertar', wakeMin: 420 }])
  })

  it('mueve lo de antes de las 10 (no las citas fijas ni lo hecho) y se puede deshacer', () => {
    const result = applyDayChange([{ kind: 'disponibilidad-dia', date: '2026-11-30', startMin: 600 }], NOW)
    const tasks = useAppStore.getState().tasks
    const byId = (id: string) => tasks.find((item) => item.id === id) as Task
    expect(result.moved.map((move) => move.id).sort()).toEqual(['calc', 'gym'])
    for (const id of ['gym', 'calc']) {
      const scheduled = byId(id).scheduledAt
      // Ya no antes de las 10 (y si quedó hoy, después de las 10).
      if (scheduled) expect(new Date(scheduled).getTime()).toBeGreaterThanOrEqual(new Date(at(10)).getTime())
    }
    expect(byId('dentista').scheduledAt).toBe(at(8, 30))
    expect(byId('hecha').scheduledAt).toBe(at(7, 30))
    expect(byId('leer').scheduledAt).toBe(at(10))
    expect(result.kept.map((item) => item.id)).toEqual(['dentista'])
    expect(describeDayChange(result, NOW)).toMatch(/^Moví 2 tareas: .+ No moví: Dentista \(08:30\)/)

    result.undo()
    const restored = useAppStore.getState()
    expect(restored.tasks.find((item) => item.id === 'gym')?.scheduledAt).toBe(at(7))
    expect(restored.dayConstraints).toEqual([])
  })
})

// Sin clases ni turnos: aquí solo importa la hora.
const FREE = { days: [0, 1, 2, 3, 4, 5, 6], startMin: 7 * 60, endMin: 22 * 60, fixedBlocks: [] }

describe('"mueve todas las tareas del martes a hoy"', () => {
  it('se entiende y pasa todo el día a la misma hora, con deshacer', async () => {
    const { moveDayTasks } = await import('./dayChange')
    expect(parseVoiceCommand('mueve todas las tareas del martes para hoy lunes a la misma hora', NOW)).toEqual({
      kind: 'move-day', fromISO: '2026-12-01', toISO: '2026-11-30',
    })
    // "Al lunes" dicho un lunes es hoy, no el próximo.
    expect(parseVoiceCommand('pasa todo lo del martes al lunes', NOW)).toMatchObject({ toISO: '2026-11-30' })
    expect(parseVoiceCommand('pasa todo lo del martes al próximo lunes', NOW)).toMatchObject({ toISO: '2026-12-07' })

    const tuesday = (hour: number) => new Date(2026, 11, 1, hour, 0).toISOString()
    useAppStore.setState({
      tasks: [task('a', 'Paquetes', tuesday(9)), task('b', 'Reporte', tuesday(16)), task('c', 'Hecha', tuesday(11), { status: 'completada' })],
      availability: FREE,
    })
    const result = moveDayTasks('2026-12-01', '2026-11-30', NOW)
    expect(result.moved.map((move) => [move.title, new Date(move.to as string).getDate(), new Date(move.to as string).getHours()])).toEqual([
      ['Paquetes', 30, 9],
      ['Reporte', 30, 16],
    ])
    expect(result.shifted).toBe(0)
    expect(useAppStore.getState().tasks.find((item) => item.id === 'c')?.scheduledAt).toBe(tuesday(11))
    result.undo()
    expect(useAppStore.getState().tasks.find((item) => item.id === 'a')?.scheduledAt).toBe(tuesday(9))
  })

  it('como lo dice la gente: "todo lo de martes", "todo el martes", "quiero que muevas…"', () => {
    for (const phrase of [
      'mueve todo lo de martes para hoy lunes',
      'mueve todo el martes para hoy',
      'pasa todo lo que tengo el martes para hoy',
      'mueve todo para hoy lunes lo del martes',
      'quiero que muevas todo lo del martes para hoy',
    ]) {
      expect(parseVoiceCommand(phrase, NOW), phrase).toEqual({ kind: 'move-day', fromISO: '2026-12-01', toISO: '2026-11-30' })
    }
    // "Todo" no es el nombre de una tarea: sin día de origen, lo entiende Haiku.
    expect(parseVoiceCommand('mueve todo para el viernes', NOW)).toMatchObject({ kind: 'ai' })
  })

  it('pasadas las 11 no pone nada a las 9: lo que ya pasó va al siguiente hueco, en orden', async () => {
    const { moveDayTasks } = await import('./dayChange')
    const late = new Date(2026, 10, 30, 11, 0)
    const tuesday = (hour: number) => new Date(2026, 11, 1, hour, 0).toISOString()
    useAppStore.setState({
      tasks: [task('a', 'Paquetes', tuesday(9)), task('b', 'Correos', tuesday(10)), task('c', 'Reporte', tuesday(16))],
      availability: FREE,
    })
    const result = moveDayTasks('2026-12-01', '2026-11-30', late)
    const times = result.moved.map((move) => [move.title, new Date(move.to as string).getDate(), new Date(move.to as string).getHours() * 60 + new Date(move.to as string).getMinutes()])
    for (const [, day, minutes] of times) {
      expect(day).toBe(30)
      expect(minutes as number).toBeGreaterThanOrEqual(11 * 60)
    }
    // Paquetes antes que Correos (como estaban) y sin encimarse; el Reporte sigue a las 16:00.
    const byTitle = Object.fromEntries(times.map(([title, , minutes]) => [title, minutes as number]))
    expect(byTitle.Paquetes + 45).toBeLessThanOrEqual(byTitle.Correos)
    expect(byTitle.Reporte).toBe(16 * 60)
    expect(result.shifted).toBe(2)
  })
})

describe('un despertar mal entendido no bloquea el día', () => {
  it('"a las 10" leído como 22:00 se toma de mañana y el sueño no pasa de 14 h', async () => {
    const { applyProfileUpdatesToState, sleepWindow } = await import('./profile')
    const state = useAppStore.getState()
    const next = applyProfileUpdatesToState(state, [{ kind: 'despertar', wakeMin: 22 * 60 }], NOW)
    expect(next.profile.wakeMin).toBe(10 * 60)
    // Con un dato malo guardado (despertar 22:00, dormir 23:00), el sueño es la meta, no 23 h.
    const window = sleepWindow({ ...state.profile, wakeMin: 22 * 60, bedtimeMin: 23 * 60, sleepTargetMin: 8 * 60 })
    expect(window.durationMin).toBe(8 * 60)
  })
})

describe('reorganizar lo que ya tiene no es anotar una tarea nueva', () => {
  it('"regrésalas a hoy y ponlas cuando esté disponible" va al asistente, con la hora de hoy aplicada', async () => {
    const { decideRoute } = await import('./ai/router')
    const frase =
      'las tareas de hoy lunes no las cambies para martes, regrésalas a hoy lunes y ponlas en un horario que yo esté disponible, porque me levanto a las 10 de la mañana'
    expect(parseVoiceCommand(frase, NOW)).toMatchObject({
      kind: 'replan',
      text: frase,
      updates: [{ kind: 'disponibilidad-dia', date: '2026-11-30', startMin: 600 }],
      // "No las cambies para martes, regrésalas a hoy": de dónde y a dónde, sin IA.
      fromISO: '2026-12-01',
      toISO: '2026-11-30',
    })
    expect(decideRoute(frase, { now: NOW }).kind).toBe('replan')
    // Una tarea nueva sigue siendo captura.
    expect(parseVoiceCommand('mañana tengo que comprar pan', NOW).kind).toBe('capture')
    expect(parseVoiceCommand('ponlas todas en la tarde', NOW).kind).toBe('replan')
  })
})

describe('la reorganización no se parte en la "y"', () => {
  it('un solo pedido, con la hora de hoy (no "mañana" por "de la mañana")', async () => {
    const { parseVoiceCommands } = await import('./voice/commands')
    const frase =
      'las tareas de hoy lunes no las cambies para martes, regrésalas a hoy lunes y ponlas en un horario que yo esté disponible, porque me levanto a las 10 de la mañana'
    const intents = parseVoiceCommands(frase, NOW)
    expect(intents).toHaveLength(1)
    expect(intents[0]).toMatchObject({ kind: 'replan', updates: [{ date: '2026-11-30', startMin: 600 }] })
    // Sin día: es hoy (las está acomodando ahora).
    expect(parseVoiceCommands('ponlas en la tarde porque me levanto a las 10 de la mañana', NOW)[0]).toMatchObject({
      kind: 'replan',
      updates: [{ kind: 'disponibilidad-dia', date: '2026-11-30', startMin: 600 }],
    })
  })
})

describe('dictado mal escrito: "muelas", "acomo a las"', () => {
  it('se corrige y se entiende como reorganizar, con el día que de verdad tiene tareas', async () => {
    const { fixDictation, parseVoiceCommands } = await import('./voice/commands')
    expect(fixDictation('muelas para hoy')).toBe('muevelas para hoy')
    expect(fixDictation('entonces acomo a las hoy')).toBe('entonces acomodalas hoy')
    expect(fixDictation('pasa las para manana')).toBe('pasalas para manana')
    expect(fixDictation('pon las tareas del gimnasio')).toBe('pon las tareas del gimnasio')
    const frase =
      'Todas las tareas que eran para el lunes para martes, perdón, muelas para hoy a las después de las 10:00 de la mañana porque hoy me levanto a las 10:00 de la mañana. Entonces acomo a las hoy después de las 10:00 de la mañana que ya esté disponible'
    const [intent] = parseVoiceCommands(frase, NOW)
    expect(intent).toMatchObject({
      kind: 'replan',
      toISO: '2026-11-30',
      updates: [{ kind: 'disponibilidad-dia', date: '2026-11-30', startMin: 600 }],
    })
    // Entre el lunes que viene y el martes, Aura elige el que tiene tareas.
    expect(intent.kind === 'replan' && intent.fromCandidates).toContain('2026-12-01')
  })
})
