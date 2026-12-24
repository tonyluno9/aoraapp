import { planContextFrom, useAppStore } from '@/store/useAppStore'
import type { ParsedTask } from './parser'
import { hasExplicitDuration } from './parser'
import { applyLearnedDurations } from './learning'
import { applyScienceDefaults, scienceWarning } from './science'
import { splitLongTasks } from './sessions'
import { applyProfileUpdatesToState } from './profile'
import { planCaptured } from './scheduler'
import { dayKey, formatTime } from './dates'
import type { ProfileUpdate, Task, TaskSource } from './types'

/** Campos del intérprete que la tarjeta no muestra pero la tarea sí guarda. */
export type DraftExtras = Pick<
  Task,
  'placeId' | 'attendance' | 'setupMin' | 'teardownMin' | 'resourceId' | 'recurrenceRule' | 'notes' | 'reminderMin'
> & { placeAlias?: string }

export function extrasOf(item: ParsedTask): DraftExtras {
  const extras: DraftExtras = {}
  if (item.placeId) extras.placeId = item.placeId
  if (item.placeId && item.placeAlias) extras.placeAlias = item.placeAlias
  if (item.attendance) extras.attendance = item.attendance
  if (item.setupMin !== undefined) extras.setupMin = item.setupMin
  if (item.teardownMin !== undefined) extras.teardownMin = item.teardownMin
  if (item.resourceId) extras.resourceId = item.resourceId
  if (item.recurrenceRule) extras.recurrenceRule = item.recurrenceRule
  if (item.reminderMin !== undefined) extras.reminderMin = item.reminderMin
  if (item.notes) extras.notes = item.notes
  return extras
}

export interface PlannedDraft extends DraftExtras {
  id: string
  title: string
  category: Task['category']
  priority: Task['priority']
  durationMin: number
  scheduledAt: string | null
  deadline: string | null
  explanation: string
  conflict?: string
}

/**
 * Lo entendido de una frase, ya acomodado en la semana y listo para confirmar o guardar. Lo usan
 * la hoja de captura y el chat (docs/20), para que las dos acomoden igual.
 */
