import { beforeEach, describe, expect, it } from 'vitest'
import { planNudges } from './nudges'
import { findProposals, nextSlotFor } from './proposals'
import { parseNotificationAction } from './notifications/actions'
import { parseVoiceCommand } from './voice/commands'
import { planContextFrom, useAppStore } from '@/store/useAppStore'
import { useActivityStore, logActivity } from '@/store/useActivityStore'
import type { Profile, Task } from './types'

// Lunes 30 de noviembre de 2026, 11:00.
const NOW = new Date(2026, 10, 30, 11, 0)
const FREE = { days: [0, 1, 2, 3, 4, 5, 6], startMin: 7 * 60, endMin: 22 * 60, fixedBlocks: [] }
const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, 30 + day, hour, minute).toISOString()
const task = (id: string, title: string, scheduledAt: string, patch: Partial<Task> = {}): Task => ({
  id, title, category: 'personal', priority: 'media', status: 'programada', durationMin: 60,
  scheduledAt, deadline: null, locked: false, source: 'voz', ...patch,
})
const profile = (patch: Partial<Profile> = {}): Profile => ({ ...useAppStore.getState().profile, bedtimeMin: 23 * 60, wakeMin: 7 * 60, ...patch })

describe('avisos de Aura por su cuenta', () => {
  it('"¿lo hiciste?" 10 min después de terminar, con botones; nada en "apagado"', () => {
    const tasks = [task('a', 'Ensayo', at(0, 15))]
    const items = planNudges(tasks, { profile: profile(), availability: FREE }, NOW.getTime())
    const follow = items.find((item) => item.kind === 'seguimiento')
    expect(follow?.at).toBe(new Date(2026, 10, 30, 16, 10).getTime())
    expect(follow?.actions?.map((action) => action.action)).toEqual(['hecho', 'reacomodar'])
    expect(planNudges(tasks, { profile: profile({ auraNudges: 'apagado' }), availability: FREE }, NOW.getTime())).toEqual([])
  })

  it('nunca en horas de sueño: se pasa a después de despertar', () => {
    const tasks = [task('a', 'Leer', at(0, 22, 30))]
    const follow = planNudges(tasks, { profile: profile(), availability: FREE }, NOW.getTime(), 36 * 3_600_000).find((item) => item.kind === 'seguimiento')
    expect(new Date(follow!.at).getHours()).toBe(7)
    expect(new Date(follow!.at).getMinutes()).toBe(30)
  })

  it('"empezar" solo en "mucho" y con tope por día según el nivel', () => {
    const tasks = Array.from({ length: 6 }, (_, index) => task(`t${index}`, `Tarea ${index}`, at(0, 12 + index)))
    const poco = planNudges(tasks, { profile: profile({ auraNudges: 'poco' }), availability: FREE }, NOW.getTime())
    expect(poco).toHaveLength(2)
    const mucho = planNudges(tasks, { profile: profile({ auraNudges: 'mucho' }), availability: FREE }, NOW.getTime())
    expect(mucho.some((item) => item.kind === 'empezar')).toBe(true)
    expect(mucho.length).toBeLessThanOrEqual(8)
  })

  it('avisa en la noche si mañana no cabe todo', () => {
    const small = { ...FREE, startMin: 9 * 60, endMin: 11 * 60 }
    const tasks = [task('a', 'Uno', at(1, 9), { durationMin: 120 }), task('b', 'Dos', at(1, 10), { durationMin: 120 })]
    const overload = planNudges(tasks, { profile: profile(), availability: small }, NOW.getTime()).find((item) => item.kind === 'sobrecarga_manana')
    expect(overload?.key).toBe('aura:sobrecarga_manana:2026-12-01')
    expect(new Date(overload!.at).getHours()).toBe(20)
  })

  it('una meta va atrasada solo si ya no alcanzan los días que quedan', () => {
    const daily = { id: 'leer', title: 'Leer', sessionTitle: 'Leer', category: 'personal' as const, kind: 'habito' as const, perWeek: 7, sessionMin: 20, status: 'activa' as const, createdAt: NOW.toISOString() }
    // Lunes, 0 de 7 y quedan 7 días: va bien.
    expect(planNudges([], { profile: profile(), availability: FREE, goals: [daily] }, NOW.getTime()).some((item) => item.kind === 'meta')).toBe(false)
    // Sábado 10:00, 0 de 3 y quedan 2 días: atrasada.
    const saturday = new Date(2026, 11, 5, 10, 0)
    const gym = { ...daily, id: 'gym', title: 'Gimnasio', perWeek: 3 }
    expect(planNudges([], { profile: profile(), availability: FREE, goals: [gym] }, saturday.getTime()).find((item) => item.kind === 'meta')?.title).toBe('"Gimnasio" va atrasada')
  })

  it('"Reacomódala" desde el aviso se entiende', () => {
    expect(parseNotificationAction('reacomodar')).toEqual({ kind: 'reacomodar' })
  })
})

