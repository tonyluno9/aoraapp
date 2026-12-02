import { beforeEach, describe, expect, it } from 'vitest'
import { describeGoal, goalProgress, parseGoal, planGoalSessions, weekStart, weeklyTarget } from './goals'
import { createGoal, runGoalEngine } from './goalEngine'
import { parseVoiceCommand } from './voice/commands'
import { planContextFrom, useAppStore } from '@/store/useAppStore'
import type { Goal, Task } from './types'

// Lunes 30 de noviembre de 2026, 11:00.
const NOW = new Date(2026, 10, 30, 11, 0)
const FREE = { days: [0, 1, 2, 3, 4, 5, 6], startMin: 7 * 60, endMin: 22 * 60, fixedBlocks: [] }

const goal = (patch: Partial<Goal> = {}): Goal => ({
  id: 'g1', title: 'Gimnasio', sessionTitle: 'Gimnasio', category: 'deporte', kind: 'habito', perWeek: 3, sessionMin: 60,
  status: 'activa', createdAt: NOW.toISOString(), ...patch,
})
const session = (id: string, at: Date, patch: Partial<Task> = {}): Task => ({
  id, title: 'Gimnasio', category: 'deporte', priority: 'media', status: 'programada', durationMin: 60,
  scheduledAt: at.toISOString(), deadline: null, locked: false, source: 'manual', goalId: 'g1', ...patch,
})

describe('crear una meta de lo que se dice', () => {
  it('hábitos con ritmo, minutos y días', () => {
    expect(parseGoal('quiero ir al gym 3 veces por semana', NOW)).toMatchObject({ title: 'Ir al gym', kind: 'habito', perWeek: 3, sessionMin: 60, category: 'deporte' })
    expect(parseGoal('mi meta es leer 20 minutos diario', NOW)).toMatchObject({ title: 'Leer', perWeek: 7, sessionMin: 20 })
    expect(parseGoal('meta: correr los martes y jueves 45 minutos', NOW)).toMatchObject({ title: 'Correr', perWeek: 2, sessionMin: 45, days: [2, 4] })
  })

  it('proyectos con fecha y tiempo total, con acentos', () => {
    const exam = parseGoal('quiero aprobar cálculo para el 12 de diciembre, unas 10 horas en total', NOW)
    expect(exam).toMatchObject({ title: 'Aprobar cálculo', sessionTitle: 'Estudiar: aprobar cálculo', kind: 'proyecto', totalMin: 600, deadline: '2026-12-12', category: 'escuela' })
    expect(describeGoal(exam!)).toBe('Aprobar cálculo: 3 veces por semana, 1 h, 10 h en total, antes del 12 de diciembre')
  })

  it('por voz es una meta, no una tarea; "¿cómo voy con mis metas?" la consulta', () => {
    for (const phrase of ['quiero nadar 3 veces por semana', 'mi meta es leer 20 minutos diario', 'meta: aprobar cálculo para el 12 de diciembre', 'quiero aprender a tocar guitarra']) {
      expect(parseVoiceCommand(phrase, NOW), phrase).toMatchObject({ kind: 'goal' })
    }
    expect(parseVoiceCommand('¿cómo voy con mis metas?', NOW)).toEqual({ kind: 'goals' })
    expect(parseVoiceCommand('quiero ir al cine el viernes', NOW).kind).toBe('capture')
  })
})

describe('las metas avanzan solas', () => {
  beforeEach(() => {
    useAppStore.setState({ tasks: [], availability: FREE, dayConstraints: [], profile: { ...useAppStore.getState().profile, goals: [] } })
    localStorage.removeItem('aoraa-metas-planeado')
  })

  it('agenda lo que falta de la semana, repartido y sin chocar', () => {
    const state = useAppStore.getState()
    const plan = planGoalSessions([goal()], [], planContextFrom(state, NOW), NOW)
    expect(plan.tasks).toHaveLength(3)
    const days = plan.tasks.map((task) => new Date(task.scheduledAt as string).getDay())
    expect(new Set(days).size).toBe(3)
    for (const task of plan.tasks) {
      expect(task.goalId).toBe('g1')
      expect(new Date(task.scheduledAt as string).getTime()).toBeGreaterThanOrEqual(NOW.getTime())
    }
  })

  it('cuenta lo hecho y lo agendado; lo que no se hizo se vuelve a acomodar', () => {
    const monday9 = new Date(2026, 10, 30, 9, 0)
    const wednesday = new Date(2026, 11, 2, 18, 0)
    const tasks = [session('done', monday9, { status: 'completada' }), session('next', wednesday)]
    const state = useAppStore.getState()
    expect(planGoalSessions([goal()], tasks, planContextFrom(state, NOW), NOW).tasks).toHaveLength(1)
    // El del lunes a las 9 se pasó sin hacerse: ya no cuenta, así que faltan 2.
    const missed = [session('missed', monday9), session('next', wednesday)]
    expect(planGoalSessions([goal()], missed, planContextFrom(state, NOW), NOW).tasks).toHaveLength(2)
    expect(goalProgress(goal(), missed, NOW).line).toMatch(/1 sin hacer/)
  })

  it('un proyecto atrasado sube el ritmo para llegar a la fecha', () => {
    const exam = goal({ kind: 'proyecto', perWeek: 2, totalMin: 600, deadline: '2026-12-12' })
    // 600 min en 2 semanas con sesiones de 1 h: 5 por semana, más que las 2 de base.
    expect(weeklyTarget(exam, [], NOW)).toBe(5)
    const doneBefore = [session('a', new Date(2026, 10, 25, 18), { status: 'completada', durationMin: 300 })]
    expect(weeklyTarget(exam, doneBefore, NOW, weekStart(NOW))).toBe(3)
  })

  it('crear la meta la agenda y se puede deshacer; el motor corre una vez al día', () => {
    const created = createGoal(parseGoal('quiero leer 30 minutos 4 veces por semana', NOW)!, NOW)
    const state = useAppStore.getState()
    expect(state.profile.goals).toHaveLength(1)
    expect(state.tasks.filter((task) => task.goalId === created.goal.id)).toHaveLength(4)
    expect(runGoalEngine(NOW)?.plan.tasks ?? []).toHaveLength(0)
    expect(runGoalEngine(NOW)).toBeNull()
    created.undo()
    expect(useAppStore.getState().tasks.some((task) => task.goalId === created.goal.id)).toBe(false)
    expect(useAppStore.getState().profile.goals).toHaveLength(0)
  })
})
