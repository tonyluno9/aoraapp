import type {
  EstimateResult,
  InterpretConstraint,
  InterpretResult,
  InterpretTask,
  ProfileUpdateResult,
} from '../../../supabase/functions/_shared/contracts.ts'
import type { Category, Place, PlaceKind, ProfileUpdate, RecurrenceRule, Resource, TransportModeId } from '../types'
import { CATEGORIES } from '../types'
import { addDays, atMinutes, dayKey, startOfDay } from '../dates'
import type { ParsedTask } from '../parser'
import { normalizeText } from '../parser'
import { sameName } from '../profile'
import { uid } from '../id'
import { occursOn } from '../recurrence'
import type { ReviewField } from './confidence'

/**
 * Convierte lo que devolvió la IA en lo mismo que produce el intérprete local: tareas
 * (`ParsedTask`) y cambios de perfil (`ProfileUpdate`). Así la vista previa, el planeador y
 * el guardado no cambian. Los códigos de lugar y recurso (c, e, r1…) se resuelven con los
 * de la agenda compacta que se mandó; un nombre nuevo se propone como lugar o recurso nuevo.
 */

export interface AgendaCodes {
  placeCodes: Record<string, string>
  resourceCodes: Record<string, string>
}

export interface ConvertContext {
  now: Date
  places: Place[]
  resources: Resource[]
  codes: AgendaCodes
  /** Para el título de la tarjeta: "voz" o "texto" no importan aquí. */
  raw?: string
}

export interface ConvertedCapture {
  tasks: ParsedTask[]
  profileUpdates: ProfileUpdate[]
  /** Tarea → la que va antes (secuencias, after_index). */
  afterIds: Record<string, string>
  /** Campos a revisar por tarea (duración estimada, sin duración). */
  review: Record<string, ReviewField[]>
  clarification: { question: string; options: string[] } | null
  offTopic: boolean
}

const UNATTENDED_DEFAULT_MIN = 120
const PRESENT_DEFAULT_MIN = 30

const PLACE_HINTS: Array<[PlaceKind, RegExp]> = [
  ['casa', /\bcasa\b/],
  ['escuela', /\b(escuela|universidad|uni|facultad|prepa|colegio|biblioteca)\b/],
  ['trabajo', /\b(trabajo|oficina)\b/],
  ['gimnasio', /\b(gimnasio|gym|alberca)\b/],
  ['tienda', /\b(tienda|super|mercado|panaderia|farmacia|tortilleria|papeleria|oxxo)\b/],
]

function placeKindOf(name: string): PlaceKind {
  const norm = normalizeText(name)
  for (const [kind, pattern] of PLACE_HINTS) if (pattern.test(norm)) return kind
  return 'otro'
}

/** 'YYYY-MM-DD' + 'HH:MM' en hora local. */
function localDate(day: string, time = '00:00'): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{1,2}:\d{2}$/.test(time)) return null
  const date = new Date(`${day}T${time.padStart(5, '0')}:00`)
  return Number.isNaN(date.getTime()) ? null : date
}

function minutesOf(time: string | null): number | null {
  if (!time) return null
  const match = /^(\d{1,2}):(\d{2})$/.exec(time)
  if (!match) return null
  const value = Number(match[1]) * 60 + Number(match[2])
  return value >= 0 && value <= 24 * 60 ? value : null
}

const FREQ: Record<'daily' | 'weekly' | 'monthly', RecurrenceRule['freq']> = {
  daily: 'diaria',
  weekly: 'semanal',
  monthly: 'mensual',
}

function recurrenceOf(value: InterpretTask['recurrence']): RecurrenceRule | undefined {
  if (!value) return undefined
  const rule: RecurrenceRule = { freq: FREQ[value.freq] ?? 'semanal' }
  const days = value.by_day.filter((day) => day >= 0 && day <= 6)
  if (days.length > 0) rule.days = days
  if (value.by_month_day && value.by_month_day >= 1 && value.by_month_day <= 31) rule.dayOfMonth = value.by_month_day
  const until = value.until ? localDate(value.until, '23:59') : null
  if (until) rule.until = until.toISOString()
  return rule
}

const MODE_WORDS: Array<[TransportModeId, RegExp]> = [
  ['coche', /\b(coche|carro|auto|camioneta)\b/],
  ['moto', /\bmoto/],
  ['bici', /\bbici/],
  ['transporte', /\b(transporte|metro|camion|metrobus|publico)\b/],
  ['pie', /\b(pie|caminar|caminando)\b/],
]

