import { replaceMeals, type Meal } from '@/lib/meals'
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
import { detachFromSeries, expandRecurring, repeats, seriesIds } from '@/lib/recurrence'
import { observeCompletion } from '@/lib/learning'
import {
  planAllPending,
  planMoveToDay,
  type PlanContext,
  type ScheduleResult,
} from '@/lib/scheduler'
import { dayKey, toDate } from '@/lib/dates'
import type { OnboardingAnswers } from '@/lib/onboarding'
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

export interface AppState {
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
  /**
   * Escuchar siempre con la app abierta (docs/09 §4.4): el aro oye su nombre, «Aura», y lo que
   * sigue. Apagado hasta que la persona lo enciende la primera vez (el navegador pide permiso).
   */
  voiceAlways: boolean
  /** Aura contesta en voz alta lo que hizo ("Aquí está tu semana"). */
  voiceReplies: boolean
  /** Sonidos cortos al escuchar, entender, cambiar y guardar (src/lib/sounds.ts). */
  voiceSounds: boolean
  /** Plan forzado desde Ajustes → Desarrollador; gana al que llega de la nube. null: el real. */
  planOverride: 'gratis' | 'pro' | null
  /** Hay respuestas de la bienvenida que todavía no suben a la nube (src/lib/cloud/sync.ts). */
  onboardingToUpload: boolean
  /** Ya vio (o saltó) el tutorial guiado; sale solo la primera vez en Inicio. */
  tourDone: boolean
  setTourDone: (done: boolean) => void
  setOnboardingToUpload: (pending: boolean) => void
  /**
   * La frase de la bienvenida con varias tareas: al crear la cuenta, Haiku la vuelve a leer y
   * cambia esas tareas por las corregidas (src/lib/onboardingReview.ts). null: nada pendiente.
   */
  pendingPhrase: { text: string; taskIds: string[] } | null
  setPendingPhrase: (pending: { text: string; taskIds: string[] } | null) => void
  /** Lugares donde la persona pidió "No preguntar otra vez aquí" al llegar. */
  arrivalMutedPlaceIds: string[]
  authed: boolean
  onboarded: boolean
  scheduleConfigured: boolean

  signIn: (email: string) => void
  updateUser: (patch: { name?: string; email?: string }) => void
  signOut: () => void
  finishOnboarding: () => void
  /** Solo para probar: vuelve a mostrar bienvenida, entrada y horario, sin borrar datos. */
  restartOnboarding: () => void
  /**
   * Guarda lo que contestó en la bienvenida. Quita los datos de demostración (tareas, lugares y
   * conexiones de ejemplo) para que la semana sea la suya; lo que ya era suyo se queda.
   */
  applyOnboarding: (answers: OnboardingAnswers) => void
  finishScheduleSetup: () => void

  addTask: (task: Omit<Task, 'id'>) => Task
  updateTask: (id: string, patch: Partial<Task>) => void
  toggleComplete: (id: string) => void
  moveTask: (id: string, scheduledAtISO: string) => void
  postponeTask: (id: string, minutes: number) => void
  /** Devuelve la tarea eliminada para poder deshacer exactamente esa. */
  removeTask: (id: string) => Task | null
  restoreTask: (task: Task) => void
  /** Quita la tarea con todas sus repeticiones (deshacer algo recién creado, "toda la serie"). */
  removeSeries: (id: string) => Task[]

  scheduleAllPending: () => ScheduleResult
  /** Devuelve false si no se pudo aplicar (por ejemplo, ya no cabe en el día destino). */
  applySuggestion: (suggestion: Suggestion) => boolean

