/**
 * Todoist (docs/05 §5) con la API unificada v1: sincronización incremental con sync_token y
 * comandos para crear/editar/cerrar. Mapeadores puros + cliente.
 */
import { type FetchLike, type OAuthTokens, formBody, requestJson } from '../logic/http.ts'
import { zonedTimeToUtc } from '../logic/quota.ts'
import { type ExternalItem, type Priority, clampDuration, endOfLocalDay, safeTitle } from '../logic/sync.ts'

export const TODOIST_AUTH_URL = 'https://todoist.com/oauth/authorize'
export const TODOIST_TOKEN_URL = 'https://todoist.com/oauth/access_token'
export const TODOIST_API = 'https://api.todoist.com/api/v1'
export const TODOIST_SCOPE = 'data:read_write'

export interface TodoistDue {
  date?: string
  datetime?: string | null
  timezone?: string | null
  is_recurring?: boolean
  string?: string
}

export interface TodoistItem {
  id: string
  content?: string
  description?: string
  project_id?: string
  priority?: number
  due?: TodoistDue | null
  duration?: { amount: number; unit: 'minute' | 'day' } | null
  checked?: boolean
  is_deleted?: boolean
  updated_at?: string
  completed_at?: string | null
}

/** Prioridad de Todoist (4 = urgente) → AORAA. */
export function todoistPriority(priority: number | undefined): Priority {
  if (priority === 4) return 'alta'
  if (priority === 3 || priority === 2) return 'media'
  return 'baja'
}

export function priorityToTodoist(priority: Priority): number {
  return priority === 'alta' ? 4 : priority === 'media' ? 3 : 1
}

/** Fecha de Todoist en UTC: datetime con Z, o flotante en la zona de la persona. */
function dueInstant(due: TodoistDue, timeZone: string): string | null {
  const value = due.datetime ?? null
  if (!value) return null
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(value)) return new Date(value).toISOString()
  // Hora flotante: se interpreta en la zona del vencimiento o en la de la persona.
  const zone = due.timezone ?? timeZone
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value)
  if (!match) return null
  const [, y, m, d, h, mi] = match
  return zonedTimeToUtc(+y, +m, +d, +h, +mi, zone).toISOString()
}

/** Tarea de Todoist → elemento externo (tareas de la persona: se pueden mover). */
export function todoistItemToItem(item: TodoistItem, timeZone: string): ExternalItem {
  const base = { external_id: item.id, external_parent_id: item.project_id ?? null, etag: null, updated_at: item.updated_at ?? null }
  if (item.is_deleted) return { ...base, deleted: true }
  const due = item.due ?? null
  const scheduledAt = due ? dueInstant(due, timeZone) : null
  const dayOnly = due && !scheduledAt && due.date ? due.date.slice(0, 10) : null
  let duration = 30
  if (item.duration) duration = item.duration.unit === 'day' ? item.duration.amount * 1440 : item.duration.amount
  return {
    ...base,
    deleted: false,
    task: {
      title: safeTitle(item.content),
      notes: item.description ? item.description.slice(0, 4000) : null,
      priority: todoistPriority(item.priority),
      duration_min: clampDuration(duration),
      scheduled_at: scheduledAt,
      deadline: dayOnly ? endOfLocalDay(dayOnly, timeZone) : null,
      preferred_day: dayOnly,
      locked: false,
      source: 'integracion',
      completed_at: item.checked ? item.completed_at ?? item.updated_at ?? new Date().toISOString() : null,
    },
  }
}

export interface OutgoingTask {
  id: string
  title: string
  priority: Priority
  duration_min: number
  scheduled_at: string | null
  deadline: string | null
}

/** Argumentos de item_add / item_update. */
export function taskToTodoistArgs(task: OutgoingTask, timeZone: string) {
  const args: Record<string, unknown> = {
    content: task.title.slice(0, 500),
    priority: priorityToTodoist(task.priority),
    duration: { amount: Math.min(1440, task.duration_min), unit: 'minute' },
  }
  if (task.scheduled_at) args.due = { datetime: new Date(task.scheduled_at).toISOString().replace(/\.\d{3}Z$/, 'Z') }
  else if (task.deadline) {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(task.deadline))
    args.due = { date: day }
  } else args.due = null
  return args
}

// ── Cliente ─────────────────────────────────────────────────────────────────

export interface TodoistClientConfig {
  clientId: string
  clientSecret: string
}

export function todoistAuthUrl(config: TodoistClientConfig, state: string): string {
  const params = new URLSearchParams({ client_id: config.clientId, scope: TODOIST_SCOPE, state })
  return `${TODOIST_AUTH_URL}?${params.toString()}`
}

export function todoistExchangeCode(fetchImpl: FetchLike, config: TodoistClientConfig, code: string) {
  return requestJson<OAuthTokens>(fetchImpl, TODOIST_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody({ client_id: config.clientId, client_secret: config.clientSecret, code }),
  })
}

export interface TodoistSyncResponse {
  sync_token: string
  full_sync?: boolean
  items?: TodoistItem[]
  projects?: Array<{ id: string; name: string; is_deleted?: boolean; is_archived?: boolean }>
  user?: { id?: string | number }
  sync_status?: Record<string, unknown>
  temp_id_mapping?: Record<string, string>
}

/** Sincronización incremental ('*' = completa). */
export function todoistSync(fetchImpl: FetchLike, token: string, syncToken: string | null, commands?: unknown[]) {
  const body = formBody({
    sync_token: syncToken ?? '*',
    resource_types: JSON.stringify(['items', 'projects', 'user']),
    commands: commands && commands.length > 0 ? JSON.stringify(commands) : undefined,
  })
  return requestJson<TodoistSyncResponse>(fetchImpl, `${TODOIST_API}/sync`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
}

/** Solo comandos (sin pedir recursos). */
export function todoistCommands(fetchImpl: FetchLike, token: string, commands: unknown[]) {
  return requestJson<TodoistSyncResponse>(fetchImpl, `${TODOIST_API}/sync`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody({ commands: JSON.stringify(commands) }),
  })
}

/** Revoca el token de la app (confirmar el endpoint vigente en la documentación de Todoist). */
export async function todoistRevoke(fetchImpl: FetchLike, config: TodoistClientConfig, token: string): Promise<void> {
  const params = new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, access_token: token })
  await requestJson(fetchImpl, `${TODOIST_API}/access_tokens?${params.toString()}`, { method: 'DELETE' }).catch(() => undefined)
}
