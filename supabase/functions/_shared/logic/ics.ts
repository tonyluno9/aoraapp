/**
 * iCalendar (RFC 5545): armado del feed de AORAA y lectura de calendarios externos
 * (CalDAV y calendarios públicos de iCloud). Sin dependencias.
 */
import { zonedTimeToUtc } from './quota.ts'

const encoder = new TextEncoder()

/** Escapa un valor TEXT: \ ; , y saltos de línea. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
}

export function unescapeIcsText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_m, ch: string) => (ch === 'n' || ch === 'N' ? '\n' : ch))
}

/**
 * Dobla una línea a 75 octetos (UTF-8) por línea física; las de continuación empiezan con un
 * espacio. No parte caracteres multibyte.
 */
export function foldLine(line: string): string {
  if (encoder.encode(line).length <= 75) return line
  const out: string[] = []
  let current = ''
  let currentBytes = 0
  let limit = 75
  for (const ch of line) {
    const size = encoder.encode(ch).length
    if (currentBytes + size > limit) {
      out.push(current)
      current = ch
      currentBytes = size
      limit = 74 // la continuación lleva un espacio al inicio
    } else {
      current += ch
      currentBytes += size
    }
  }
  out.push(current)
  return out.map((part, index) => (index === 0 ? part : ` ${part}`)).join('\r\n')
}

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0')
}

/** 20261130T141000Z */
export function formatUtc(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  )
}

/** Hora local de pared en la zona: 20261130T081000 */
export function formatLocal(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  return `${get('year')}${get('month')}${get('day')}T${get('hour')}${get('minute')}${get('second')}`
}

/** Zona de Ciudad de México: UTC−6 fijo desde 2022 (sin horario de verano). */
const MEXICO_CITY_VTIMEZONE = [
  'BEGIN:VTIMEZONE',
  'TZID:America/Mexico_City',
  'X-LIC-LOCATION:America/Mexico_City',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:-0600',
  'TZOFFSETTO:-0600',
  'TZNAME:CST',
  'DTSTART:19700101T000000',
  'END:STANDARD',
  'END:VTIMEZONE',
]

export interface IcsEvent {
  uid: string
  start: Date
  end: Date
  summary: string
  sequence?: number
  lastModified?: Date
  /** "CONFIRMED" | "CANCELLED". */
  status?: string
  categories?: string[]
}

export interface IcsCalendarOptions {
  name: string
  timeZone: string
  /** DTSTAMP de todos los eventos (fijo por respuesta para que el ETag sea estable). */
  stamp: Date
  refreshMinutes?: number
}

/**
 * Arma un VCALENDAR. Con America/Mexico_City usa TZID + VTIMEZONE; con otras zonas usa UTC
 * (válido en todos los clientes y sin reglas de horario de verano que mantener).
 */
