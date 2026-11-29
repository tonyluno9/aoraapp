/**
 * Reglas puras de sincronización (docs/05 §1.1–§1.3): forma común de un elemento externo,
 * hash anti-eco, decisión de conflictos (gana el último cambio, con registro del conflicto),
 * detección de choques con el sueño o bloques fijos y deduplicación entre proveedores.
 */
import { sha256Hex } from './crypto.ts'
import { zonedTimeToUtc } from './quota.ts'
import { foldText } from './text.ts'

export type Category = 'escuela' | 'trabajo' | 'salud' | 'personal' | 'deporte'
export type Priority = 'alta' | 'media' | 'baja'

/** Campos de `tasks` que llegan de un proveedor. */
export interface TaskDraft {
  title: string
  notes?: string | null
  category?: Category
  priority?: Priority
  duration_min: number
  scheduled_at: string | null
  deadline: string | null
  preferred_day: string | null
  /** true = evento ajeno (no se mueve ni se edita desde AORAA). */
  locked: boolean
  source: 'calendario' | 'integracion'
  completed_at: string | null
}

export interface ExternalItem {
  external_id: string
  external_parent_id?: string | null
  etag?: string | null
  /** Última modificación en el proveedor (ISO). */
  updated_at?: string | null
  /** Borrado o cancelado en el proveedor. */
  deleted: boolean
  /** Si AORAA creó el elemento: id de la tarea (propiedad privada, campo oculto). */
  aoraa_task_id?: string | null
  /** Elemento que no se importa (libre, rechazado, todo el día). */
  skip?: boolean
  task?: TaskDraft
}

/** Fila de tasks que necesita el motor de sincronización. */
export interface LocalTask {
  id: string
  title: string
  duration_min: number
  scheduled_at: string | null
  deadline: string | null
  completed_at: string | null
  deleted_at: string | null
  locked: boolean
  category: Category
  updated_at: string
  version: number
}

/** Fila de external_links. */
export interface LinkRow {
  id: string
  task_id: string | null
  external_id: string
  etag: string | null
  external_updated_at: string | null
  last_synced_hash: string | null
  direction: 'entrada' | 'salida' | 'ambos'
  updated_at: string
  conflict: unknown
}

/** Hash anti-eco: título, inicio, fin y completado (docs/05 §1.1). */
export function syncHash(input: {
  title: string
  scheduled_at: string | null
  duration_min: number
  completed: boolean
  deadline?: string | null
}): Promise<string> {
  const start = input.scheduled_at ? new Date(input.scheduled_at).toISOString() : ''
  const end = input.scheduled_at
    ? new Date(new Date(input.scheduled_at).getTime() + input.duration_min * 60_000).toISOString()
    : ''
  const deadline = input.deadline ? new Date(input.deadline).toISOString() : ''
  return sha256Hex(JSON.stringify([input.title.trim(), start, end, input.completed, deadline]))
}

export function draftHash(draft: TaskDraft): Promise<string> {
  return syncHash({
    title: draft.title,
    scheduled_at: draft.scheduled_at,
    duration_min: draft.duration_min,
    completed: draft.completed_at !== null,
    deadline: draft.deadline,
  })
}

export function taskHash(task: LocalTask): Promise<string> {
  return syncHash({
    title: task.title,
    scheduled_at: task.scheduled_at,
    duration_min: task.duration_min,
    completed: task.completed_at !== null,
    deadline: task.deadline,
  })
}

export type IncomingDecision =
  | { kind: 'noop' }
  | { kind: 'create' }
  | { kind: 'ignore_echo' }
  | { kind: 'update_local'; conflict?: ConflictRecord }
  | { kind: 'keep_local'; conflict: ConflictRecord }
  | { kind: 'delete_local' }
  | { kind: 'unlink' }
  | { kind: 'ask'; conflict: ConflictRecord }

export interface ConflictRecord {
  reason: 'ambos_lados' | 'sueno_o_fijo'
  winner: 'local' | 'remote' | null
  remote: TaskDraft | null
  detected_at: string
}

/**
 * Qué hacer con un elemento entrante.
 * - Evento ajeno (tarea bloqueada): siempre gana el proveedor.
 * - Tarea AORAA cambiada en un solo lado: gana ese lado.
 * - Cambiada en ambos: gana el último cambio y se registra el conflicto.
 * - Completado en cualquier lado: completado (se resuelve al combinar, ver mergeIncoming).
 * - Borrada en el proveedor: la importada se borra; la de AORAA se desvincula y se queda.
 * - Si el cambio externo cae en el sueño o encima de un bloque fijo: se pregunta.
 */
