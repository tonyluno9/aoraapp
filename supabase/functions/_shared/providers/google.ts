/**
 * Google Calendar, Classroom y Tasks (docs/05 §2). Mapeadores puros + cliente REST con fetch
 * inyectado. Sin Deno: se prueba con Vitest.
 */
import { type FetchLike, type OAuthTokens, ProviderError, formBody, requestJson } from '../logic/http.ts'
import {
  type Category,
  type ExternalItem,
  clampDuration,
  endOfLocalDay,
  minutesBetween,
  safeTitle,
} from '../logic/sync.ts'

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
export const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3'
const CLASSROOM_API = 'https://classroom.googleapis.com/v1'

export const GOOGLE_SCOPES = {
  google_calendar: [
    'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    'https://www.googleapis.com/auth/calendar.events.readonly',
    'https://www.googleapis.com/auth/calendar.app.created',
  ],
  google_classroom: [
    'https://www.googleapis.com/auth/classroom.courses.readonly',
    'https://www.googleapis.com/auth/classroom.coursework.me.readonly',
  ],
  google_tasks: ['https://www.googleapis.com/auth/tasks'],
} as const

/** Color de evento por categoría (ids de la paleta de eventos de Google Calendar). */
export const CATEGORY_COLOR: Record<Category, string> = {
  escuela: '9',
  trabajo: '7',
  salud: '11',
  personal: '5',
  deporte: '10',
}

// ── Tipos de la API (solo lo que se usa) ────────────────────────────────────

export interface GoogleEventTime {
  date?: string
  dateTime?: string
  timeZone?: string
}

export interface GoogleEvent {
  id: string
  status?: 'confirmed' | 'tentative' | 'cancelled'
  summary?: string
  start?: GoogleEventTime
  end?: GoogleEventTime
  transparency?: 'opaque' | 'transparent'
  updated?: string
  etag?: string
  attendees?: Array<{ self?: boolean; responseStatus?: string }>
  extendedProperties?: { private?: Record<string, string> }
  recurringEventId?: string
}

export interface GoogleEventsPage {
  items?: GoogleEvent[]
  nextPageToken?: string
  nextSyncToken?: string
}

export interface MapOptions {
  timeZone: string
  /** "Bloquear eventos de todo el día" (ajuste de la integración). */
  blockAllDay?: boolean
}

// ── Mapeo Google → AORA ────────────────────────────────────────────────────

/** Evento de Google → elemento externo. Eventos ajenos llegan bloqueados (locked). */
export function googleEventToItem(event: GoogleEvent, options: MapOptions): ExternalItem {
  const aoraaId = event.extendedProperties?.private?.aoraaTaskId ?? null
  const base = {
    external_id: event.id,
    external_parent_id: event.recurringEventId ?? null,
    etag: event.etag ?? null,
    updated_at: event.updated ?? null,
    aoraa_task_id: aoraaId,
  }
  if (event.status === 'cancelled') return { ...base, deleted: true }
  if (event.transparency === 'transparent') return { ...base, deleted: false, skip: true }
  if (event.attendees?.some((attendee) => attendee.self && attendee.responseStatus === 'declined')) {
    return { ...base, deleted: false, skip: true }
  }

  const allDay = Boolean(event.start?.date && !event.start?.dateTime)
  if (allDay && !options.blockAllDay) return { ...base, deleted: false, skip: true }

  let scheduledAt: string | null = null
  let duration = 30
  if (event.start?.dateTime) {
    scheduledAt = new Date(event.start.dateTime).toISOString()
    if (event.end?.dateTime) duration = minutesBetween(event.start.dateTime, event.end.dateTime)
  } else if (allDay && event.start?.date) {
    // Todo el día bloqueado: de 00:00 a 23:59 locales.
    scheduledAt = new Date(new Date(endOfLocalDay(event.start.date, options.timeZone)).getTime() - 1439 * 60_000).toISOString()
    duration = 1440
  }

  return {
    ...base,
    deleted: false,
    task: {
      title: safeTitle(event.summary, 'Ocupado'),
      duration_min: clampDuration(duration),
      scheduled_at: scheduledAt,
      deadline: null,
      preferred_day: null,
      // Lo que creó AORA se puede mover desde AORA; lo ajeno, no.
      locked: aoraaId === null,
      source: 'calendario',
      completed_at: null,
    },
  }
}

// ── Mapeo AORA → Google ────────────────────────────────────────────────────

export interface OutgoingTask {
  id: string
  title: string
  category: Category
  duration_min: number
  scheduled_at: string
  deadline: string | null
  completed_at: string | null
}

function localLabel(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('es-MX', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso))
}

