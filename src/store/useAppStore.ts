import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type {
  Availability,
  FixedBlock,
  Integration,
  IntegrationId,
  Task,
  User,
} from '@/lib/types'
import type { Suggestion } from '@/lib/capacity'
import { SEED_INTEGRATIONS, buildSeed } from '@/lib/seed'
import { scheduleTasks, type ScheduleResult } from '@/lib/scheduler'
import { atMinutes, startOfDay, toDate } from '@/lib/dates'
import { uid } from '@/lib/id'

/**
 * Versión de los datos guardados. Si cambias su forma, súbela y agrega el paso en
 * `migratePersistedState`: sin migración, zustand descarta lo guardado y vuelve al ejemplo.
 */
const STORE_VERSION = 2

/** Lleva datos guardados de versiones anteriores a la actual sin perder tareas. */
export function migratePersistedState(persisted: unknown, version: number): unknown {
  const state = { ...((persisted ?? {}) as Record<string, unknown>) }
  if (version < 2) {
    // v1 → v2: misma forma; se aseguran las listas que una versión vieja podía no tener.
    const availability = { ...((state.availability ?? {}) as Record<string, unknown>) }
    if (!Array.isArray(availability.fixedBlocks)) availability.fixedBlocks = []
    state.availability = availability
    if (!Array.isArray(state.tasks)) state.tasks = []
  }
  return state
}

interface AppState {
  user: User
  availability: Availability
  tasks: Task[]
  integrations: Integration[]
  authed: boolean
  onboarded: boolean
  scheduleConfigured: boolean

  signIn: (email: string) => void
  updateUser: (patch: { name?: string; email?: string }) => void
  signOut: () => void
  finishOnboarding: () => void
  finishScheduleSetup: () => void

  addTask: (task: Omit<Task, 'id'>) => Task
  updateTask: (id: string, patch: Partial<Task>) => void
  toggleComplete: (id: string) => void
  moveTask: (id: string, scheduledAtISO: string) => void
  postponeTask: (id: string, minutes: number) => void
  /** Devuelve la tarea eliminada para poder deshacer exactamente esa. */
  removeTask: (id: string) => Task | null
  restoreTask: (task: Task) => void

  scheduleAllPending: () => ScheduleResult
  /** Devuelve false si no se pudo aplicar (por ejemplo, ya no cabe en el día destino). */
  applySuggestion: (suggestion: Suggestion) => boolean

  setAvailability: (patch: Partial<Omit<Availability, 'fixedBlocks'>>) => void
  addFixedBlock: (block: Omit<FixedBlock, 'id'>) => void
  removeFixedBlock: (id: string) => void

  setIntegration: (id: IntegrationId, connected: boolean) => void
  refreshStatuses: () => void
  resetDemo: () => void
}

