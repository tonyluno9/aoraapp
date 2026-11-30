import { beforeEach, describe, expect, it } from 'vitest'
import { MAX_MEMORIES, applyMemoryChanges, memoryLines } from './memory'
import { adjustedDuration, applyLearnedDurations, durationKey, learnedFor, learnedSummary, observeCompletion } from './learning'
import { clearConversation, clearExpired, conversationLines, expiredLines, recordTurn, recentTurns } from './voice/conversation'
import { hasExplicitDuration } from './parser'
import { isAgendaOrder, parseVoiceCommand } from './voice/commands'
import { routeForQuestion } from './voice/answers'
import { useAppStore } from '@/store/useAppStore'
import type { AuraMemory, Task } from './types'

const NOW = new Date(2026, 10, 30, 11, 0)

describe('lo que Aura sabe de ti', () => {
  const base: AuraMemory[] = [
    { id: 'a', text: 'Nova es tu tienda', kind: 'proyecto', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z' },
    { id: 'b', text: 'Entrenas los martes con tu hermano', kind: 'rutina', createdAt: '2026-11-02T00:00:00Z', updatedAt: '2026-11-02T00:00:00Z' },
  ]

  it('se le manda a Haiku con número para poder corregirla', () => {
    expect(memoryLines(base)).toEqual(['n1 [proyecto] Nova es tu tienda', 'n2 [rutina] Entrenas los martes con tu hermano'])
  })

  it('agrega, corrige y borra por número sin tocar lo que venía del store', () => {
    const result = applyMemoryChanges(
      base,
      { add: [{ text: 'estudias mejor de noche', kind: 'preferencia' }], update: [{ id: 'n2', text: 'Entrenas los jueves con tu hermano' }], remove: ['n1'] },
      NOW,
    )
    expect(result.memories.map((memory) => memory.text)).toEqual(['Entrenas los jueves con tu hermano', 'Estudias mejor de noche'])
    expect([result.added, result.updated, result.removed]).toEqual([1, 1, 1])
    expect(base[1].text).toBe('Entrenas los martes con tu hermano')
  })

  it('no repite una nota que ya sabe e ignora números que no existen', () => {
    const result = applyMemoryChanges(base, { add: [{ text: 'nova es tu tienda', kind: 'proyecto' }], update: [{ id: 'n9', text: 'x y z' }], remove: ['n7'] }, NOW)
    expect(result.memories).toHaveLength(2)
    expect([result.added, result.updated, result.removed]).toEqual([0, 0, 0])
  })

  it('nunca pasa del tope: se van las que llevan más tiempo sin tocarse', () => {
    const many: AuraMemory[] = Array.from({ length: MAX_MEMORIES }, (_, index) => ({
      id: `m${index}`,
      text: `Dato ${index}`,
      kind: 'otro',
      createdAt: new Date(2026, 0, index + 1).toISOString(),
      updatedAt: new Date(2026, 0, index + 1).toISOString(),
    }))
    const result = applyMemoryChanges(many, { add: [{ text: 'Dato nuevo', kind: 'otro' }], update: [], remove: [] }, NOW)
    expect(result.memories).toHaveLength(MAX_MEMORIES)
    expect(result.memories.some((memory) => memory.text === 'Dato 0')).toBe(false)
    expect(result.memories.some((memory) => memory.text === 'Dato nuevo')).toBe(true)
  })

  it('"recuerda que…" y "olvida…" van a Haiku, no a tareas; "olvídalo" sigue siendo cancelar', () => {
    for (const phrase of ['recuerda que Nova es mi tienda', 'Aura, ten en cuenta que estudio mejor de noche', 'olvida lo de mi hermano']) {
      expect(parseVoiceCommand(phrase, NOW), phrase).toMatchObject({ kind: 'ai' })
      expect(isAgendaOrder(phrase), phrase).toBe(true)
    }
    expect(parseVoiceCommand('olvídalo', NOW)).toEqual({ kind: 'cancel' })
    expect(parseVoiceCommand('recuérdame pagar la luz el viernes', NOW).kind).toBe('capture')
    expect(routeForQuestion('¿qué sabes de mí?')).toBe('/ajustes/memoria')
  })
})

describe('la plática reciente', () => {
  beforeEach(() => clearConversation())

  it('guarda los últimos 8 turnos de los últimos 30 minutos y no repite el pedido actual', () => {
    const start = NOW.getTime()
    recordTurn('tu', 'mueve el dentista al viernes', start - 40 * 60000)
    for (let index = 0; index < 10; index += 1) recordTurn(index % 2 ? 'aura' : 'tu', `turno ${index}`, start - (10 - index) * 60000)
    expect(recentTurns(start)).toHaveLength(8)
    expect(recentTurns(start).some((turn) => turn.text.includes('dentista'))).toBe(false)
    recordTurn('tu', 'no, mejor a las 6', start)
    const lines = conversationLines(start, 'no, mejor a las 6')
    expect(lines[lines.length - 1]).toBe('Aura: turno 9')
    expect(lines.every((line) => /^(?:Tú|Aura): /.test(line))).toBe(true)
  })

  it('lo que sale de la ventana no se pierde: queda por resumir hasta que Haiku lo resume', () => {
    const start = NOW.getTime()
    recordTurn('tu', 'mueve el dentista al viernes', start - 40 * 60000)
    recordTurn('aura', 'Listo, el viernes a las 5', start - 39 * 60000)
    recordTurn('tu', 'qué tengo hoy', start)
    expect(expiredLines()).toEqual(['Tú: mueve el dentista al viernes', 'Aura: Listo, el viernes a las 5'])
    expect(recentTurns(start).map((turn) => turn.text)).toEqual(['qué tengo hoy'])
    clearExpired()
    expect(expiredLines()).toEqual([])
  })
})

describe('tus tiempos reales', () => {
  const task = (patch: Partial<Task> = {}): Task => ({
    id: 't', title: 'Hacer el ensayo de historia', category: 'escuela', priority: 'media', status: 'programada',
    durationMin: 60, scheduledAt: new Date(2026, 10, 30, 16, 0).toISOString(), deadline: null, locked: false, source: 'voz', ...patch,
  })
  const doneAt = (minutes: number) => new Date(new Date(2026, 10, 30, 16, 0).getTime() + minutes * 60000)

  it('agrupa por lo que es la tarea ("hacer el ensayo" es un ensayo)', () => {
    expect(durationKey({ title: 'Hacer el ensayo de historia', category: 'escuela' })).toEqual({ key: 'escuela:ensayo', label: 'ensayo' })
    expect(durationKey({ title: 'Estudiar para el examen', category: 'escuela' })?.label).toBe('estudiar')
  })

  it('aprende al marcar como hecha y solo cambia algo después de 3 veces con diferencia clara', () => {
    let learned = observeCompletion(undefined, task(), doneAt(90))
    learned = observeCompletion(learned, task(), doneAt(95))
    expect(learnedFor(task(), learned)).toBeNull()
    learned = observeCompletion(learned, task(), doneAt(85))
    const entry = learnedFor(task(), learned)
    expect(entry?.samples).toBe(3)
    expect(entry?.ratio).toBeCloseTo(1.5, 1)
    expect(adjustedDuration(60, entry!)).toBe(90)
    expect(learnedSummary(learned)[0]).toMatch(/ensayo.*1\.5x/)
  })

  it('no aprende de lo que no dice cuánto tardó: marcada horas después, fijas o de calendario', () => {
    expect(observeCompletion(undefined, task(), doneAt(400))).toBeUndefined()
    expect(observeCompletion(undefined, task({ locked: true }), doneAt(60))).toBeUndefined()
    expect(observeCompletion(undefined, task({ scheduledAt: null }), doneAt(60))).toBeUndefined()
  })

  it('a las nuevas sin duración dicha les pone el tiempo real, con una nota; si la dijo, la respeta', () => {
    let learned = undefined as ReturnType<typeof observeCompletion>
    for (const minutes of [90, 90, 90]) learned = observeCompletion(learned, task(), doneAt(minutes))
    const fresh: Array<{ title: string; category: 'escuela'; durationMin: number; raw: string; notes?: string }> = [
      { title: 'Ensayo de química', category: 'escuela' as const, durationMin: 60, raw: 'ensayo de química el jueves' },
      { title: 'Ensayo de física', category: 'escuela' as const, durationMin: 60, raw: 'ensayo de física 1 hora' },
    ]
    const out = applyLearnedDurations(fresh, learned, hasExplicitDuration)
    expect(out.tasks.map((item) => item.durationMin)).toEqual([90, 60])
    expect(out.tasks[0].notes).toMatch(/Le puse más tiempo/)
    expect(out.changed).toBe(1)
  })

  it('el store aprende al marcar como hecha', () => {
    const scheduled = new Date(Date.now() - 90 * 60000).toISOString()
    useAppStore.setState({ tasks: [task({ scheduledAt: scheduled })], profile: { ...useAppStore.getState().profile, learnedDurations: {} } })
    useAppStore.getState().toggleComplete('t')
    expect(useAppStore.getState().profile.learnedDurations?.['escuela:ensayo']?.samples).toBe(1)
  })
})