/** Tarea agendada → cuerpo de events.insert/patch en el calendario AORA. */
export function taskToGoogleEvent(task: OutgoingTask, timeZone: string, options: { checkWhenDone?: boolean } = {}) {
  const start = new Date(task.scheduled_at)
  const end = new Date(start.getTime() + task.duration_min * 60_000)
  const done = task.completed_at !== null && options.checkWhenDone
  return {
    summary: `${done ? '✓ ' : ''}${task.title}`.slice(0, 250),
    description: task.deadline ? `Vence: ${localLabel(task.deadline, timeZone)}` : undefined,
    start: { dateTime: start.toISOString(), timeZone },
    end: { dateTime: end.toISOString(), timeZone },
    colorId: CATEGORY_COLOR[task.category] ?? CATEGORY_COLOR.personal,
    transparency: 'opaque',
    // Sin recordatorios propios: avisa AORA.
    reminders: { useDefault: false, overrides: [] as unknown[] },
    extendedProperties: { private: { aoraaTaskId: task.id } },
  }
}

// ── Classroom ───────────────────────────────────────────────────────────────

export interface ClassroomCourse {
  id: string
  name?: string
  courseState?: string
}

export interface ClassroomCourseWork {
  id: string
  courseId: string
  title?: string
  state?: string
  dueDate?: { year: number; month: number; day: number }
  dueTime?: { hours?: number; minutes?: number }
  updateTime?: string
  alternateLink?: string
}

export interface ClassroomSubmission {
  courseWorkId: string
  state?: 'NEW' | 'CREATED' | 'TURNED_IN' | 'RETURNED' | 'RECLAIMED_BY_STUDENT'
  updateTime?: string
}

/** Trabajo de Classroom → tarea de escuela con fecha límite (dueDate y dueTime vienen en UTC). */
export function courseWorkToItem(
  work: ClassroomCourseWork,
  course: ClassroomCourse,
  submission: ClassroomSubmission | undefined,
  options: { timeZone: string; durationMin?: number },
): ExternalItem {
  const base = {
    external_id: `${work.courseId}:${work.id}`,
    external_parent_id: work.courseId,
    etag: null,
    updated_at: submission?.updateTime && (!work.updateTime || submission.updateTime > work.updateTime)
      ? submission.updateTime
      : work.updateTime ?? null,
  }
  if (work.state && work.state !== 'PUBLISHED') return { ...base, deleted: true }

  let deadline: string | null = null
  if (work.dueDate) {
    const { year, month, day } = work.dueDate
    if (work.dueTime && (work.dueTime.hours !== undefined || work.dueTime.minutes !== undefined)) {
      deadline = new Date(Date.UTC(year, month - 1, day, work.dueTime.hours ?? 0, work.dueTime.minutes ?? 0)).toISOString()
    } else {
      deadline = endOfLocalDay(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, options.timeZone)
    }
  }
  const done = submission?.state === 'TURNED_IN' || submission?.state === 'RETURNED'
  return {
    ...base,
    deleted: false,
    task: {
      title: safeTitle(`${course.name ?? 'Clase'}: ${work.title ?? 'Trabajo'}`),
      notes: work.alternateLink ?? null,
      category: 'escuela',
      duration_min: clampDuration(options.durationMin ?? 60),
      scheduled_at: null,
      deadline,
      preferred_day: null,
      locked: false,
      source: 'integracion',
      completed_at: done ? submission?.updateTime ?? new Date().toISOString() : null,
    },
  }
}

// ── Cliente REST ────────────────────────────────────────────────────────────

export interface GoogleClientConfig {
  clientId: string
  clientSecret: string
  redirectUri: string
}

export function googleAuthUrl(config: GoogleClientConfig, scopes: readonly string[], state: string, codeChallenge: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: scopes.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  })
  return `${GOOGLE_AUTH_URL}?${params.toString()}`
}

export function googleExchangeCode(fetchImpl: FetchLike, config: GoogleClientConfig, code: string, verifier: string) {
  return requestJson<OAuthTokens>(fetchImpl, GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
  })
}

export function googleRefresh(fetchImpl: FetchLike, config: GoogleClientConfig, refreshToken: string) {
  return requestJson<OAuthTokens>(fetchImpl, GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  })
}

export async function googleRevoke(fetchImpl: FetchLike, token: string): Promise<void> {
  await requestJson(fetchImpl, `${GOOGLE_REVOKE_URL}?token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  }).catch(() => undefined)
}

function auth(token: string, extra: Record<string, string> = {}): HeadersInit {
  return { Authorization: `Bearer ${token}`, Accept: 'application/json', ...extra }
}

export function googleUserEmail(fetchImpl: FetchLike, token: string) {
  return requestJson<{ email?: string }>(fetchImpl, 'https://openidconnect.googleapis.com/v1/userinfo', { headers: auth(token) })
    .then((info) => info.email ?? null)
    .catch(() => null)
}

/**
 * Lista eventos (todas las páginas). Con syncToken es incremental; sin él, lectura completa de la
 * ventana. Un 410 se propaga como ProviderError con syncTokenExpired = true.
 */
export async function listEvents(
  fetchImpl: FetchLike,
  token: string,
  calendarId: string,
  options: { syncToken?: string | null; timeMin?: string; timeMax?: string },
): Promise<{ items: GoogleEvent[]; nextSyncToken: string | null }> {
  const items: GoogleEvent[] = []
  let pageToken: string | undefined
  let nextSyncToken: string | null = null
  for (let page = 0; page < 50; page++) {
    const params = new URLSearchParams({ maxResults: '250', singleEvents: 'true', showDeleted: 'true' })
    if (options.syncToken) params.set('syncToken', options.syncToken)
    else {
      if (options.timeMin) params.set('timeMin', options.timeMin)
      if (options.timeMax) params.set('timeMax', options.timeMax)
    }
    if (pageToken) params.set('pageToken', pageToken)
    const body = await requestJson<GoogleEventsPage>(
      fetchImpl,
      `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
      { headers: auth(token) },
    )
    items.push(...(body.items ?? []))
    if (body.nextPageToken) pageToken = body.nextPageToken
    else {
      nextSyncToken = body.nextSyncToken ?? null
      break
    }
  }
  return { items, nextSyncToken }
}

