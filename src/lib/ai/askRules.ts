import type { Task } from '../types'
import { DAY_NAME, addDays, atMinutes, dayKey, differenceInCalendarDays, formatDuration, formatTime, minutesToClock, startOfDay, toDate } from '../dates'
import { dayFromText, durationForActivity, normalizeText } from '../parser'
import { freeSlotsForDay, findTimeClash, planTasks, type PlanContext } from '../scheduler'
import { DAYPART } from './replanRules'

/**
 * Preguntas sin IA (docs/04-ia.md §2.4): "¿me cabe el cine el jueves?". La respuesta sale
 * del motor (una simulación de `planTasks` que no guarda nada), nunca de una adivinanza.
 */

/** Duraciones de actividades comunes que no están en la tabla del intérprete. */
export const ACTIVITY_DURATIONS: Array<[string, number]> = [
  ['cine', 150],
  ['comer', 60],
  ['comida', 60],
  ['cena', 90],
  ['cenar', 90],
  ['fiesta', 180],
  ['super', 60],
  ['supermercado', 60],
  ['cafe', 60],
  ['partido', 120],
  ['concierto', 180],
  ['desayunar', 45],
  ['desayuno', 45],
  ['peli', 120],
  ['pelicula', 120],
  ['museo', 120],
]

export function isQuestion(text: string): boolean {
  const norm = normalizeText(text).trim()
  if (/^¿|\?$/.test(text.trim())) return true
  return /^(me cabe|cabe|me da tiempo|alcanzo|puedo|tengo tiempo|hay hueco|tengo hueco)\b/.test(norm)
}

export interface AskQuery {
  activity: string
  durationMin: number
  date: Date
  window: { start: number; end: number } | null
  daypart: keyof typeof DAYPART | null
}

const ASK_RE =
  /^(?:¿\s*)?(?:y\s+)?(?:me\s+)?(?:cabe|da\s+tiempo\s+de|alcanzo\s+a|puedo|tengo\s+tiempo\s+(?:de|para)|hay\s+hueco\s+para|tengo\s+hueco\s+para)\s+(.+?)\s*\??$/

function activityDuration(activity: string): number | null {
  const norm = normalizeText(activity)
  for (const [word, minutes] of ACTIVITY_DURATIONS) if (new RegExp(`\\b${word}\\b`).test(norm)) return minutes
  const explicit = norm.match(/\b(\d+(?:[.,]\d)?)\s*(?:h|horas?)\b/)
  if (explicit) return Math.round(Number(explicit[1].replace(',', '.')) * 60)
  const minutes = norm.match(/\b(\d+)\s*(?:min|minutos?)\b/)
  if (minutes) return Number(minutes[1])
  return durationForActivity(activity)
}