function modeOf(subject: string | null): TransportModeId | null {
  if (!subject) return null
  const norm = normalizeText(subject)
  for (const [mode, pattern] of MODE_WORDS) if (pattern.test(norm)) return mode
  return null
}

/** Fechas de la vigencia de una restricción (por defecto, hoy). Máximo 31. */
function datesOf(constraint: InterpretConstraint, now: Date): string[] {
  const from = constraint.valid_from ? localDate(constraint.valid_from) : startOfDay(now)
  const until = constraint.valid_until ? localDate(constraint.valid_until) : null
  const start = from ?? startOfDay(now)
  const end =
    until ?? (constraint.days.length > 0 ? addDays(start, 27) : start)
  const out: string[] = []
  for (let date = startOfDay(start); date.getTime() <= end.getTime() && out.length < 31; date = addDays(date, 1)) {
    if (constraint.days.length === 0 || constraint.days.includes(date.getDay())) out.push(dayKey(date))
  }
  return out
}

/** Una restricción de la IA en cambios de perfil que el store ya sabe aplicar. */
export function constraintToUpdates(constraint: InterpretConstraint, now: Date): ProfileUpdate[] {
  const start = minutesOf(constraint.start)
  const end = minutesOf(constraint.end)
  switch (constraint.kind) {
    case 'no_antes_de': {
      const value = start ?? end
      if (value === null) return []
      return datesOf(constraint, now).map((date) => ({ kind: 'disponibilidad-dia', date, startMin: value }))
    }
    case 'no_despues_de': {
      const value = start ?? end
      if (value === null) return []
      return datesOf(constraint, now).map((date) => ({ kind: 'disponibilidad-dia', date, endMin: value }))
    }
    case 'bloqueo': {
      const dates = datesOf(constraint, now)
      if (start === null && end === null) return dates.map((date) => ({ kind: 'bloqueo-dia', date }))
      if (start === null && end !== null) return dates.map((date) => ({ kind: 'disponibilidad-dia', date, startMin: end }))
      if (end === null && start !== null) return dates.map((date) => ({ kind: 'disponibilidad-dia', date, endMin: start }))
      return dates.map((date) => ({
        kind: 'bloque-ocupado',
        date,
        startMin: start as number,
        endMin: end as number,
        label: constraint.subject?.slice(0, 60) || 'Ocupado',
      }))
    }
    case 'recurso_ventana': {
      const name = constraint.subject?.trim()
      if (!name) return []
      const resourceName = name.charAt(0).toUpperCase() + name.slice(1)
      // "Hasta las 3" de un día concreto: límite de ese día. Con días de la semana: ventana.
      if (constraint.days.length === 0 && start === null && end !== null) {
        return datesOf(constraint, now).map((date) => ({ kind: 'limite-recurso', resourceName, untilMin: end, date }))
      }
      return [
        {
          kind: 'ventana-recurso',
          resourceName,
          days: constraint.days.length > 0 ? constraint.days : [0, 1, 2, 3, 4, 5, 6],
          startMin: start ?? 0,
          endMin: end ?? 24 * 60,
        },
      ]
    }
    case 'ventana_categoria': {
      const category = normalizeText(constraint.subject ?? '') as Category
      if (!(CATEGORIES as string[]).includes(category) || start === null || end === null || end <= start) return []
      return [{ kind: 'ventana-categoria', category, startMin: start, endMin: end }]
    }
    case 'transporte_no_disponible': {
      const mode = modeOf(constraint.subject)
      if (!mode) return []
      // `valid_until` es el último día sin el medio; vuelve al día siguiente.
      const until = constraint.valid_until ? localDate(constraint.valid_until) : null
      const update: ProfileUpdate = { kind: 'transporte', mode, available: false, note: 'no disponible' }
      if (until) update.until = startOfDay(addDays(until, 1)).toISOString()
      return [update]
    }
    case 'transporte_disponible': {
      const mode = modeOf(constraint.subject)
      return mode ? [{ kind: 'transporte', mode, available: true }] : []
    }
  }
}

/**
 * Lugar de una tarea de la IA: código, nombre guardado, apodo, el único lugar de ese tipo
 * ("Facultad de Ingeniería" con tu Escuela guardada: se relaciona y queda de apodo) o lugar nuevo.
 */