export function buildIcs(events: IcsEvent[], options: IcsCalendarOptions): string {
  const useTzid = options.timeZone === 'America/Mexico_City'
  const refresh = options.refreshMinutes ?? 15
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//AORAA//AORAA Task//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(options.name)}`,
    `X-WR-TIMEZONE:${options.timeZone}`,
    `REFRESH-INTERVAL;VALUE=DURATION:PT${refresh}M`,
    `X-PUBLISHED-TTL:PT${refresh}M`,
  ]
  if (useTzid) lines.push(...MEXICO_CITY_VTIMEZONE)
  for (const event of events) {
    const dt = (date: Date) =>
      useTzid ? `;TZID=America/Mexico_City:${formatLocal(date, 'America/Mexico_City')}` : `:${formatUtc(date)}`
    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.uid}`,
      `DTSTAMP:${formatUtc(options.stamp)}`,
      `DTSTART${dt(event.start)}`,
      `DTEND${dt(event.end)}`,
      `SUMMARY:${escapeIcsText(event.summary)}`,
      `SEQUENCE:${Math.max(0, Math.floor(event.sequence ?? 0))}`,
    )
    if (event.lastModified) lines.push(`LAST-MODIFIED:${formatUtc(event.lastModified)}`)
    if (event.categories && event.categories.length > 0) {
      lines.push(`CATEGORIES:${event.categories.map(escapeIcsText).join(',')}`)
    }
    lines.push(`STATUS:${event.status ?? 'CONFIRMED'}`, 'TRANSP:OPAQUE', 'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(foldLine).join('\r\n') + '\r\n'
}

// ── Lectura ─────────────────────────────────────────────────────────────────

export interface ParsedIcsEvent {
  uid: string
  summary: string
  start: Date | null
  end: Date | null
  allDay: boolean
  status: string | null
  transparent: boolean
  lastModified: Date | null
  recurrenceId: string | null
  rrule: string | null
  sequence: number
}

interface IcsProperty {
  name: string
  params: Record<string, string>
  value: string
}

/** Desdobla las líneas (una línea que empieza con espacio o tab continúa la anterior). */
export function unfoldLines(text: string): string[] {
  return text.replace(/\r\n[ \t]|\n[ \t]/g, '').split(/\r\n|\n|\r/).filter((line) => line.length > 0)
}

function parseProperty(line: string): IcsProperty | null {
  // Separa nombre;params de valor respetando comillas en los parámetros.
  let inQuotes = false
  let colon = -1
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') inQuotes = !inQuotes
    else if (ch === ':' && !inQuotes) {
      colon = i
      break
    }
  }
  if (colon < 0) return null
  const head = line.slice(0, colon)
  const value = line.slice(colon + 1)
  const [name, ...rawParams] = head.split(';')
  const params: Record<string, string> = {}
  for (const param of rawParams) {
    const eq = param.indexOf('=')
    if (eq > 0) params[param.slice(0, eq).toUpperCase()] = param.slice(eq + 1).replace(/^"|"$/g, '')
  }
  return { name: name.toUpperCase(), params, value }
}

/** Fecha de un DTSTART/DTEND: UTC (Z), con TZID o flotante (se toma la zona por defecto). */
export function parseIcsDate(prop: IcsProperty, defaultTz: string): { date: Date | null; allDay: boolean } {
  const value = prop.value.trim()
  if (prop.params.VALUE === 'DATE' || /^\d{8}$/.test(value)) {
    const y = Number(value.slice(0, 4))
    const m = Number(value.slice(4, 6))
    const d = Number(value.slice(6, 8))
    return { date: zonedTimeToUtc(y, m, d, 0, 0, prop.params.TZID ?? defaultTz), allDay: true }
  }
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(value)
  if (!match) return { date: null, allDay: false }
  const [, y, mo, d, h, mi, s, z] = match
  if (z) {
    return { date: new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s ?? 0))), allDay: false }
  }
  const tz = prop.params.TZID ?? defaultTz
  try {
    return { date: zonedTimeToUtc(+y, +mo, +d, +h, +mi, tz, +(s ?? 0)), allDay: false }
  } catch {
    return { date: zonedTimeToUtc(+y, +mo, +d, +h, +mi, defaultTz, +(s ?? 0)), allDay: false }
  }
}

/** Duración ISO (PT1H30M, P1D) a milisegundos. */
export function parseIcsDuration(value: string): number | null {
  const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim())
  if (!match) return null
  const [, sign, w, d, h, m, s] = match
  const ms = ((+(w ?? 0) * 7 + +(d ?? 0)) * 86400 + +(h ?? 0) * 3600 + +(m ?? 0) * 60 + +(s ?? 0)) * 1000
  return sign === '-' ? -ms : ms
}

/** Lee los VEVENT de un VCALENDAR. */
export function parseIcs(text: string, defaultTz = 'America/Mexico_City'): ParsedIcsEvent[] {
  const events: ParsedIcsEvent[] = []
  let current: IcsProperty[] | null = null
  let depth = 0
  for (const line of unfoldLines(text)) {
    const upper = line.toUpperCase()
    if (upper === 'BEGIN:VEVENT') {
      current = []
      depth = 0
      continue
    }
    if (current && upper.startsWith('BEGIN:')) depth++
    if (current && upper.startsWith('END:') && upper !== 'END:VEVENT') {
      depth = Math.max(0, depth - 1)
      continue
    }
    if (upper === 'END:VEVENT' && current) {
      events.push(toEvent(current, defaultTz))
      current = null
      continue
    }
    if (current && depth === 0) {
      const prop = parseProperty(line)
      if (prop) current.push(prop)
    }
  }
  return events
}

function toEvent(props: IcsProperty[], defaultTz: string): ParsedIcsEvent {
  const get = (name: string) => props.find((prop) => prop.name === name)
  const startProp = get('DTSTART')
  const endProp = get('DTEND')
  const start = startProp ? parseIcsDate(startProp, defaultTz) : { date: null, allDay: false }
  let end = endProp ? parseIcsDate(endProp, defaultTz).date : null
  const duration = get('DURATION')
  if (!end && start.date && duration) {
    const ms = parseIcsDuration(duration.value)
    if (ms !== null) end = new Date(start.date.getTime() + ms)
  }
  if (!end && start.date) end = new Date(start.date.getTime() + (start.allDay ? 86_400_000 : 3_600_000))
  const lastModified = get('LAST-MODIFIED')
  return {
    uid: get('UID')?.value ?? '',
    summary: unescapeIcsText(get('SUMMARY')?.value ?? ''),
    start: start.date,
    end,
    allDay: start.allDay,
    status: get('STATUS')?.value?.toUpperCase() ?? null,
    transparent: (get('TRANSP')?.value ?? '').toUpperCase() === 'TRANSPARENT',
    lastModified: lastModified ? parseIcsDate(lastModified, 'UTC').date : null,
    recurrenceId: get('RECURRENCE-ID')?.value ?? null,
    rrule: get('RRULE')?.value ?? null,
    sequence: Number(get('SEQUENCE')?.value ?? 0) || 0,
  }
}