  setAvailability: (patch: Partial<Omit<Availability, 'fixedBlocks'>>) => void
  addFixedBlock: (block: Omit<FixedBlock, 'id'>) => void
  removeFixedBlock: (id: string) => void
  /** Cambia tus comidas (bloques fijos "Desayuno", "Comida"…) sin tocar los demás bloques. */
  setMeals: (meals: Meal[]) => void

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
  setVoiceAlways: (on: boolean) => void
  setVoiceReplies: (on: boolean) => void
  setVoiceSounds: (on: boolean) => void
  /** Solo para probar (Ajustes → Desarrollador): el plan local, sin cobro. */
  setPlanForTesting: (plan: 'gratis' | 'pro') => void
  /** Quita varias tareas de una vez y devuelve las quitadas, para poder deshacer. */
  removeTasks: (ids: string[]) => Task[]
  restoreTasks: (tasks: Task[]) => void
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
      voiceAlways: false,
      voiceReplies: true,
      voiceSounds: true,
      planOverride: null as 'gratis' | 'pro' | null,
      onboardingToUpload: false,
      tourDone: false,
      setTourDone: (done) => set({ tourDone: done }),
      setOnboardingToUpload: (pending) => set({ onboardingToUpload: pending }),
      pendingPhrase: null as { text: string; taskIds: string[] } | null,
      setPendingPhrase: (pending) => set({ pendingPhrase: pending }),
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
      restartOnboarding: () => set({ onboarded: false, authed: false, scheduleConfigured: false }),