function resolvePlace(
  value: string | null,
  ctx: ConvertContext,
  created: Map<string, string>,
  updates: ProfileUpdate[],
  aliases: Map<string, string>,
): string | undefined {
  if (!value) return undefined
  const code = value.trim()
  if (ctx.codes.placeCodes[code]) return ctx.codes.placeCodes[code]
  const existing = ctx.places.find((place) => sameName(place.name, code) || (place.aliases ?? []).some((alias) => sameName(alias, code)))
  if (existing) return existing.id
  const kind = placeKindOf(code)
  const sameKind = ctx.places.filter((place) => place.kind === kind)
  if ((kind === 'escuela' || kind === 'trabajo' || kind === 'gimnasio') && sameKind.length === 1) {
    aliases.set(sameKind[0].id, code.charAt(0).toUpperCase() + code.slice(1))
    return sameKind[0].id
  }
  const key = normalizeText(code)
  if (created.has(key)) return created.get(key)
  const id = uid('place')
  created.set(key, id)
  const name = code.charAt(0).toUpperCase() + code.slice(1)
  updates.push({ kind: 'lugar', name, placeKind: placeKindOf(name), known: false, placeId: id })
  return id
}

function resolveResource(
  value: string | null,
  placeId: string | undefined,
  ctx: ConvertContext,
  created: Map<string, string>,
  updates: ProfileUpdate[],
): string | undefined {
  if (!value) return undefined
  const code = value.trim()
  if (ctx.codes.resourceCodes[code]) return ctx.codes.resourceCodes[code]
  const existing = ctx.resources.find((resource) => sameName(resource.name, code))
  if (existing) return existing.id
  const key = normalizeText(code)
  if (created.has(key)) return created.get(key)
  const id = uid('resource')
  created.set(key, id)
  const name = code.charAt(0).toUpperCase() + code.slice(1)
  updates.push({ kind: 'recurso', resourceId: id, name, ...(placeId ? { placeId } : {}) })
  return id
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(value)))