describe('propuestas cuando algo cambia (nada se mueve sin aprobar)', () => {
  beforeEach(() => useAppStore.setState({ availability: FREE, dayConstraints: [], tasks: [] }))

  it('una tarea que quedó encima de un evento del calendario: la mueve al primer hueco', () => {
    const tasks = [
      task('estudiar', 'Estudiar', at(1, 10)),
      task('junta', 'Junta', at(1, 10), { locked: true, externalOrigin: 'google', source: 'calendario' }),
    ]
    const proposals = findProposals(tasks, planContextFrom(useAppStore.getState(), NOW), NOW)
    expect(proposals).toHaveLength(1)
    expect(proposals[0]).toMatchObject({ taskId: 'estudiar', kind: 'choque' })
    const to = new Date(proposals[0].to)
    expect(to.getDate()).toBe(1)
    expect(to.getHours() * 60 + to.getMinutes()).not.toBe(10 * 60)
  })

  it('lo que quedó sin hacer ayer se propone desde ahora; lo descartado no vuelve', () => {
    const tasks = [task('ayer', 'Reporte', at(-1, 16))]
    const ctx = planContextFrom(useAppStore.getState(), NOW)
    const [proposal] = findProposals(tasks, ctx, NOW)
    expect(proposal.kind).toBe('pendiente')
    expect(new Date(proposal.to).getTime()).toBeGreaterThanOrEqual(NOW.getTime())
    expect(findProposals(tasks, ctx, NOW, new Set([proposal.id]))).toHaveLength(0)
  })

  it('las sesiones de una meta no entran (las reacomoda su motor)', () => {
    const tasks = [task('g', 'Gimnasio', at(-1, 18), { goalId: 'g1' })]
    expect(findProposals(tasks, planContextFrom(useAppStore.getState(), NOW), NOW)).toHaveLength(0)
  })

  it('el siguiente hueco libre desde ahora', () => {
    const slot = nextSlotFor(task('a', 'Ensayo', at(0, 9)), [], planContextFrom(useAppStore.getState(), NOW), NOW)
    expect(new Date(slot as string).getTime()).toBeGreaterThanOrEqual(NOW.getTime())
  })
})

describe('lo que hizo Aura', () => {
  it('se registra, lo más nuevo primero', () => {
    useActivityStore.setState({ entries: [] })
    logActivity('meta', 'Agendé 2 sesiones de "Gimnasio"')
    logActivity('voz', 'Listo: pasé el dentista al viernes')
    expect(useActivityStore.getState().entries.map((entry) => entry.kind)).toEqual(['voz', 'meta'])
  })

  it('por voz: "¿qué hiciste?" lo abre y "avísame menos" cambia el nivel', () => {
    expect(parseVoiceCommand('¿qué hiciste?', NOW)).toMatchObject({ kind: 'navigate', to: '/aura' })
    expect(parseVoiceCommand('avísame menos', NOW)).toEqual({ kind: 'nudges', level: 'poco' })
    expect(parseVoiceCommand('no me avises', NOW)).toEqual({ kind: 'nudges', level: 'apagado' })
    expect(parseVoiceCommand('avísame más', NOW)).toEqual({ kind: 'nudges', level: 'mucho' })
    // "Avísame mañana que…" sigue siendo un recordatorio.
    expect(parseVoiceCommand('avísame mañana que pague la luz', NOW).kind).not.toBe('nudges')
  })
})
