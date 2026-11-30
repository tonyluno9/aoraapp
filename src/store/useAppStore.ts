import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type {
  Availability,
  DayConstraint,
  FixedBlock,
  Integration,
  IntegrationId,
  LocationReminder,
  Place,
  Profile,
  ProfileUpdate,
  Resource,
  SleepLog,
  Task,
  TransportMode,
  TransportModeId,
  User,
} from '@/lib/types'
import type { Suggestion } from '@/lib/capacity'
import { SEED_INTEGRATIONS, SEED_PLACES, SEED_TRANSPORT, buildSeed } from '@/lib/seed'
import { DEFAULT_PROFILE, applyExtraUpdates, applyProfileUpdatesToState } from '@/lib/profile'
import { getTravelLookup } from '@/lib/travel/cache'
import { deriveStatus } from '@/lib/status'
import { expandRecurring } from '@/lib/recurrence'
import {
  planAllPending,
  planMoveToDay,
  type PlanContext,
  type ScheduleResult,
} from '@/lib/scheduler'
import { dayKey, toDate } from '@/lib/dates'
import { uid } from '@/lib/id'
import { isThemePreference, type ThemePreference } from '@/lib/theme'
import { DEFAULT_PALETTE, isPaletteId, type PaletteId } from '@/lib/palettes'

/**
 * Versión de los datos guardados. Si cambias su forma, súbela y agrega el paso en
 * `migratePersistedState`: sin migración, zustand descarta lo guardado y vuelve al ejemplo.
 */
export const STORE_VERSION = 5

/** Registros de sueño que se guardan como máximo. */
const MAX_SLEEP_LOGS = 90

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
  if (version < 3) {
    // v2 → v3: perfil, lugares, transporte, recursos, sueño y restricciones de un día.
    // Las tareas se quedan igual: todos sus campos nuevos son opcionales.
    const profile = (state.profile ?? {}) as Partial<Profile>
    state.profile = {
      ...DEFAULT_PROFILE,
      ...profile,
      preferredWindows: { ...DEFAULT_PROFILE.preferredWindows, ...(profile.preferredWindows ?? {}) },
    }
    if (!Array.isArray(state.places)) state.places = SEED_PLACES.map((item) => ({ ...item }))
    if (!Array.isArray(state.transport)) state.transport = SEED_TRANSPORT.map((item) => ({ ...item }))
    if (!Array.isArray(state.resources)) state.resources = []
    if (!Array.isArray(state.sleepLogs)) state.sleepLogs = []
    if (!Array.isArray(state.dayConstraints)) state.dayConstraints = []
    if (!Array.isArray(state.tasks)) state.tasks = []
  }
  if (version < 4) {
    // v3 → v4: recordatorios por lugar. Lo demás se queda igual.
    if (!Array.isArray(state.locationReminders)) state.locationReminders = []
  }
  if (version < 5) {
    // v4 → v5: tema (sigue al sistema por defecto) y lugares donde no se pregunta al llegar.
    if (!isThemePreference(state.theme)) state.theme = 'sistema'
    if (!Array.isArray(state.arrivalMutedPlaceIds)) state.arrivalMutedPlaceIds = []
  }
  return state
}

interface AppState {
  user: User
  availability: Availability
  tasks: Task[]
  integrations: Integration[]
  profile: Profile
  places: Place[]
  transport: TransportMode[]
  resources: Resource[]
  sleepLogs: SleepLog[]
  /** Restricciones de un solo día ("hoy no puedo después de las 8"). */
  dayConstraints: DayConstraint[]
  /** "Recuérdame el pan cuando pase cerca de la panadería". */
  locationReminders: LocationReminder[]
  /** Tema de la app: sistema (por defecto), claro u oscuro. */
  theme: ThemePreference
  /** Estilo de color (Classic, Sakura, Ónix…): aros, logo y acentos. */
  palette: PaletteId
  /** Lugares donde la persona pidió "No preguntar otra vez aquí" al llegar. */
  arrivalMutedPlaceIds: string[]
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