function initialState() {
  const seed = buildSeed()
  return {
    user: seed.user,
    availability: seed.availability,
    tasks: seed.tasks,
    integrations: SEED_INTEGRATIONS.map((item) => ({ ...item })),
  }
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      ...initialState(),
      authed: false,
      onboarded: false,
      scheduleConfigured: false,

      updateUser: (patch) =>
        set((state) => ({
          user: {
            ...state.user,
            name: patch.name?.trim() || state.user.name,
            email: patch.email?.trim() || state.user.email,
          },
        })),

      signIn: (email) =>
        set((state) => ({
          authed: true,
          user: { ...state.user, email: email.trim() || state.user.email },
        })),

      signOut: () => set({ authed: false }),
      finishOnboarding: () => set({ onboarded: true }),
      finishScheduleSetup: () => set({ scheduleConfigured: true }),

      addTask: (task) => {
        const created: Task = { ...task, id: uid('task') }
        set((state) => ({ tasks: [...state.tasks, created] }))
        return created
      },

      updateTask: (id, patch) =>
        set((state) => {
          // Un título vacío nunca se guarda.
          const safe =
            patch.title !== undefined && patch.title.trim().length === 0
              ? { ...patch, title: undefined }
              : patch
          return {
            tasks: state.tasks.map((task) => {
              if (task.id !== id) return task
              const next = { ...task, ...safe, title: safe.title?.trim() || task.title }
              // Si cambió la hora y no se dijo el estado, el estado sigue a la hora.
              if ('scheduledAt' in safe && safe.status === undefined && task.status !== 'completada') {
                next.status = next.scheduledAt ? 'programada' : 'pendiente'
              }
              return next
            }),
          }
        }),

      toggleComplete: (id) =>
        set((state) => ({
          tasks: state.tasks.map((task) => {
            if (task.id !== id) return task
            if (task.status === 'completada') {
              return { ...task, status: task.scheduledAt ? 'programada' : 'pendiente' }
            }
            return { ...task, status: 'completada' }
          }),
        })),

      moveTask: (id, scheduledAtISO) =>
        set((state) => ({
          // Una tarea bloqueada (evento de calendario) no se mueve.
          tasks: state.tasks.map((task) =>
            task.id === id && !task.locked
              ? {
                  ...task,
                  scheduledAt: scheduledAtISO,
                  status: task.status === 'completada' ? 'completada' : 'programada',
                }
              : task,
          ),
        })),

      postponeTask: (id, minutes) =>
        set((state) => ({
          tasks: state.tasks.map((task) => {
            // Una completada o una bloqueada no se pospone.
            if (task.id !== id || task.locked || task.status === 'completada') return task
            const base = task.scheduledAt ? toDate(task.scheduledAt) : new Date()
            const next = new Date(base.getTime() + minutes * 60000)
            return { ...task, scheduledAt: next.toISOString(), status: 'programada' }
          }),
        })),

      removeTask: (id) => {
        const removed = get().tasks.find((task) => task.id === id) ?? null
        set((state) => ({ tasks: state.tasks.filter((task) => task.id !== id) }))
        return removed
      },

      restoreTask: (task) =>
        set((state) =>
          state.tasks.some((item) => item.id === task.id) ? state : { tasks: [...state.tasks, task] },
        ),

      scheduleAllPending: () => {
        const state = get()
        // Las bloqueadas (eventos de calendario) nunca se reacomodan.
        const toPlace = state.tasks.filter(
          (task) => !task.locked && task.status !== 'completada' && !task.scheduledAt,
        )
        const overdue = state.tasks.filter(
          (task) => !task.locked && task.status === 'vencida' && task.scheduledAt !== null,
        )
        const now = new Date()
        // Una fecha límite que ya pasó no puede respetarse: se busca el primer hueco libre
        // y la nueva fecha límite pasa a ser el final de ese día.
        const expired = (task: Task) =>
          task.deadline !== null && toDate(task.deadline).getTime() < now.getTime()
        const candidates = [...toPlace, ...overdue].map((task) =>
          expired(task) ? { ...task, deadline: null } : task,
        )
        const busy = state.tasks.filter((task) => !candidates.some((item) => item.id === task.id))
        const result = scheduleTasks(candidates, busy, state.availability, now)

        set({
          tasks: state.tasks.map((task) => {
            const placement = result.placements.find((item) => item.taskId === task.id)
            if (!placement) return task
            const deadline = expired(task)
              ? atMinutes(startOfDay(toDate(placement.scheduledAt)), 23 * 60 + 59).toISOString()
              : task.deadline
            return { ...task, scheduledAt: placement.scheduledAt, deadline, status: 'programada' }
          }),
        })

        return result
      },

      applySuggestion: (suggestion) => {
        const state = get()
        if (suggestion.kind === 'eliminar') {
          return get().removeTask(suggestion.taskId) !== null
        }
        if (suggestion.kind === 'recortar' && suggestion.newDurationMin) {
          get().updateTask(suggestion.taskId, { durationMin: suggestion.newDurationMin })
          return true
        }
        if (suggestion.kind === 'mover' && suggestion.targetDateISO) {
          const task = state.tasks.find((item) => item.id === suggestion.taskId)
          if (!task || task.locked) return false
          const others = state.tasks.filter((item) => item.id !== task.id)
          const targetDay = startOfDay(toDate(suggestion.targetDateISO))
          const now = new Date()
          // Se busca hueco solo en el día destino. Si ya no cabe, no se encima con nada.
          const result = scheduleTasks(
            [{ ...task, scheduledAt: null, deadline: atMinutes(targetDay, 23 * 60 + 59).toISOString() }],
            others,
            state.availability,
            targetDay.getTime() > now.getTime() ? targetDay : now,
            0,
          )
          const placement = result.placements[0]
          if (!placement) return false
          get().moveTask(task.id, placement.scheduledAt)
          return true
        }
        return false
      },

      setAvailability: (patch) =>
        set((state) => ({ availability: { ...state.availability, ...patch } })),

      addFixedBlock: (block) =>
        set((state) => ({
          availability: {
            ...state.availability,
            fixedBlocks: [...state.availability.fixedBlocks, { ...block, id: uid('block') }],
          },
        })),

      removeFixedBlock: (id) =>
        set((state) => ({
          availability: {
            ...state.availability,
            fixedBlocks: state.availability.fixedBlocks.filter((block) => block.id !== id),
          },
        })),

      setIntegration: (id, connected) =>
        set((state) => ({
          integrations: state.integrations.map((item) =>
            item.id === id ? { ...item, connected } : item,
          ),
        })),

      refreshStatuses: () =>
        set((state) => {
          const now = Date.now()
          const today = startOfDay(new Date()).getTime()
          return {
            tasks: state.tasks.map((task) => {
              if (task.status === 'completada') return task
              const pastDeadline = task.deadline ? toDate(task.deadline).getTime() < now : false
              // Una tarea movible de un día anterior que no se hizo se pasó: hay que reacomodarla.
              // Un evento bloqueado que ya pasó simplemente ocurrió.
              const missed =
                !task.locked && task.scheduledAt !== null && toDate(task.scheduledAt).getTime() < today
              const overdue = pastDeadline || missed
              if (overdue && task.status !== 'vencida') return { ...task, status: 'vencida' }
              if (!overdue && task.status === 'vencida') {
                return { ...task, status: task.scheduledAt ? 'programada' : 'pendiente' }
              }
              return task
            }),
          }
        }),

      resetDemo: () => set(initialState()),
    }),
    {
      name: 'aoraa-task',
      version: STORE_VERSION,
      migrate: migratePersistedState,
      // Mezcla profunda de `availability`: un campo nuevo no se pierde al cargar datos viejos.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<AppState>
        return {
          ...current,
          ...saved,
          availability: { ...current.availability, ...(saved.availability ?? {}) },
        }
      },
      partialize: (state) => ({
        user: state.user,
        availability: state.availability,
        tasks: state.tasks,
        integrations: state.integrations,
        authed: state.authed,
        onboarded: state.onboarded,
        scheduleConfigured: state.scheduleConfigured,
      }),
    },
  ),
)

/** Tareas visibles: las de un calendario desconectado no se muestran. */
export function visibleTasks(tasks: Task[], integrations: Integration[]): Task[] {
  return tasks.filter((task) => {
    if (!task.externalOrigin) return true
    const integration = integrations.find((item) => item.id === task.externalOrigin)
    return integration ? integration.connected : true
  })
}

export function useVisibleTasks(): Task[] {
  const tasks = useAppStore((state) => state.tasks)
  const integrations = useAppStore((state) => state.integrations)
  return visibleTasks(tasks, integrations)
}