      applyOnboarding: (answers) =>
        set((state) => {
          const demo = state.tasks.some((task) => task.id.startsWith('seed-'))
          const stamp = Date.now().toString(36)
          const places = answers.places
            ? answers.places.map((place, index) => ({
                id: `place-${stamp}-${index}`,
                name: place.name,
                kind: place.kind,
                radiusM: 150,
              }))
            : demo
              ? []
              : state.places
          return {
            user: { ...state.user, name: answers.name.trim() },
            availability: {
              days: answers.schedule.days,
              startMin: answers.schedule.startMin,
              endMin: answers.schedule.endMin,
              fixedBlocks: answers.schedule.blocks.map((block, index) => ({ ...block, id: `block-${stamp}-${index}` })),
            },
            profile: {
              ...state.profile,
              occupation: answers.occupation ?? state.profile.occupation,
              bedtimeMin: answers.bedtimeMin,
              wakeMin: answers.wakeMin,
              sleepTargetMin: answers.sleepTargetMin,
            },
            places,
            transport: answers.transport
              ? answers.transport.map((mode) => ({ mode, available: true }))
              : state.transport,
            tasks: state.tasks.filter((task) => !task.id.startsWith('seed-')),
            ...(demo
              ? {
                  integrations: state.integrations.map((item) => ({ ...item, connected: false })),
                  resources: [],
                  sleepLogs: [],
                  dayConstraints: [],
                  locationReminders: [],
                }
              : {}),
            scheduleConfigured: true,
            onboardingToUpload: true,
          }
        }),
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
          const target = state.tasks.find((task) => task.id === id)
          const newRule = 'recurrenceRule' in safe
          let tasks = state.tasks
          if (target && newRule && repeats(target)) {
            // Cambió cada cuándo se repite: las repeticiones que faltan se vuelven a crear.
            const now = Date.now()
            const others = new Set(seriesIds(tasks, id).filter((item) => item !== id))
            tasks = tasks.filter(
              (task) => !others.has(task.id) || task.status === 'completada' || !task.scheduledAt || toDate(task.scheduledAt).getTime() < now,
            )
          } else if (target && 'scheduledAt' in safe && safe.scheduledAt !== target.scheduledAt) {
            // Mover un día de algo que se repite mueve solo ese día.
            tasks = moveable(tasks, id)
          }
          return {
            tasks: tasks.map((task) => {
              if (task.id !== id) return task
              const next = { ...task, ...safe, title: safe.title?.trim() || task.title }
              // Con regla propia deja de ser la repetición de otra.
              if (newRule && next.seriesId && next.seriesId !== next.id) next.seriesId = undefined
              // Si cambió la hora y no se dijo el estado, el estado sigue a la hora.
              if ('scheduledAt' in safe && safe.status === undefined && task.status !== 'completada') {
                next.status = next.scheduledAt ? 'programada' : 'pendiente'
              }
              return next
            }),
          }
        }),

      toggleComplete: (id) =>
        set((state) => {
          const done = state.tasks.find((task) => task.id === id && task.status !== 'completada')
          // Al marcarla como hecha, AORA aprende cuánto tardó de verdad (src/lib/learning.ts).
          const learned = done ? observeCompletion(state.profile.learnedDurations, done, new Date()) : state.profile.learnedDurations
          return {
            tasks: state.tasks.map((task) => {
              if (task.id !== id) return task
              if (task.status === 'completada') {
                return { ...task, status: task.scheduledAt ? 'programada' : 'pendiente' }
              }
              return { ...task, status: 'completada' }
            }),
            ...(learned !== state.profile.learnedDurations ? { profile: { ...state.profile, learnedDurations: learned } } : {}),
          }
        }),

      moveTask: (id, scheduledAtISO) =>
        set((state) => ({
          // Una tarea bloqueada (evento de calendario) no se mueve. De una que se repite se mueve
          // solo ese día.
          tasks: moveable(state.tasks, id).map((task) =>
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
          tasks: moveable(state.tasks, id).map((task) => {
            // Una completada o una bloqueada no se pospone.
            if (task.id !== id || task.locked || task.status === 'completada') return task
            const base = task.scheduledAt ? toDate(task.scheduledAt) : new Date()
            const next = new Date(base.getTime() + minutes * 60000)
            return { ...task, scheduledAt: next.toISOString(), status: 'programada' }
          }),
        })),

      // De algo que se repite se quita solo ese día: los demás siguen y ese no vuelve a salir.
      removeTask: (id) => {
        const tasks = detachFromSeries(get().tasks, id)
        const removed = tasks.find((task) => task.id === id) ?? null
        set({ tasks: tasks.filter((task) => task.id !== id) })
        return removed
      },

      removeSeries: (id) => {
        const ids = new Set(seriesIds(get().tasks, id))
        const removed = get().tasks.filter((task) => ids.has(task.id))
        if (removed.length) set((state) => ({ tasks: state.tasks.filter((task) => !ids.has(task.id)) }))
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

      setMeals: (meals) =>
        set((state) => ({
          availability: { ...state.availability, fixedBlocks: replaceMeals(state.availability.fixedBlocks, meals, () => uid('block')) },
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

      setVoiceAlways: (on) => set({ voiceAlways: on }),

      setVoiceReplies: (on) => set({ voiceReplies: on }),
      setVoiceSounds: (on) => set({ voiceSounds: on }),

      setPlanForTesting: (plan) =>
        set((state) => ({ user: { ...state.user, plan }, planOverride: plan === 'pro' ? 'pro' : null })),

      removeTasks: (ids) => {
        const wanted = new Set(ids)
        const current = get().tasks
        if (!current.some((task) => wanted.has(task.id))) return []
        // Si se van todas las de una serie, se va la serie; si no, solo esos días.
        const tasks = ids.reduce((list, id) => {
          const task = list.find((item) => item.id === id)
          if (!task || !repeats(task)) return list
          return seriesIds(list, id).every((item) => wanted.has(item)) ? list : detachFromSeries(list, id)
        }, current)
        const removed = tasks.filter((task) => wanted.has(task.id))
        set({ tasks: tasks.filter((task) => !wanted.has(task.id)) })
        return removed
      },

      restoreTasks: (tasks) =>
        set((state) => {
          const present = new Set(state.tasks.map((task) => task.id))
          const missing = tasks.filter((task) => !present.has(task.id))
          return missing.length ? { tasks: [...state.tasks, ...missing] } : state
        }),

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
        voiceAlways: state.voiceAlways,
        voiceReplies: state.voiceReplies,
        voiceSounds: state.voiceSounds,
        planOverride: state.planOverride,
        onboardingToUpload: state.onboardingToUpload,
        pendingPhrase: state.pendingPhrase,
        tourDone: state.tourDone,
        arrivalMutedPlaceIds: state.arrivalMutedPlaceIds,
        authed: state.authed,
        onboarded: state.onboarded,
        scheduleConfigured: state.scheduleConfigured,
      }),
    },
  ),
)

/** La lista con esa tarea ya fuera de su serie, lista para moverla sola (las fijas no se tocan). */
function moveable(tasks: Task[], id: string): Task[] {
  const task = tasks.find((item) => item.id === id)
  return task && !task.locked && task.status !== 'completada' && repeats(task) ? detachFromSeries(tasks, id) : tasks
}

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
