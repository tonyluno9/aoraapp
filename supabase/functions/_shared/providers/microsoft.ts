/**
 * Outlook / Microsoft 365 por Microsoft Graph (docs/05 §3). Mapeadores puros + cliente REST.
 * Se pide `Prefer: outlook.timezone="UTC"` para que las horas lleguen en UTC.
 */
import { type FetchLike, type OAuthTokens, ProviderError, formBody, requestJson } from '../logic/http.ts'
import { type Category, type ExternalItem, clampDuration, minutesBetween, safeTitle } from '../logic/sync.ts'

export const GRAPH = 'https://graph.microsoft.com/v1.0'
export const MICROSOFT_SCOPES = ['offline_access', 'User.Read', 'Calendars.ReadWrite']

/** Propiedad extendida con el id de la tarea AORAA (PS_PUBLIC_STRINGS). */
export const AORAA_PROPERTY_ID = 'String {00020329-0000-0000-C000-000000000046} Name aoraaTaskId'

export const CATEGORY_LABEL: Record<Category, string> = {
  escuela: 'AORAA · Escuela',
  trabajo: 'AORAA · Trabajo',
  salud: 'AORAA · Salud',
  personal: 'AORAA · Personal',
  deporte: 'AORAA · Deporte',
}

export interface GraphDateTime {
  dateTime: string
  timeZone?: string
}

export interface GraphEvent {
  id: string
  subject?: string
  start?: GraphDateTime
  end?: GraphDateTime
  isAllDay?: boolean
  isCancelled?: boolean
  showAs?: 'free' | 'tentative' | 'busy' | 'oof' | 'workingElsewhere' | 'unknown'
  responseStatus?: { response?: string }
  lastModifiedDateTime?: string
  changeKey?: string
  seriesMasterId?: string
  '@removed'?: { reason?: string }
  singleValueExtendedProperties?: Array<{ id: string; value: string }>
}

/** "2026-11-30T14:00:00.0000000" (UTC por el encabezado Prefer) → ISO con Z. */
export function graphTimeToIso(value: GraphDateTime | undefined): string | null {
  if (!value?.dateTime) return null
  const raw = value.dateTime
  const zone = (value.timeZone ?? 'UTC').toUpperCase()
  const hasOffset = /[zZ]|[+-]\d{2}:\d{2}$/.test(raw)
  const iso = hasOffset || zone !== 'UTC' ? raw : `${raw.replace(/\.\d+$/, '')}Z`
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** Evento de Graph → elemento externo. */
export function graphEventToItem(event: GraphEvent, options: { blockAllDay?: boolean } = {}): ExternalItem {
  const aoraaId = event.singleValueExtendedProperties?.find((prop) => prop.id.toLowerCase() === AORAA_PROPERTY_ID.toLowerCase())?.value ?? null
  const base = {
    external_id: event.id,
    external_parent_id: event.seriesMasterId ?? null,
    etag: event.changeKey ?? null,
    updated_at: event.lastModifiedDateTime ?? null,
    aoraa_task_id: aoraaId,
  }
  if (event['@removed'] || event.isCancelled) return { ...base, deleted: true }
  if (event.showAs === 'free') return { ...base, deleted: false, skip: true }
  if (event.responseStatus?.response === 'declined') return { ...base, deleted: false, skip: true }
  if (event.isAllDay && !options.blockAllDay) return { ...base, deleted: false, skip: true }

  const start = graphTimeToIso(event.start)
  const end = graphTimeToIso(event.end)
  return {
    ...base,
    deleted: false,
    task: {
      title: safeTitle(event.subject, 'Ocupado'),
      duration_min: clampDuration(start && end ? minutesBetween(start, end) : 30),
      scheduled_at: start,
      deadline: null,
      preferred_day: null,
      locked: aoraaId === null,
      source: 'calendario',
      completed_at: null,
    },
  }
}

export interface OutgoingTask {
  id: string
  title: string
  category: Category
  duration_min: number
  scheduled_at: string
  completed_at: string | null
}

/** Tarea → cuerpo de evento en el calendario AORAA (horas en UTC). */
export function taskToGraphEvent(task: OutgoingTask) {
  const start = new Date(task.scheduled_at)
  const end = new Date(start.getTime() + task.duration_min * 60_000)
  const utc = (date: Date) => ({ dateTime: date.toISOString().replace(/Z$/, ''), timeZone: 'UTC' })
  return {
    subject: task.title.slice(0, 255),
    start: utc(start),
    end: utc(end),
    showAs: 'busy',
    isReminderOn: false,
    categories: [CATEGORY_LABEL[task.category] ?? CATEGORY_LABEL.personal],
    singleValueExtendedProperties: [{ id: AORAA_PROPERTY_ID, value: task.id }],
  }
}

// ── Cliente ─────────────────────────────────────────────────────────────────

export interface MicrosoftClientConfig {
  clientId: string
  clientSecret: string
  tenant: string
  redirectUri: string
}

function authority(config: MicrosoftClientConfig): string {
  return `https://login.microsoftonline.com/${encodeURIComponent(config.tenant || 'common')}/oauth2/v2.0`
}

export function microsoftAuthUrl(config: MicrosoftClientConfig, state: string, codeChallenge: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    redirect_uri: config.redirectUri,
    response_mode: 'query',
    scope: MICROSOFT_SCOPES.join(' '),
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  })
  return `${authority(config)}/authorize?${params.toString()}`
}

export function microsoftExchangeCode(fetchImpl: FetchLike, config: MicrosoftClientConfig, code: string, verifier: string) {
  return requestJson<OAuthTokens>(fetchImpl, `${authority(config)}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      redirect_uri: config.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: verifier,
      scope: MICROSOFT_SCOPES.join(' '),
    }),
  })
}

export function microsoftRefresh(fetchImpl: FetchLike, config: MicrosoftClientConfig, refreshToken: string) {
  return requestJson<OAuthTokens>(fetchImpl, `${authority(config)}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
      scope: MICROSOFT_SCOPES.join(' '),
    }),
  })
}