  setProfile: (patch: Partial<Profile>) => void
  addPlace: (place: Omit<Place, 'id'>) => Place
  updatePlace: (id: string, patch: Partial<Omit<Place, 'id'>>) => void
  /** Quita el lugar y lo desliga de tareas, bloques fijos y recursos. */
  removePlace: (id: string) => void
  setTransport: (mode: TransportModeId, patch: Partial<Omit<TransportMode, 'mode'>>) => void
  /** "No lo uso": quita el medio de la lista. */
  removeTransport: (mode: TransportModeId) => void
  setTheme: (theme: ThemePreference) => void
  setPalette: (palette: PaletteId) => void
  muteArrivalPlace: (placeId: string) => void
  unmuteArrivalPlace: (placeId: string) => void
  addResource: (resource: Omit<Resource, 'id'>) => Resource
  updateResource: (id: string, patch: Partial<Omit<Resource, 'id'>>) => void
  /** Quita el recurso y lo desliga de las tareas. */
  removeResource: (id: string) => void
  /** Guarda (o reemplaza) cuánto se durmió un día. */
  logSleep: (date: string, minutes: number) => void
  /** Aplica lo que se entendió de una frase: el coche en el taller, "hoy no puedo después de las 8"… */
  applyProfileUpdates: (updates: ProfileUpdate[]) => void
  removeDayConstraint: (date: string) => void
  addLocationReminder: (reminder: Omit<LocationReminder, 'id' | 'active'> & { active?: boolean }) => LocationReminder
  updateLocationReminder: (id: string, patch: Partial<Omit<LocationReminder, 'id'>>) => void
  removeLocationReminder: (id: string) => void
  /**
   * Aplica una reorganización ya calculada (reglas o IA revisada con el motor).
   * Devuelve lo anterior para poder deshacer.
   */
  applySchedulePatch: (patch: SchedulePatch) => SchedulePatch
  /** Reemplaza el estado con lo que llegó del servidor (modo nube). */
  hydrateFromCloud: (patch: Partial<CloudHydration>) => void
  /** Crea las repeticiones de las tareas que se repiten en los próximos días. */
  expandRecurrences: (horizonDays?: number) => void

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
    profile: { ...DEFAULT_PROFILE, preferredWindows: { ...DEFAULT_PROFILE.preferredWindows } },
    places: SEED_PLACES.map((item) => ({ ...item })),
    transport: SEED_TRANSPORT.map((item) => ({ ...item })),
    resources: [] as Resource[],
    sleepLogs: [] as SleepLog[],
    dayConstraints: [] as DayConstraint[],
    locationReminders: [] as LocationReminder[],
  }
}

/** Lo que cambia una reorganización de la semana. */
export interface SchedulePatch {
  tasks: Task[]
  profile: Profile
  dayConstraints: DayConstraint[]
}

/** Lo que puede llegar del servidor al iniciar sesión. */
export interface CloudHydration {
  user: User
  availability: Availability
  tasks: Task[]
  profile: Profile
  places: Place[]
  transport: TransportMode[]
  resources: Resource[]
  sleepLogs: SleepLog[]
  dayConstraints: DayConstraint[]
  locationReminders: LocationReminder[]
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      ...initialState(),
      theme: 'sistema' as ThemePreference,
      palette: DEFAULT_PALETTE as PaletteId,
      arrivalMutedPlaceIds: [] as string[],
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
        const { result, tasks } = planAllPending(state.tasks, planContextFrom(state, new Date()))
        set({ tasks })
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
          // Se busca hueco solo en el día destino. Si ya no cabe, no se encima con nada.
          const placement = planMoveToDay(
            task,
            others,
            suggestion.targetDateISO,
            planContextFrom(state, new Date()),
          )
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

      setProfile: (patch) => set((state) => ({ profile: { ...state.profile, ...patch } })),

      addPlace: (place) => {
        const created: Place = { ...place, id: uid('place') }
        set((state) => ({ places: [...state.places, created] }))
        return created
      },

      updatePlace: (id, patch) =>
        set((state) => ({
          places: state.places.map((place) => (place.id === id ? { ...place, ...patch } : place)),
        })),

      removePlace: (id) =>
        set((state) => ({
          places: state.places.filter((place) => place.id !== id),
          arrivalMutedPlaceIds: state.arrivalMutedPlaceIds.filter((item) => item !== id),
          locationReminders: state.locationReminders.filter((item) => item.placeId !== id),
          tasks: state.tasks.map((task) => (task.placeId === id ? { ...task, placeId: undefined } : task)),
          resources: state.resources.map((item) =>
            item.placeId === id ? { ...item, placeId: undefined } : item,
          ),
          availability: {
            ...state.availability,
            fixedBlocks: state.availability.fixedBlocks.map((block) =>
              block.placeId === id ? { ...block, placeId: undefined } : block,
            ),
          },
        })),

      setTransport: (mode, patch) =>
        set((state) => ({
          transport: state.transport.some((item) => item.mode === mode)
            ? state.transport.map((item) => (item.mode === mode ? { ...item, ...patch } : item))
            : [...state.transport, { available: true, ...patch, mode }],
        })),

      removeTransport: (mode) =>
        set((state) => ({ transport: state.transport.filter((item) => item.mode !== mode) })),

      setTheme: (theme) => set({ theme }),

      setPalette: (palette) => set({ palette }),

      muteArrivalPlace: (placeId) =>
        set((state) =>
          state.arrivalMutedPlaceIds.includes(placeId)
            ? state
            : { arrivalMutedPlaceIds: [...state.arrivalMutedPlaceIds, placeId] },
        ),

