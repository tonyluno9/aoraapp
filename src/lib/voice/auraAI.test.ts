import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls: Array<{ payload?: Record<string, unknown> }> = []
vi.mock('../cloud/mode', async (original) => ({ ...(await original<typeof import('../cloud/mode')>()), CLOUD_ENABLED: true }))
vi.mock('../ai/client', async (original) => ({
  ...(await original<typeof import('../ai/client')>()),
  callAI: vi.fn(async (request: { payload?: Record<string, unknown> }) => {
    calls.push(request)
    return { ok: true, action: 'aura', model: 'x', cached: false, escalated: false, quota: { bucket: 'aura', remaining: 9, resets_at: '' }, result: { kind: 'respuesta', reply: 'Va', text: null, memory: null } }
  }),
}))

import { askAura } from './auraAI'
import { clearConversation, recordTurn } from './conversation'
import { useAppStore } from '@/store/useAppStore'

describe('Haiku recibe lo que Aura sabe y la plática reciente', () => {
  beforeEach(() => {
    calls.length = 0
    clearConversation()
  })

  it('manda las notas, los tiempos aprendidos y los turnos (sin repetir el pedido)', async () => {
    const at = new Date().toISOString()
    useAppStore.setState({
      profile: {
        ...useAppStore.getState().profile,
        memoryEnabled: true,
        memories: [{ id: 'a', text: 'Nova es tu tienda', kind: 'proyecto', createdAt: at, updatedAt: at }],
        learnedDurations: { 'escuela:ensayo': { ratio: 1.5, samples: 4, label: 'ensayo', updatedAt: at } },
      },
    })
    recordTurn('tu', 'mueve el dentista al viernes')
    recordTurn('aura', 'Listo, el viernes a las 5')
    recordTurn('tu', 'no, mejor a las 6')
    await askAura('no, mejor a las 6')
    const payload = calls[0].payload as { memory: string[]; history: string[] }
    expect(payload.memory[0]).toBe('n1 [proyecto] Nova es tu tienda')
    expect(payload.memory[1]).toMatch(/ensayo/)
    expect(payload.history).toEqual(['Tú: mueve el dentista al viernes', 'Aura: Listo, el viernes a las 5'])
  })

  it('manda el resumen de pláticas anteriores y lo que falta resumir', async () => {
    const at = new Date().toISOString()
    useAppStore.setState({
      profile: { ...useAppStore.getState().profile, memoryEnabled: true, memories: [], conversationSummary: { text: 'Quería mover el dentista al viernes.', updatedAt: at } },
    })
    const now = Date.now()
    recordTurn('tu', 'pasa el gimnasio al sábado', now - 45 * 60000)
    recordTurn('aura', 'Listo, el sábado a las 9', now - 44 * 60000)
    recordTurn('tu', 'y el dentista?', now)
    await askAura('y el dentista?')
    const payload = calls[0].payload as { summary: string; to_summarize: string[]; history?: string[] }
    expect(payload.summary).toBe('Quería mover el dentista al viernes.')
    expect(payload.to_summarize).toEqual(['Tú: pasa el gimnasio al sábado', 'Aura: Listo, el sábado a las 9'])
    expect(payload.history).toBeUndefined()
  })

  it('si no la dejan aprender, no manda notas', async () => {
    useAppStore.setState({ profile: { ...useAppStore.getState().profile, memoryEnabled: false } })
    await askAura('hola')
    expect(calls[0].payload).not.toHaveProperty('memory')
  })
})