function headers(token: string, json = false): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    Prefer: 'outlook.timezone="UTC", odata.maxpagesize=200',
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  }
}

export function graphMe(fetchImpl: FetchLike, token: string) {
  return requestJson<{ userPrincipalName?: string; mail?: string }>(fetchImpl, `${GRAPH}/me?$select=mail,userPrincipalName`, {
    headers: headers(token),
  })
}

/**
 * Consulta delta del calendario principal. Sin deltaLink, empieza con la ventana dada.
 * Devuelve el nuevo deltaLink para la siguiente vez.
 */
export async function calendarViewDelta(
  fetchImpl: FetchLike,
  token: string,
  options: { deltaLink?: string | null; startDateTime: string; endDateTime: string },
): Promise<{ events: GraphEvent[]; deltaLink: string | null }> {
  let url =
    options.deltaLink ??
    `${GRAPH}/me/calendarView/delta?startDateTime=${encodeURIComponent(options.startDateTime)}&endDateTime=${encodeURIComponent(options.endDateTime)}`
  if (!url.startsWith(GRAPH)) throw new ProviderError('deltaLink inesperado', 400, 'bad_delta')
  const events: GraphEvent[] = []
  for (let page = 0; page < 100; page++) {
    const body = await requestJson<{ value?: GraphEvent[]; '@odata.nextLink'?: string; '@odata.deltaLink'?: string }>(
      fetchImpl,
      url,
      { headers: headers(token) },
    )
    events.push(...(body.value ?? []))
    if (body['@odata.nextLink']) url = body['@odata.nextLink']
    else return { events, deltaLink: body['@odata.deltaLink'] ?? null }
  }
  return { events, deltaLink: null }
}

/** Eventos del calendario AORAA modificados desde una fecha (para cambios hechos en Outlook). */
export async function listCalendarEventsSince(fetchImpl: FetchLike, token: string, calendarId: string, sinceIso: string) {
  const filter = encodeURIComponent(`lastModifiedDateTime ge ${sinceIso}`)
  const expand = encodeURIComponent(`singleValueExtendedProperties($filter=id eq '${AORAA_PROPERTY_ID}')`)
  let url = `${GRAPH}/me/calendars/${encodeURIComponent(calendarId)}/events?$filter=${filter}&$expand=${expand}&$top=200`
  const events: GraphEvent[] = []
  for (let page = 0; page < 20; page++) {
    const body = await requestJson<{ value?: GraphEvent[]; '@odata.nextLink'?: string }>(fetchImpl, url, { headers: headers(token) })
    events.push(...(body.value ?? []))
    if (!body['@odata.nextLink']) break
    url = body['@odata.nextLink']
  }
  return events
}

export function createCalendar(fetchImpl: FetchLike, token: string, name: string) {
  return requestJson<{ id: string }>(fetchImpl, `${GRAPH}/me/calendars`, {
    method: 'POST',
    headers: headers(token, true),
    body: JSON.stringify({ name }),
  })
}

export function createEvent(fetchImpl: FetchLike, token: string, calendarId: string, event: unknown) {
  return requestJson<GraphEvent>(fetchImpl, `${GRAPH}/me/calendars/${encodeURIComponent(calendarId)}/events`, {
    method: 'POST',
    headers: headers(token, true),
    body: JSON.stringify(event),
  })
}

export function updateEvent(fetchImpl: FetchLike, token: string, eventId: string, event: unknown) {
  return requestJson<GraphEvent>(fetchImpl, `${GRAPH}/me/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    headers: headers(token, true),
    body: JSON.stringify(event),
  })
}

export async function deleteEvent(fetchImpl: FetchLike, token: string, eventId: string): Promise<void> {
  try {
    await requestJson(fetchImpl, `${GRAPH}/me/events/${encodeURIComponent(eventId)}`, { method: 'DELETE', headers: headers(token) })
  } catch (error) {
    if (error instanceof ProviderError && error.status === 404) return
    throw error
  }
}

/** Suscripción a cambios de eventos (webhook-microsoft). Graph limita la vida de la suscripción. */
export function createSubscription(
  fetchImpl: FetchLike,
  token: string,
  options: { notificationUrl: string; clientState: string; expirationDateTime: string },
) {
  return requestJson<{ id: string; expirationDateTime: string }>(fetchImpl, `${GRAPH}/subscriptions`, {
    method: 'POST',
    headers: headers(token, true),
    body: JSON.stringify({
      changeType: 'created,updated,deleted',
      notificationUrl: options.notificationUrl,
      resource: 'me/events',
      expirationDateTime: options.expirationDateTime,
      clientState: options.clientState,
    }),
  })
}

export function renewSubscription(fetchImpl: FetchLike, token: string, subscriptionId: string, expirationDateTime: string) {
  return requestJson<{ id: string; expirationDateTime: string }>(fetchImpl, `${GRAPH}/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    method: 'PATCH',
    headers: headers(token, true),
    body: JSON.stringify({ expirationDateTime }),
  })
}

export async function deleteSubscription(fetchImpl: FetchLike, token: string, subscriptionId: string): Promise<void> {
  await requestJson(fetchImpl, `${GRAPH}/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    method: 'DELETE',
    headers: headers(token),
  }).catch(() => undefined)
}

/** Vida máxima segura para una suscripción de eventos (Graph permite unos días; se renueva antes). */
export function subscriptionExpiry(now: Date, hours = 70): string {
  return new Date(now.getTime() + hours * 3_600_000).toISOString()
}