      unmuteArrivalPlace: (placeId) =>
        set((state) => ({ arrivalMutedPlaceIds: state.arrivalMutedPlaceIds.filter((id) => id !== placeId) })),

      addResource: (resource) => {
        const created: Resource = { ...resource, id: uid('resource') }
        set((state) => ({ resources: [...state.resources, created] }))
        return created
      },

      updateResource: (id, patch) =>
        set((state) => ({
          resources: state.resources.map((item) => (item.id === id ? { ...item, ...patch } : item)),
        })),

      removeResource: (id) =>
        set((state) => ({
          resources: state.resources.filter((item) => item.id !== id),
          tasks: state.tasks.map((task) =>
            task.resourceId === id ? { ...task, resourceId: undefined } : task,
          ),
        })),

      logSleep: (date, minutes) =>
        set((state) => ({
          sleepLogs: [
            ...state.sleepLogs.filter((log) => log.date !== date),
            { date, minutes: Math.max(0, Math.round(minutes)) },
          ]
            .sort((a, b) => a.date.localeCompare(b.date))
            .slice(-MAX_SLEEP_LOGS),
        })),

      applyProfileUpdates: (updates) =>
        set((state) => {
          const base = applyProfileUpdatesToState(state, updates, new Date())
          const extra = applyExtraUpdates({ ...state, places: base.places }, updates)
          return { ...base, ...extra, sleepLogs: extra.sleepLogs.slice(-MAX_SLEEP_LOGS) }
        }),

      removeDayConstraint: (date) =>
        set((state) => ({ dayConstraints: state.dayConstraints.filter((item) => item.date !== date) })),

      addLocationReminder: (reminder) => {
        const created: LocationReminder = { active: true, ...reminder, id: uid('reminder') }
        set((state) => ({ locationReminders: [...state.locationReminders, created] }))
        return created
      },

      updateLocationReminder: (id, patch) =>
        set((state) => ({
          locationReminders: state.locationReminders.map((item) =>
            item.id === id ? { ...item, ...patch } : item,
          ),
        })),

      removeLocationReminder: (id) =>
        set((state) => ({ locationReminders: state.locationReminders.filter((item) => item.id !== id) })),

      applySchedulePatch: (patch) => {
        const { tasks, profile, dayConstraints } = get()
        set({ tasks: patch.tasks, profile: patch.profile, dayConstraints: patch.dayConstraints })
        return { tasks, profile, dayConstraints }
      },

      hydrateFromCloud: (patch) => set(() => ({ ...patch })),

      expandRecurrences: (horizonDays = 14) =>
        set((state) => {
          const tasks = expandRecurring(state.tasks, new Date(), horizonDays)
          return tasks === state.tasks ? {} : { tasks }
        }),

      refreshStatuses: () =>
        set((state) => {
          const now = new Date()
          let changed = false
          const tasks = state.tasks.map((task) => {
            const status = deriveStatus(task, now)
            if (status === task.status) return task
            changed = true
            return { ...task, status }
          })
          return changed ? { tasks } : {}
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
          profile: { ...current.profile, ...(saved.profile ?? {}) },
          // Un estilo que ya no existe (o datos viejos sin él) vuelve a Classic.
          palette: isPaletteId(saved.palette) ? saved.palette : current.palette,
        }
      },
      partialize: (state) => ({
        user: state.user,
        availability: state.availability,
        tasks: state.tasks,
        integrations: state.integrations,
        profile: state.profile,
        places: state.places,
        transport: state.transport,
        resources: state.resources,
        sleepLogs: state.sleepLogs,
        dayConstraints: state.dayConstraints,
        locationReminders: state.locationReminders,
        theme: state.theme,
        palette: state.palette,
        arrivalMutedPlaceIds: state.arrivalMutedPlaceIds,
        authed: state.authed,
        onboarded: state.onboarded,
        scheduleConfigured: state.scheduleConfigured,
      }),
    },
  ),
)

/** Contexto del planeador con todo lo que sabe el estado. */
export function planContextFrom(
  state: Pick<
    AppState,
    'availability' | 'profile' | 'places' | 'transport' | 'resources' | 'dayConstraints'
  >,
  from: Date,
): PlanContext {
  const today = dayKey(from)
  const context: PlanContext = {
    availability: state.availability,
    profile: state.profile,
    places: state.places,
    transport: state.transport,
    resources: state.resources,
    dayConstraints: state.dayConstraints.filter((item) => item.date >= today),
    from,
  }
  // Traslados calculados con Google Maps (modo nube); sin ellos, las reglas de siempre.
  const lookup = getTravelLookup()
  if (lookup.size > 0) context.travelLookup = lookup
  return context
}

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
