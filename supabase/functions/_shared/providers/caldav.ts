/**
 * Apple Calendar por CalDAV (docs/05 §6.2): contraseña específica para apps, descubrimiento
 * (principal → calendar-home-set → calendarios), REPORT sync-collection (RFC 6578) y PUT/DELETE
 * en el calendario "AORAA". XML leído con expresiones regulares (sin DOMParser en Deno).
 */
import { bytesToBase64 } from '../logic/crypto.ts'
import { ProviderError, type FetchLike } from '../logic/http.ts'
import { type IcsEvent, buildIcs, parseIcs } from '../logic/ics.ts'
import { type ExternalItem, clampDuration, minutesBetween, safeTitle } from '../logic/sync.ts'

export const ICLOUD_CALDAV = 'https://caldav.icloud.com/'

export interface CalDavCredentials {
  username: string
  password: string
}

function basicAuth(credentials: CalDavCredentials): string {
  return `Basic ${bytesToBase64(new TextEncoder().encode(`${credentials.username}:${credentials.password}`))}`
}

// ── XML mínimo ──────────────────────────────────────────────────────────────

export function decodeXml(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, code: string) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&amp;/g, '&')
}

/** Bloques <ns:name>…</ns:name> con cualquier prefijo de espacio de nombres. */
export function xmlBlocks(xml: string, name: string): string[] {
  const re = new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'gi')
  const out: string[] = []
  let match: RegExpExecArray | null
  while ((match = re.exec(xml))) out.push(match[1])
  return out
}

export function xmlText(xml: string, name: string): string | null {
  const block = xmlBlocks(xml, name)[0]
  return block === undefined ? null : decodeXml(block.trim())
}

export function xmlHas(xml: string, name: string): boolean {
  return new RegExp(`<(?:[\\w-]+:)?${name}\\b`, 'i').test(xml)
}

export interface DavResponse {
  href: string
  status: number
  etag: string | null
  props: string
}