/** Lee la pregunta. `null` si no tiene la forma "¿me cabe <actividad> <día>?". */
export function parseAsk(text: string, now: Date = new Date()): AskQuery | null {
  const norm = normalizeText(text).replace(/\s+/g, ' ').trim()
  const match = norm.match(ASK_RE)
  if (!match) return null
  const body = match[1]
  // Varias cosas ("ir al súper y a casa de mi abuela antes de la cena") → mejor la IA.
  if (/\b(antes de|despues de|y luego|y a casa|mientras)\b/.test(body)) return null
  const day = dayFromText(body, now)
  if (!day) return null
  const daypartMatch = body.match(/\b(?:en|por) la (manana|tarde|noche)\b/)
  const daypart = (daypartMatch?.[1] as AskQuery['daypart']) ?? null
  const activity = body
    .replace(/\b(?:el|este|proximo|la proxima)?\s*(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/, ' ')
    .replace(/\b(pasado manana|manana|hoy)\b/, ' ')
    .replace(/\b(?:en|por) la (manana|tarde|noche)\b/, ' ')
    .replace(/^(?:ir\s+(?:al|a la|a)\s+|el\s+|la\s+|un\s+|una\s+)/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (activity.length < 2) return null
  const durationMin = activityDuration(activity)
  if (!durationMin) return null
  return {
    activity,
    durationMin,
    date: startOfDay(day.date),
    window: daypart ? DAYPART[daypart] : null,
    daypart,
  }
}

export interface AskProposal {
  title: string
  scheduledAt: string
  durationMin: number
  placeId?: string
}

export interface AskOutcome {
  answer: string
  fits: boolean | null
  proposal: AskProposal | null
  source: 'reglas' | 'ia'
}

function titleOf(activity: string): string {
  const clean = activity.replace(/^(ir\s+(?:al|a la|a)\s+)/, '')
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

function dayLabel(date: Date, now: Date): string {
  const diff = differenceInCalendarDays(date, now)
  if (diff === 0) return 'hoy'
  if (diff === 1) return 'mañana'
  return `el ${DAY_NAME[date.getDay()]}`
}

function simulationTask(query: AskQuery, deadline: Date): Task {
  return {
    id: 'simulacion-ask',
    title: titleOf(query.activity),
    category: 'personal',
    priority: 'media',
    status: 'pendiente',
    durationMin: query.durationMin,
    scheduledAt: null,
    deadline: deadline.toISOString(),
    locked: false,
    source: 'texto',
  }
}

/** Responde con el motor. `ctx` es el de siempre (`planContextFrom`). */
export function answerAsk(query: AskQuery, tasks: Task[], ctx: PlanContext): AskOutcome {
  const now = ctx.now ?? ctx.from
  const day = query.date
  const label = dayLabel(day, now)
  const duration = formatDuration(query.durationMin)
  const title = titleOf(query.activity)
  if (day.getTime() < startOfDay(now).getTime()) {
    return { answer: `Ese día ya pasó.`, fits: null, proposal: null, source: 'reglas' }
  }

  const key = dayKey(day)
  const window = query.window
  // La franja ("en la noche") se simula como restricción del día.
  const constraints = (ctx.dayConstraints ?? []).filter((item) => item.date !== key)
  const current = (ctx.dayConstraints ?? []).find((item) => item.date === key)
  if (window) {
    constraints.push({
      date: key,
      startMin: Math.max(window.start, current?.startMin ?? 0),
      endMin: Math.min(window.end, current?.endMin ?? 24 * 60),
      blocked: current?.blocked,
    })
  } else if (current) {
    constraints.push(current)
  }
  const from = day.getTime() > now.getTime() ? day : now
  const result = planTasks([simulationTask(query, atMinutes(day, 23 * 60 + 59))], tasks, {
    ...ctx,
    dayConstraints: constraints,
    from,
    now,
    horizonDays: 0,
  })
  const placement = result.placements[0]
  const part = query.daypart ? ` en la ${query.daypart === 'manana' ? 'mañana' : query.daypart}` : ''

  if (placement) {
    const start = toDate(placement.scheduledAt)
    const end = new Date(start.getTime() + query.durationMin * 60000)
    return {
      answer: `Sí te cabe: ${label} de ${formatTime(start)} a ${formatTime(end)} tienes libre para ${query.activity} (${duration}).`,
      fits: true,
      proposal: { title, scheduledAt: placement.scheduledAt, durationMin: query.durationMin },
      source: 'reglas',
    }
  }

  // No cabe: el primer hueco de los siguientes 7 días.
  const next = planTasks([simulationTask(query, atMinutes(addDays(day, 7), 23 * 60 + 59))], tasks, {
    ...ctx,
    from: addDays(day, 1),
    now,
    horizonDays: 7,
  }).placements[0]
  const suggestion = next
    ? ` El primer hueco es ${dayLabel(toDate(next.scheduledAt), now)} a las ${formatTime(next.scheduledAt)}.`
    : ''
  return {
    answer: `No te cabe ${label}${part}: no hay un hueco libre de ${duration}.${suggestion}`,
    fits: false,
    proposal: next ? { title, scheduledAt: next.scheduledAt, durationMin: query.durationMin } : null,
    source: 'reglas',
  }
}

/**
 * Huecos libres para la IA (`payload.free_slots` de `ask`): "jue 13:15-15:45 · jue 19:00-22:00".
 * Toma los días que menciona la pregunta o los próximos 7.
 */
export function freeSlotsText(text: string, tasks: Task[], ctx: PlanContext, maxDays = 7): string {
  const now = ctx.now ?? ctx.from
  const mentioned = dayFromText(text, now)
  const days = mentioned
    ? [startOfDay(mentioned.date)]
    : Array.from({ length: maxDays }, (_, index) => addDays(startOfDay(now), index))
  const short = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab']
  const parts: string[] = []
  for (const day of days) {
    for (const slot of freeSlotsForDay(day, tasks, ctx.availability)) {
      if (slot.endMin - slot.startMin < 30) continue
      parts.push(`${short[day.getDay()]} ${minutesToClock(slot.startMin)}-${minutesToClock(slot.endMin)}`)
    }
  }
  return parts.slice(0, 30).join(' · ')
}

/** Antes de ofrecer "Agregar" con una propuesta de la IA, se revisa con el motor. */
export function verifyProposal(
  proposal: AskProposal,
  tasks: Task[],
  ctx: PlanContext,
): { ok: true } | { ok: false; reason: string } {
  const clash = findTimeClash(proposal.scheduledAt, proposal.durationMin, tasks, ctx.availability)
  return clash ? { ok: false, reason: clash } : { ok: true }
}