export function createCalendar(fetchImpl: FetchLike, token: string, summary: string, timeZone: string) {
  return requestJson<{ id: string }>(fetchImpl, `${CALENDAR_API}/calendars`, {
    method: 'POST',
    headers: auth(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ summary, timeZone }),
  })
}

/** Cambia el nombre de un calendario que creó la app (permiso calendar.app.created). */
export function renameCalendar(fetchImpl: FetchLike, token: string, calendarId: string, summary: string) {
  return requestJson<{ id: string }>(fetchImpl, `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}`, {
    method: 'PATCH',
    headers: auth(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ summary }),
  })
}

export function insertEvent(fetchImpl: FetchLike, token: string, calendarId: string, event: unknown) {
  return requestJson<GoogleEvent>(fetchImpl, `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`, {
    method: 'POST',
    headers: auth(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(event),
  })
}

export function patchEvent(fetchImpl: FetchLike, token: string, calendarId: string, eventId: string, event: unknown) {
  return requestJson<GoogleEvent>(
    fetchImpl,
    `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    { method: 'PATCH', headers: auth(token, { 'Content-Type': 'application/json' }), body: JSON.stringify(event) },
  )
}

export async function deleteEvent(fetchImpl: FetchLike, token: string, calendarId: string, eventId: string): Promise<void> {
  try {
    await requestJson(fetchImpl, `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, {
      method: 'DELETE',
      headers: auth(token),
    })
  } catch (error) {
    // Ya no existe: lo que queríamos.
    if (error instanceof ProviderError && (error.status === 404 || error.status === 410)) return
    throw error
  }
}

export function watchEvents(
  fetchImpl: FetchLike,
  token: string,
  calendarId: string,
  channel: { id: string; address: string; token: string; ttlSeconds?: number },
) {
  return requestJson<{ id: string; resourceId: string; expiration?: string }>(
    fetchImpl,
    `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/watch`,
    {
      method: 'POST',
      headers: auth(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        id: channel.id,
        type: 'web_hook',
        address: channel.address,
        token: channel.token,
        params: channel.ttlSeconds ? { ttl: String(channel.ttlSeconds) } : undefined,
      }),
    },
  )
}

export async function stopChannel(fetchImpl: FetchLike, token: string, channelId: string, resourceId: string): Promise<void> {
  await requestJson(fetchImpl, `${CALENDAR_API}/channels/stop`, {
    method: 'POST',
    headers: auth(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ id: channelId, resourceId }),
  }).catch(() => undefined)
}

async function listAll<T>(fetchImpl: FetchLike, token: string, url: string, key: string): Promise<T[]> {
  const out: T[] = []
  let pageToken: string | undefined
  for (let page = 0; page < 20; page++) {
    const sep = url.includes('?') ? '&' : '?'
    const body = await requestJson<Record<string, unknown>>(
      fetchImpl,
      `${url}${pageToken ? `${sep}pageToken=${encodeURIComponent(pageToken)}` : ''}`,
      { headers: auth(token) },
    )
    out.push(...((body[key] as T[] | undefined) ?? []))
    pageToken = typeof body.nextPageToken === 'string' ? body.nextPageToken : undefined
    if (!pageToken) break
  }
  return out
}

export function listCourses(fetchImpl: FetchLike, token: string) {
  return listAll<ClassroomCourse>(fetchImpl, token, `${CLASSROOM_API}/courses?studentId=me&courseStates=ACTIVE&pageSize=100`, 'courses')
}

export function listCourseWork(fetchImpl: FetchLike, token: string, courseId: string) {
  return listAll<ClassroomCourseWork>(
    fetchImpl,
    token,
    `${CLASSROOM_API}/courses/${encodeURIComponent(courseId)}/courseWork?orderBy=dueDate%20desc&pageSize=100`,
    'courseWork',
  )
}

export function listSubmissions(fetchImpl: FetchLike, token: string, courseId: string) {
  return listAll<ClassroomSubmission>(
    fetchImpl,
    token,
    `${CLASSROOM_API}/courses/${encodeURIComponent(courseId)}/courseWork/-/studentSubmissions?userId=me&pageSize=100`,
    'studentSubmissions',
  )
}