export function decideIncoming(params: {
  item: ExternalItem
  itemHash: string | null
  link: LinkRow | null
  local: LocalTask | null
  now: Date
  /** ¿El horario entrante choca con el sueño o un bloque fijo? (solo tareas AORAA). */
  clashesWithProtectedTime?: boolean
}): IncomingDecision {
  const { item, itemHash, link, local, now } = params
  if (!link || !local) {
    if (item.deleted || item.skip || !item.task) return { kind: 'noop' }
    return { kind: 'create' }
  }
  if (item.deleted || item.skip) {
    return local.locked ? { kind: 'delete_local' } : { kind: 'unlink' }
  }
  if (!item.task) return { kind: 'noop' }
  if (itemHash !== null && itemHash === link.last_synced_hash) return { kind: 'ignore_echo' }
  if (local.locked) return { kind: 'update_local' }

  const lastSync = new Date(link.updated_at).getTime()
  const localChanged = new Date(local.updated_at).getTime() > lastSync + 1000
  const remoteAt = item.updated_at ? new Date(item.updated_at).getTime() : now.getTime()

  if (params.clashesWithProtectedTime) {
    return {
      kind: 'ask',
      conflict: { reason: 'sueno_o_fijo', winner: null, remote: item.task, detected_at: now.toISOString() },
    }
  }
  if (!localChanged) return { kind: 'update_local' }
  const remoteWins = remoteAt >= new Date(local.updated_at).getTime()
  const conflict: ConflictRecord = {
    reason: 'ambos_lados',
    winner: remoteWins ? 'remote' : 'local',
    remote: item.task,
    detected_at: now.toISOString(),
  }
  return remoteWins ? { kind: 'update_local', conflict } : { kind: 'keep_local', conflict }
}

/** Campos a escribir en tasks al aplicar un cambio entrante (completado gana). */
export function mergeIncoming(local: LocalTask | null, draft: TaskDraft): TaskDraft {
  if (!local) return draft
  return {
    ...draft,
    completed_at: local.completed_at ?? draft.completed_at,
    category: local.locked ? draft.category : local.category,
  }
}

// ── Tiempo protegido (sueño y bloques fijos) ────────────────────────────────

export interface ProtectedTime {
  timeZone: string
  sleepStartMin: number
  wakeMin: number
  fixedBlocks: Array<{ days: number[]; start_min: number; end_min: number }>
}

function minutesOfDay(date: Date, timeZone: string): { minute: number; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  }).formatToParts(date)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '0'
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  return { minute: Number(get('hour')) * 60 + Number(get('minute')), weekday: weekdays[get('weekday')] ?? 0 }
}

function inWindow(minute: number, start: number, end: number): boolean {
  return start <= end ? minute >= start && minute < end : minute >= start || minute < end
}

/** ¿Una tarea a esa hora pisa el sueño o un bloque fijo? (se revisan inicio, mitad y fin). */
export function clashesWithProtectedTime(scheduledAt: string, durationMin: number, time: ProtectedTime): boolean {
  const start = new Date(scheduledAt)
  const samples = [0, durationMin / 2, Math.max(0, durationMin - 1)].map((m) => new Date(start.getTime() + m * 60_000))
  return samples.some((sample) => {
    const { minute, weekday } = minutesOfDay(sample, time.timeZone)
    if (time.sleepStartMin !== time.wakeMin && inWindow(minute, time.sleepStartMin, time.wakeMin)) return true
    return time.fixedBlocks.some(
      (block) => (block.days.length === 0 || block.days.includes(weekday)) && inWindow(minute, block.start_min, block.end_min),
    )
  })
}

// ── Deduplicación (Classroom + Google Calendar, etc.) ───────────────────────

/** Busca una tarea existente con el mismo título normalizado y hora ±15 min. */
export function findDuplicate<T extends { id: string; title: string; scheduled_at: string | null; deadline: string | null }>(
  draft: TaskDraft,
  candidates: T[],
): T | null {
  const title = foldText(draft.title).replace(/[^\p{L}\d ]/gu, '')
  const when = draft.scheduled_at ?? draft.deadline
  if (!when) return null
  const at = new Date(when).getTime()
  return (
    candidates.find((candidate) => {
      const other = candidate.scheduled_at ?? candidate.deadline
      if (!other) return false
      return (
        foldText(candidate.title).replace(/[^\p{L}\d ]/gu, '') === title &&
        Math.abs(new Date(other).getTime() - at) <= 15 * 60_000
      )
    }) ?? null
  )
}

// ── Ventana y fechas ────────────────────────────────────────────────────────

/** Ventana de sincronización de calendarios: 14 días atrás a 60 adelante (docs/05 §1.1). */
export function syncWindow(now: Date): { timeMin: string; timeMax: string } {
  return {
    timeMin: new Date(now.getTime() - 14 * 86_400_000).toISOString(),
    timeMax: new Date(now.getTime() + 60 * 86_400_000).toISOString(),
  }
}

/** Duración en minutos acotada al rango de tasks (5–1440). */
export function clampDuration(minutes: number | null | undefined, fallback = 30): number {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return fallback
  return Math.min(1440, Math.max(5, Math.round(minutes)))
}

/** Minutos entre dos instantes ISO. */
export function minutesBetween(start: string, end: string): number {
  return Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60_000)
}

/** "YYYY-MM-DD" a las 23:59 locales de la zona, en ISO UTC (fecha límite de un día). */
export function endOfLocalDay(isoDate: string, timeZone: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return zonedTimeToUtc(y, m, d, 23, 59, timeZone).toISOString()
}

/** Recorta un título a 200 caracteres (límite de tasks.title). */
export function safeTitle(title: string | null | undefined, fallback = 'Sin título'): string {
  const clean = (title ?? '').replace(/\s+/g, ' ').trim()
  return (clean.length > 0 ? clean : fallback).slice(0, 200)
}
