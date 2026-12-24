import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '@/store/useAppStore'
import type { ChatMessage } from '@/store/useChatStore'
import type { NudgeLevel, Task } from '../types'
import { planProactive } from './proactive'

const NOW = new Date('2026-12-02T10:00:00')
const state = () => useAppStore.getState()
const task = (id: string, start: string | null, patch: Partial<Task> = {}): Task => ({
  id, title: id, category: 'personal', priority: 'media', status: start ? 'programada' : 'pendiente', durationMin: 60,
  scheduledAt: start ? new Date(start).toISOString() : null, deadline: null, locked: false, source: 'texto', ...patch,
}) as Task
const said = (items: ReturnType<typeof planProactive>, at = NOW): ChatMessage[] => items.map((item, index) => ({ id: `${index}`, who: 'aura', at: at.getTime(), ...item }))
const setup = (tasks: Task[], level: NudgeLevel = 'normal') =>
  useAppStore.setState((current) => ({ tasks, profile: { ...current.profile, bedtimeMin: 23 * 60, wakeMin: 7 * 60, auraNudges: level } }))

describe('Aura empieza la plática', () => {
  beforeEach(() => state().setAvailability({ days: [0, 1, 2, 3, 4, 5, 6], startMin: 480, endMin: 1320 }))

  it('cuenta cómo viene el día una sola vez', () => {
    setup([task('Dentista', '2026-12-02T16:00:00'), task('Foco', null)])
    const first = planProactive(state(), [], NOW)
    expect(first).toHaveLength(1)
    expect(first[0].text).toContain('Dentista a las 16:00')
    expect(first[0].suggest).toEqual(['Acomoda mis pendientes'])
    expect(planProactive(state(), said(first), NOW)).toEqual([])
  })

  it('pregunta por lo que ya pasó, máximo dos a la vez, y no insiste', () => {
    setup(['06:00', '07:00', '08:00'].map((hour) => task(`T${hour}`, `2026-12-02T${hour}:00`)))
    const asked = planProactive(state(), [], NOW).filter((item) => item.askTaskId)
    expect(asked.map((item) => item.askTaskId)).toEqual(['T07:00', 'T08:00'])
    expect(planProactive(state(), said(asked), NOW).filter((item) => item.askTaskId)).toEqual([])
  })

  it('apagado o de noche no dice nada', () => {
    setup([task('Dentista', '2026-12-02T16:00:00')], 'apagado')
    expect(planProactive(state(), [], NOW)).toEqual([])
    setup([task('Dentista', '2026-12-02T16:00:00')])
    expect(planProactive(state(), [], new Date('2026-12-02T23:30:00'))).toEqual([])
  })

  it('en la tarde avisa si mañana no cabe todo', () => {
    setup(Array.from({ length: 16 }, (_, index) => task(`M${index}`, `2026-12-03T${String(6 + index).padStart(2, '0')}:00:00`)))
    expect(planProactive(state(), [], new Date('2026-12-02T19:00:00')).map((item) => item.text).join()).toContain('Mañana no te cabe todo')
  })
})

describe('propuestas y series', () => {
  it('no propone mover lo que se repite a la hora que elegiste', async () => {
    const { findProposals } = await import('../proposals')
    const { planContextFrom } = await import('@/store/useAppStore')
    setup([
      task('Bazar', '2026-12-01T18:00:00', { recurrenceRule: { freq: 'diaria' } }),
      task('Bazar2', '2026-12-05T18:00:00', { seriesId: 'Bazar' }),
    ])
    const availability = { ...state().availability, fixedBlocks: [{ id: 'b', label: 'Fuera', days: [6], startMin: 1080, endMin: 1320 }] }
    useAppStore.setState({ availability })
    expect(findProposals(state().tasks, planContextFrom(state(), NOW), NOW)).toEqual([])
  })
})