/** `InterpretResult` → tareas, cambios de perfil, secuencias y campos a revisar. */
export function interpretToCapture(result: InterpretResult, ctx: ConvertContext): ConvertedCapture {
  const profileUpdates: ProfileUpdate[] = []
  const createdPlaces = new Map<string, string>()
  const createdResources = new Map<string, string>()
  const afterIds: Record<string, string> = {}
  const review: Record<string, ReviewField[]> = {}
  /** Índice de la IA → id de la última tarea que lo representa (para after_index). */
  const indexToId: string[] = []
  const firstIdOfIndex: string[] = []
  const tasks: ParsedTask[] = []
  const pendingAfter: Array<{ taskId: string; index: number }> = []

  if (result.off_topic) {
    return { tasks: [], profileUpdates: [], afterIds, review, clarification: null, offTopic: true }
  }

  result.tasks.forEach((item, index) => {
    const category: Category = (CATEGORIES as string[]).includes(item.category) ? item.category : 'personal'
    const aliases = new Map<string, string>()
    const placeId = resolvePlace(item.place, ctx, createdPlaces, profileUpdates, aliases)
    const resourceId = resolveResource(item.resource, placeId, ctx, createdResources, profileUpdates)
    const unattended = item.attendance === 'desatendida'
    const fields: ReviewField[] = []
    let durationMin: number
    if (item.duration_min === null) {
      durationMin = unattended ? UNATTENDED_DEFAULT_MIN : PRESENT_DEFAULT_MIN
      fields.push('duration')
    } else {
      durationMin = clamp(item.duration_min, 5, 1440)
      if (item.duration_estimated) fields.push('duration')
    }

    const day = item.day ?? item.alt_days[0] ?? null
    const time = minutesOf(item.time)
    const dayDate = day ? localDate(day) : null
    let scheduledAt: string | null = null
    let preferredDay: string | null = null
    let deadline: string | null = null
    if (dayDate && time !== null) {
      scheduledAt = atMinutes(dayDate, time).toISOString()
    } else if (!dayDate && time !== null) {
      // "Todas las tardes de 6 a 9" sin día de inicio: la primera vez que toca, hoy si aún no
      // pasa la hora (antes se quedaba sin hora y la serie entera se iba a pendientes).
      const rule = recurrenceOf(item.recurrence)
      const today = startOfDay(ctx.now)
      for (let offset = 0; offset <= 14; offset += 1) {
        const candidate = addDays(today, offset)
        const at = atMinutes(candidate, time)
        if (at.getTime() <= ctx.now.getTime()) continue
        if (rule && !occursOn(rule, candidate, today)) continue
        scheduledAt = at.toISOString()
        break
      }
    } else if (dayDate) {
      preferredDay = dayDate.toISOString()
    } else if (item.recurrence) {
      // "Estudiar inglés diario": sin día ni hora, la serie empieza hoy (o el primer día que
      // toca) y se acomoda en un hueco; sin ancla se quedaba en pendientes sin repetirse.
      const rule = recurrenceOf(item.recurrence)
      const today = startOfDay(ctx.now)
      for (let offset = 0; offset <= 31 && rule; offset += 1) {
        const candidate = addDays(today, offset)
        if (!occursOn(rule, candidate, today)) continue
        preferredDay = candidate.toISOString()
        deadline = atMinutes(candidate, 23 * 60 + 59).toISOString()
        break
      }
    }
    if (item.deadline) {
      const [deadlineDay, rawTime = '23:59'] = item.deadline.split('T')
      // "Para el miércoles" a las 00:00 es el final de ese día, no su primer minuto.
      const deadlineTime = rawTime.slice(0, 5) === '00:00' ? '23:59' : rawTime.slice(0, 5)
      const parsed = localDate(deadlineDay, deadlineTime)
      if (parsed) deadline = parsed.toISOString()
    }
    // Una fecha límite antes del día en que va no deja acomodarla: llega hasta el final de ese día.
    if (deadline && dayDate && new Date(deadline).getTime() < atMinutes(dayDate, 23 * 60 + 59).getTime() && !scheduledAt) {
      deadline = atMinutes(dayDate, 23 * 60 + 59).toISOString()
    }
    if (!deadline && dayDate) deadline = atMinutes(dayDate, 23 * 60 + 59).toISOString()
    // Las fechas de la IA nunca van al pasado lejano (el servidor ya lo valida; doble red).
    if (deadline && new Date(deadline).getTime() < startOfDay(ctx.now).getTime()) deadline = null
    if (item.alt_days.length > 1) fields.push('when')

    const base: ParsedTask = {
      id: uid('parsed'),
      title: item.title.trim().slice(0, 120) || 'Tarea nueva',
      category,
      priority: item.priority,
      durationMin,
      scheduledAt,
      deadline,
      preferredDay,
      raw: ctx.raw ?? item.title,
    }
    if (placeId) base.placeId = placeId
    const alias = placeId ? aliases.get(placeId) : undefined
    if (alias) base.placeAlias = alias
    if (resourceId) base.resourceId = resourceId
    if (unattended) {
      base.attendance = 'desatendida'
      base.setupMin = clamp(item.setup_min ?? 15, 0, 120)
      base.teardownMin = clamp(item.teardown_min ?? 15, 0, 120)
    }
    const rule = recurrenceOf(item.recurrence)
    if (rule) base.recurrenceRule = rule
    // "Recuérdame…": es un recordatorio (te avisa), no solo una tarea en la agenda.
    if (typeof item.reminder_min === 'number' && item.reminder_min >= 0) base.reminderMin = clamp(item.reminder_min, 0, 24 * 60)

    // Tarea grande con pasos: un bloque por paso, encadenados.
    const steps = item.steps.filter((step) => step.title.trim() && step.duration_min > 0)
    if (steps.length >= 2 && !unattended && !scheduledAt) {
      let previous: string | null = null
      steps.slice(0, 8).forEach((step, stepIndex) => {
        const task: ParsedTask = {
          ...base,
          id: uid('parsed'),
          title: `${base.title}: ${step.title.trim().slice(0, 60)}`,
          durationMin: clamp(step.duration_min, 5, 600),
        }
        tasks.push(task)
        review[task.id] = fields
        if (previous) afterIds[task.id] = previous
        if (stepIndex === 0) firstIdOfIndex[index] = task.id
        previous = task.id
      })
      indexToId[index] = previous as unknown as string
    } else {
      tasks.push(base)
      review[base.id] = fields
      indexToId[index] = base.id
      firstIdOfIndex[index] = base.id
    }
    if (item.after_index !== null && item.after_index !== index) {
      pendingAfter.push({ taskId: firstIdOfIndex[index], index: item.after_index })
    }
  })

  for (const { taskId, index } of pendingAfter) {
    const before = indexToId[index]
    if (before && before !== taskId) afterIds[taskId] = before
  }

  for (const constraint of result.constraints) profileUpdates.push(...constraintToUpdates(constraint, ctx.now))

  const question = result.clarification?.trim()
  return {
    tasks,
    profileUpdates,
    afterIds,
    review,
    clarification: question
      ? { question: question.slice(0, 200), options: result.clarification_options.slice(0, 4).map((item) => item.slice(0, 40)) }
      : null,
    offTopic: false,
  }
}

