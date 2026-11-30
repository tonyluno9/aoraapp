import { planContextFrom, useAppStore } from '@/store/useAppStore'
import { dayKey } from './dates'
import { uid } from './id'
import { goalProgress, planGoalSessions, type GoalPlan } from './goals'
import type { Goal } from './types'
import { logActivity } from '@/store/useActivityStore'

/**
 * El motor de las metas (docs/17 §3.3): una vez al día (al abrir la app) agenda lo que falta de
 * cada meta para la semana y reacomoda lo que no se hizo. También al crear una meta. Sin IA.
 */

const LAST_RUN_KEY = 'aoraa-metas-planeado'

function lastRun(): string | null {
  try {
    return localStorage.getItem(LAST_RUN_KEY)
  } catch {
    return null
  }
}

function markRun(day: string): void {
  try {
    localStorage.setItem(LAST_RUN_KEY, day)
  } catch {
    // sin espacio: se vuelve a revisar al abrir; no pasa nada (no duplica: cuenta lo agendado)
  }
}

/** Agrega al store las sesiones del plan y devuelve sus ids (para deshacer). */
function addPlanned(plan: GoalPlan): string[] {
  const store = useAppStore.getState()
  return plan.tasks.map((task) => {
    const { id: _id, ...rest } = task
    return store.addTask(rest).id
  })
}

/**
 * Corre el motor: marca como cumplidas las metas que ya terminaron y agenda lo que falta.
 * `force` lo corre aunque ya haya corrido hoy (al crear o cambiar una meta).
 */
export function runGoalEngine(now: Date = new Date(), force = false): { plan: GoalPlan; ids: string[] } | null {
  const today = dayKey(now)
  if (!force && lastRun() === today) return null
  const state = useAppStore.getState()
  const goals = state.profile.goals ?? []
  if (!goals.some((goal) => goal.status === 'activa')) {
    markRun(today)
    return null
  }
  const finished = goals.map((goal) =>
    goal.status === 'activa' && goalProgress(goal, state.tasks, now).finished ? { ...goal, status: 'cumplida' as const } : goal,
  )
  if (finished.some((goal, index) => goal !== goals[index])) state.setProfile({ goals: finished })
  const fresh = useAppStore.getState()
  const plan = planGoalSessions(fresh.profile.goals ?? [], fresh.tasks, planContextFrom(fresh, now), now)
  const ids = addPlanned(plan)
  markRun(today)
  for (const item of plan.perGoal) {
    if (item.placed) logActivity('meta', `Agendé ${item.placed === 1 ? 'una sesión' : `${item.placed} sesiones`} de "${item.title}" para esta semana${item.unplaced ? ` (${item.unplaced} no cupo)` : ''}`)
  }
  return { plan, ids }
}

/** Crea la meta, la agenda de una vez y devuelve cómo deshacerlo todo. */
export function createGoal(draft: Omit<Goal, 'id' | 'createdAt'>, now: Date = new Date()): { goal: Goal; plan: GoalPlan; undo: () => void } {
  const goal: Goal = { ...draft, id: uid('goal'), createdAt: now.toISOString() }
  const store = useAppStore.getState()
  store.setProfile({ goals: [...(store.profile.goals ?? []), goal] })
  const fresh = useAppStore.getState()
  const plan = planGoalSessions([goal], fresh.tasks, planContextFrom(fresh, now), now)
  const ids = addPlanned(plan)
  logActivity('meta', `Creé la meta "${goal.title}" y agendé ${plan.tasks.length === 1 ? 'una sesión' : `${plan.tasks.length} sesiones`}`)
  return {
    goal,
    plan,
    undo: () => {
      const current = useAppStore.getState()
      for (const id of ids) current.removeTask(id)
      current.setProfile({ goals: (current.profile.goals ?? []).filter((item) => item.id !== goal.id) })
    },
  }
}

/** Quita la meta y sus sesiones que aún no pasan (las hechas se quedan en tu historial). */
export function removeGoal(id: string, now: Date = new Date()): void {
  const store = useAppStore.getState()
  for (const task of store.tasks) {
    if (task.goalId === id && task.status !== 'completada' && (!task.scheduledAt || new Date(task.scheduledAt).getTime() >= now.getTime())) {
      store.removeTask(task.id)
    }
  }
  store.setProfile({ goals: (useAppStore.getState().profile.goals ?? []).filter((goal) => goal.id !== id) })
}

/** Pausa o reanuda; al pausar se quitan las sesiones que aún no pasan, al reanudar se agenda. */
export function setGoalStatus(id: string, status: Goal['status'], now: Date = new Date()): void {
  const store = useAppStore.getState()
  if (status !== 'activa') {
    for (const task of store.tasks) {
      if (task.goalId === id && task.status !== 'completada' && task.scheduledAt && new Date(task.scheduledAt).getTime() >= now.getTime()) {
        store.removeTask(task.id)
      }
    }
  }
  store.setProfile({ goals: (useAppStore.getState().profile.goals ?? []).map((goal) => (goal.id === id ? { ...goal, status } : goal)) })
  if (status === 'activa') runGoalEngine(now, true)
}
