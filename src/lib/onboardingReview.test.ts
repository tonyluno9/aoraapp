import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InterpretResult } from '../../supabase/functions/_shared/contracts.ts'
import type { callAI } from './ai/client'
import { rowId } from './cloud/ids'
import { reviewOnboardingPhrase } from './onboardingReview'
import { planContextFrom, useAppStore } from '@/store/useAppStore'
import type { Task } from './types'

const NOW = new Date(2026, 10, 30, 10, 0)
const USER = 'user-1'

function localTask(id: string, title: string): Task {
  return {
    id, title, category: 'personal', priority: 'media', status: 'programada', durationMin: 30,
    scheduledAt: new Date(2026, 10, 30, 12, 0).toISOString(), deadline: null, locked: false, source: 'texto',
  }
}

function haikuTask(title: string, category: 'trabajo' | 'escuela' | 'personal', time: string | null) {
  return {
    title, category, priority: 'media' as const, duration_min: 45, duration_estimated: true,
    day: time ? '2026-12-01' : null, time, deadline: null, alt_days: [], place: null, attendance: 'presente' as const,
    resource: null, setup_min: null, teardown_min: null, after_index: null, steps: [], recurrence: null,
  }
}

function deps(call: ReturnType<typeof vi.fn>) {
  const state = useAppStore.getState()
  return { state, now: NOW, planContext: planContextFrom(state, NOW), aiAvailable: true, call: call as unknown as typeof callAI }
}

describe('Haiku revisa la frase de la bienvenida al crear la cuenta', () => {
  beforeEach(() => {
    // Ya subidas: las tareas tienen el id de la nube derivado del local.
    useAppStore.setState({
      tasks: [
        localTask(rowId(USER, 'task-a'), 'Entrar mi reporte'),
        localTask(rowId(USER, 'task-b'), 'Tengo justa en el consejo'),
        localTask('otra', 'Algo que ya tenía'),
      ],
      pendingPhrase: { text: 'entrar mi reporte. tengo justa en el consejo de ciencia', taskIds: ['task-a', 'task-b'] },
    })
  })

  it('cambia las tareas de la frase por las de Haiku y deja las demás', async () => {
    const result: InterpretResult = {
      tasks: [
        haikuTask('Entregar mi reporte', 'escuela', null),
        { ...haikuTask('Junta en el Consejo de Ciencia', 'trabajo', '17:00'), place: 'Consejo de Ciencia' },
      ],
      constraints: [], clarification: null, clarification_options: [], needs_escalation: false, off_topic: false,
    }
    const call = vi.fn().mockResolvedValue({
      ok: true, action: 'interpret', model: 'claude-haiku-5-5', cached: false, escalated: false, result,
      usage: { input_tokens: 900, output_tokens: 200, cost_usd: 0.0002 },
      quota: { bucket: 'frase', remaining: 20, resets_at: new Date(2026, 11, 1).toISOString() },
    })
    expect(await reviewOnboardingPhrase(USER, deps(call))).toBe('revisada')
    expect(call.mock.calls[0][0].action).toBe('interpret')
    const titles = useAppStore.getState().tasks.map((task) => task.title)
    expect(titles).toContain('Entregar mi reporte')
    expect(titles).toContain('Junta en el Consejo de Ciencia')
    expect(titles).toContain('Algo que ya tenía')
    expect(titles).not.toContain('Entrar mi reporte')
    expect(useAppStore.getState().pendingPhrase).toBeNull()
    // El lugar nuevo se guarda, para que la tarea no apunte a un lugar que no existe.
    const { places, tasks } = useAppStore.getState()
    const junta = tasks.find((task) => task.title.startsWith('Junta'))
    expect(junta?.placeId).toBeDefined()
    expect(places.some((place) => place.id === junta?.placeId && place.name === 'Consejo de Ciencia')).toBe(true)
  })

  it('sin internet deja lo local y lo vuelve a intentar después', async () => {
    const call = vi.fn().mockResolvedValue({ ok: false, error: 'offline', message_es: 'Sin internet.' })
    expect(await reviewOnboardingPhrase(USER, deps(call))).toBe('sin_ia')
    expect(useAppStore.getState().tasks.map((task) => task.title)).toContain('Entrar mi reporte')
    expect(useAppStore.getState().pendingPhrase).not.toBeNull()
  })
})