/** `estimate` → la misma tarea con la duración (y si la hace una máquina sola). */
export function applyEstimate(task: ParsedTask, result: EstimateResult): ParsedTask {
  const next: ParsedTask = { ...task, durationMin: clamp(result.duration_min, 5, 1440) }
  if (result.attendance === 'desatendida') {
    next.attendance = 'desatendida'
    next.durationMin = clamp(result.machine_min ?? result.duration_min, 5, 1440)
    next.setupMin = task.setupMin ?? 15
    next.teardownMin = task.teardownMin ?? 15
  }
  return next
}

/** `profile_update` → cambios de perfil. Claves fuera de la lista se descartan. */
export function profileFactsToUpdates(result: ProfileUpdateResult, now: Date): ProfileUpdate[] {
  const updates: ProfileUpdate[] = []
  const range = (from: string | null, until: string | null, days: number[]) =>
    datesOf(
      { kind: 'bloqueo', subject: null, start: null, end: null, days, valid_from: from, valid_until: until },
      now,
    )
  for (const fact of result.facts) {
    const value = fact.value.trim()
    switch (fact.key) {
      case 'age': {
        const age = Number(value)
        if (age >= 13 && age <= 120) updates.push({ kind: 'edad', age })
        break
      }
      case 'display_name':
        if (value.length > 0 && value.length <= 60) updates.push({ kind: 'nombre', name: value })
        break
      case 'occupation':
        if (value.length > 0 && value.length <= 60) updates.push({ kind: 'ocupacion', occupation: value })
        break
      case 'sleep_target_min': {
        const minutes = Number(value)
        if (minutes >= 180 && minutes <= 840) updates.push({ kind: 'sueno', sleepTargetMin: minutes })
        break
      }
      case 'sleep_start': {
        const minutes = minutesOf(value)
        if (minutes !== null) updates.push({ kind: 'dormir', bedtimeMin: minutes })
        break
      }
      case 'wake': {
        const minutes = minutesOf(value)
        if (minutes !== null) updates.push({ kind: 'despertar', wakeMin: minutes })
        break
      }
      case 'shift':
      case 'fixed_block': {
        // "22:00-06:00" (cruza la medianoche: se parte en dos tramos).
        const match = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(value)
        if (!match) break
        const start = minutesOf(match[1])
        const end = minutesOf(match[2])
        if (start === null || end === null) break
        const label = fact.key === 'shift' ? 'Turno' : 'Bloque fijo'
        const days = fact.days.length > 0 ? fact.days : [1, 2, 3, 4, 5]
        if (fact.valid_until || fact.valid_from) {
          // Con vigencia: bloques ocupados por fecha (no se repiten para siempre).
          for (const date of range(fact.valid_from, fact.valid_until, days)) {
            if (end > start) updates.push({ kind: 'bloque-ocupado', date, startMin: start, endMin: end, label })
            else {
              updates.push({ kind: 'bloque-ocupado', date, startMin: start, endMin: 24 * 60 - 1, label })
              const next = dayKey(addDays(new Date(`${date}T12:00:00`), 1))
              if (end > 0) updates.push({ kind: 'bloque-ocupado', date: next, startMin: 0, endMin: end, label })
            }
          }
        } else if (end > start) {
          updates.push({ kind: 'bloque-fijo', label, days, startMin: start, endMin: end })
        }
        break
      }
      case 'preferred_window': {
        // "escuela 07:00-12:00"
        const match = /^(\w+)\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(normalizeText(value))
        if (!match) break
        const category = match[1] as Category
        const start = minutesOf(match[2])
        const end = minutesOf(match[3])
        if ((CATEGORIES as string[]).includes(category) && start !== null && end !== null && end > start) {
          updates.push({ kind: 'ventana-categoria', category, startMin: start, endMin: end })
        }
        break
      }
      case 'place':
        if (value.length > 1 && value.length <= 60) {
          updates.push({ kind: 'lugar', name: value, placeKind: placeKindOf(value), known: false })
        }
        break
      case 'transport': {
        // "coche:no" / "coche:si"
        const [subject, state] = value.split(':')
        const mode = modeOf(subject)
        if (mode) updates.push({ kind: 'transporte', mode, available: !/^no/i.test(state ?? '') })
        break
      }
    }
  }
  return updates
}