export function planParsed(
  tasks: ParsedTask[],
  options: { updates?: ProfileUpdate[]; afterIds?: Record<string, string>; source: TaskSource; now?: Date },
): PlannedDraft[] {
  const state = useAppStore.getState()
  const profile = state.profile
  const now = options.now ?? new Date()
  const updates = options.updates ?? []
  // Lo largo (estudiar 6 horas) va en sesiones repartidas antes de la fecha límite. Con lo que AORA
  // aprendió de tus tiempos reales (src/lib/learning.ts), si no dijiste cuánto dura.
  const learned = applyScienceDefaults(applyLearnedDurations(tasks, profile.learnedDurations, hasExplicitDuration).tasks, hasExplicitDuration)
  const parsed = splitLongTasks(learned, now, profile.focusBlockMin)

  const asTask = (item: ParsedTask): Task => ({
    id: item.id,
    title: item.title,
    category: item.category,
    priority: item.priority,
    status: item.scheduledAt ? 'programada' : 'pendiente',
    durationMin: item.durationMin,
    scheduledAt: item.scheduledAt ?? null,
    deadline: item.deadline,
    locked: false,
    source: options.source,
    ...extrasOf(item),
  })

  // Se planea como si lo que se entendió del perfil ya estuviera guardado ("el coche está en el
  // taller y mañana voy al gimnasio"): se guarda de verdad al confirmar.
  const preview = applyProfileUpdatesToState(state, updates, now)

  // Las tareas con hora dicha ocupan su lugar: las flexibles de la misma frase no deben caer
  // encima. Las demás se acomodan una por una: si la persona dijo un día ("mañana entregar…"), se
  // busca hueco desde ese día y no antes. Las secuencias ("lo imprimo y luego lo entrego") van
  // después de la anterior.
  // "El sábado no puedo, tengo torneo": el torneo es la razón de bloquear el sábado, así que va
  // ese día aunque el día quede cerrado para lo demás.
  const blocked = new Set(updates.flatMap((update) => (update.kind === 'bloqueo-dia' ? [update.date] : [])))
  const onBlockedDay = (item: ParsedTask) => {
    const when = item.scheduledAt ?? item.preferredDay
    return Boolean(when) && blocked.has(dayKey(when as string))
  }
  const context = planContextFrom({ ...state, ...preview }, now)
  const toPlan = (items: ParsedTask[], ctx: typeof context) =>
    planCaptured(
      items.map((item) => ({ task: asTask(item), preferredDay: item.preferredDay, afterId: options.afterIds?.[item.id] })),
      state.tasks,
      ctx,
    )
  const regular = toPlan(parsed.filter((item) => !onBlockedDay(item)), context)
  const reasons = toPlan(parsed.filter(onBlockedDay), planContextFrom(state, now))
  const placements = [...regular.placements, ...reasons.placements]
  const conflicts = [...regular.conflicts, ...reasons.conflicts]

  return parsed.map((item) => {
    const placement = placements.find((entry) => entry.taskId === item.id)
    const conflict = conflicts.find((entry) => entry.taskId === item.id)
    // Una hora que pusiste y va contra lo que dice la ciencia del sueño: se avisa (docs/18).
    const warning = item.scheduledAt ? scienceWarning({ ...item, scheduledAt: item.scheduledAt }, profile.bedtimeMin) : null
    return {
      id: item.id,
      title: item.title,
      category: item.category,
      priority: item.priority,
      durationMin: item.durationMin,
      scheduledAt: item.scheduledAt ?? placement?.scheduledAt ?? null,
      deadline: item.deadline,
      explanation: `${
        item.scheduledAt
          ? `Respetamos la hora que dijiste: ${formatTime(item.scheduledAt)}.`
          : (placement?.explanation ?? 'Sin hueco disponible; queda en pendientes.')
      }${item.notes ? ` ${item.notes}` : ''}${warning ? ` ${warning}` : ''}`,
      conflict: conflict?.reason,
      ...extrasOf(item),
    }
  })
}

/** Guarda lo planeado como tareas (y el apodo con que se dijo el lugar). Devuelve las creadas. */
export function savePlanned(drafts: PlannedDraft[], source: TaskSource): Task[] {
  const store = useAppStore.getState()
  for (const draft of drafts) rememberAlias(draft)
  return drafts.map((draft) =>
    store.addTask({
      title: draft.title.trim() || 'Tarea nueva',
      category: draft.category,
      priority: draft.priority,
      status: draft.scheduledAt ? 'programada' : 'pendiente',
      durationMin: draft.durationMin,
      scheduledAt: draft.scheduledAt,
      deadline: draft.deadline,
      locked: false,
      source,
      recurrence: null,
      placeId: draft.placeId,
      attendance: draft.attendance,
      setupMin: draft.setupMin,
      teardownMin: draft.teardownMin,
      resourceId: draft.resourceId,
      ...(draft.recurrenceRule ? { recurrenceRule: draft.recurrenceRule } : {}),
      ...(draft.notes ? { notes: draft.notes } : {}),
      ...(draft.reminderMin !== undefined ? { reminderMin: draft.reminderMin } : {}),
    }),
  )
}

/** "A la Facultad de Ingeniería" con tu Escuela: ese nombre se queda de apodo del lugar. */
function rememberAlias({ placeId, placeAlias }: DraftExtras): void {
  if (!placeId || !placeAlias) return
  const store = useAppStore.getState()
  const place = store.places.find((item) => item.id === placeId)
  const aliases = place?.aliases ?? []
  if (!place || aliases.some((alias) => alias.toLowerCase() === placeAlias.toLowerCase())) return
  store.updatePlace(place.id, { aliases: [...aliases, placeAlias].slice(-12) })
}