/** Respuestas de un multistatus. */
export function parseMultistatus(xml: string): DavResponse[] {
  return xmlBlocks(xml, 'response').map((block) => {
    const href = decodeXml((xmlText(block, 'href') ?? '').trim())
    const propstats = xmlBlocks(block, 'propstat')
    const okProps = propstats.find((ps) => /\b200\b/.test(xmlText(ps, 'status') ?? '')) ?? ''
    const statusLine = xmlText(block, 'status') ?? (okProps ? 'HTTP/1.1 200 OK' : '')
    const status = Number(/\b(\d{3})\b/.exec(statusLine)?.[1] ?? '200')
    const etag = xmlText(okProps, 'getetag')
    return { href, status, etag: etag ? etag.replace(/^W\//, '') : null, props: okProps }
  })
}

function resolve(base: string, href: string): string {
  return new URL(href, base).toString()
}

async function dav(
  fetchImpl: FetchLike,
  credentials: CalDavCredentials,
  url: string,
  method: string,
  body?: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; text: string; headers: Headers }> {
  let response: Response
  try {
    response = await fetchImpl(url, {
      method,
      headers: { Authorization: basicAuth(credentials), 'Content-Type': 'application/xml; charset=utf-8', ...headers },
      body,
      redirect: 'follow',
    })
  } catch (error) {
    throw new ProviderError(error instanceof Error ? error.message : 'network_error', 0, 'network_error')
  }
  const text = await response.text()
  if (response.status === 401) throw new ProviderError('Credenciales de Apple rechazadas', 401, 'invalid_grant')
  if (response.status >= 400 && !(method === 'DELETE' && response.status === 404)) {
    const code = response.status === 403 || response.status === 409 ? 'valid-sync-token' : null
    throw new ProviderError(`CalDAV ${method} ${response.status}`, response.status, xmlHas(text, 'valid-sync-token') ? 'syncStateNotFound' : code)
  }
  return { status: response.status, text, headers: response.headers }
}

export interface CalDavCalendar {
  url: string
  name: string
  syncToken: string | null
  ctag: string | null
}

/** Descubre los calendarios con eventos de la cuenta. */
export async function discoverCalendars(fetchImpl: FetchLike, credentials: CalDavCredentials, root = ICLOUD_CALDAV): Promise<CalDavCalendar[]> {
  const principalBody = `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>`
  const first = await dav(fetchImpl, credentials, root, 'PROPFIND', principalBody, { Depth: '0' })
  const principalHref = xmlText(xmlBlocks(first.text, 'current-user-principal')[0] ?? '', 'href')
  if (!principalHref) throw new ProviderError('No se encontró el principal de CalDAV', 502, 'no_principal')
  const principalUrl = resolve(root, principalHref)

  const homeBody = `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>`
  const second = await dav(fetchImpl, credentials, principalUrl, 'PROPFIND', homeBody, { Depth: '0' })
  const homeHref = xmlText(xmlBlocks(second.text, 'calendar-home-set')[0] ?? '', 'href')
  if (!homeHref) throw new ProviderError('No se encontró calendar-home-set', 502, 'no_home')
  const homeUrl = resolve(principalUrl, homeHref)

  const listBody = `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/"><d:prop><d:displayname/><d:resourcetype/><d:sync-token/><cs:getctag/><c:supported-calendar-component-set/></d:prop></d:propfind>`
  const third = await dav(fetchImpl, credentials, homeUrl, 'PROPFIND', listBody, { Depth: '1' })
  return parseMultistatus(third.text)
    .filter((r) => r.status === 200 && xmlHas(xmlBlocks(r.props, 'resourcetype')[0] ?? '', 'calendar'))
    .filter((r) => {
      const components = xmlBlocks(r.props, 'supported-calendar-component-set')[0]
      return !components || /name="VEVENT"/i.test(components)
    })
    .map((r) => ({
      url: resolve(homeUrl, r.href),
      name: xmlText(r.props, 'displayname') ?? 'Calendario',
      syncToken: xmlText(r.props, 'sync-token'),
      ctag: xmlText(r.props, 'getctag'),
    }))
}

export interface SyncCollectionResult {
  changed: Array<{ url: string; etag: string | null }>
  removed: string[]
  syncToken: string | null
}

/** REPORT sync-collection: qué cambió desde el sync-token (vacío = todo). */
export async function syncCollection(
  fetchImpl: FetchLike,
  credentials: CalDavCredentials,
  calendarUrl: string,
  syncToken: string | null,
): Promise<SyncCollectionResult> {
  const body =
    `<?xml version="1.0" encoding="utf-8"?><d:sync-collection xmlns:d="DAV:"><d:sync-token>${syncToken ? escapeXml(syncToken) : ''}</d:sync-token>` +
    `<d:sync-level>1</d:sync-level><d:prop><d:getetag/></d:prop></d:sync-collection>`
  const result = await dav(fetchImpl, credentials, calendarUrl, 'REPORT', body, { Depth: '1' })
  const responses = parseMultistatus(result.text)
  return {
    changed: responses
      .filter((r) => r.status === 200 && r.href.toLowerCase().endsWith('.ics'))
      .map((r) => ({ url: resolve(calendarUrl, r.href), etag: r.etag })),
    removed: responses.filter((r) => r.status === 404).map((r) => resolve(calendarUrl, r.href)),
    syncToken: xmlText(result.text, 'sync-token'),
  }
}

/** calendar-multiget: trae los VEVENT de varias URLs en una sola petición. */
export async function multiget(
  fetchImpl: FetchLike,
  credentials: CalDavCredentials,
  calendarUrl: string,
  urls: string[],
): Promise<Array<{ url: string; etag: string | null; ics: string }>> {
  if (urls.length === 0) return []
  const hrefs = urls.map((url) => `<d:href>${escapeXml(new URL(url).pathname)}</d:href>`).join('')
  const body =
    `<?xml version="1.0" encoding="utf-8"?><c:calendar-multiget xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">` +
    `<d:prop><d:getetag/><c:calendar-data/></d:prop>${hrefs}</c:calendar-multiget>`
  const result = await dav(fetchImpl, credentials, calendarUrl, 'REPORT', body, { Depth: '1' })
  return parseMultistatus(result.text)
    .filter((r) => r.status === 200)
    .map((r) => ({ url: resolve(calendarUrl, r.href), etag: r.etag, ics: xmlText(r.props, 'calendar-data') ?? '' }))
}

/** Crea el calendario AORAA (MKCALENDAR; confirmar soporte en iCloud). */
export async function makeCalendar(fetchImpl: FetchLike, credentials: CalDavCredentials, homeOrSiblingUrl: string, name: string) {
  const url = new URL(`aoraa-${crypto.randomUUID()}/`, homeOrSiblingUrl.replace(/[^/]+\/?$/, '')).toString()
  const body =
    `<?xml version="1.0" encoding="utf-8"?><c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:set><d:prop>` +
    `<d:displayname>${escapeXml(name)}</d:displayname><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>` +
    `</d:prop></d:set></c:mkcalendar>`
  await dav(fetchImpl, credentials, url, 'MKCALENDAR', body)
  return url
}

/** PUT de un VEVENT. Con etag usa If-Match; sin él, If-None-Match: * (crear). Devuelve el etag nuevo. */
export async function putEvent(
  fetchImpl: FetchLike,
  credentials: CalDavCredentials,
  eventUrl: string,
  ics: string,
  etag: string | null,
): Promise<string | null> {
  const result = await dav(fetchImpl, credentials, eventUrl, 'PUT', ics, {
    'Content-Type': 'text/calendar; charset=utf-8',
    ...(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }),
  })
  return result.headers.get('etag')
}

export async function deleteEvent(fetchImpl: FetchLike, credentials: CalDavCredentials, eventUrl: string, etag: string | null) {
  await dav(fetchImpl, credentials, eventUrl, 'DELETE', undefined, etag ? { 'If-Match': etag } : {})
}

export function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// ── Mapeo ───────────────────────────────────────────────────────────────────

/** VEVENT de un calendario de Apple → elementos externos (eventos ajenos, bloqueados). */
export function icsToItems(ics: string, url: string, etag: string | null, options: { timeZone: string; aoraaCalendar?: boolean }): ExternalItem[] {
  return parseIcs(ics, options.timeZone).map((event) => {
    const aoraaId = /^([0-9a-f-]{36})@aoraa$/i.exec(event.uid)?.[1] ?? null
    const base = { external_id: url, etag, updated_at: event.lastModified?.toISOString() ?? null, aoraa_task_id: aoraaId }
    if (event.status === 'CANCELLED') return { ...base, deleted: true }
    if (event.transparent || event.allDay || !event.start || !event.end) return { ...base, deleted: false, skip: true }
    return {
      ...base,
      deleted: false,
      task: {
        title: safeTitle(event.summary, 'Ocupado'),
        duration_min: clampDuration(minutesBetween(event.start.toISOString(), event.end.toISOString())),
        scheduled_at: event.start.toISOString(),
        deadline: null,
        preferred_day: null,
        locked: !(options.aoraaCalendar && aoraaId),
        source: 'calendario' as const,
        completed_at: null,
      },
    }
  })
}

/** Tarea → VCALENDAR con un VEVENT para PUT (UID = <task_id>@aoraa). */
export function taskToIcs(task: { id: string; title: string; scheduled_at: string; duration_min: number; version: number; updated_at: string }, timeZone: string): string {
  const start = new Date(task.scheduled_at)
  const event: IcsEvent = {
    uid: `${task.id}@aoraa`,
    start,
    end: new Date(start.getTime() + task.duration_min * 60_000),
    summary: task.title,
    sequence: task.version,
    lastModified: new Date(task.updated_at),
  }
  return buildIcs([event], { name: 'AORAA', timeZone, stamp: new Date(task.updated_at) })
}
