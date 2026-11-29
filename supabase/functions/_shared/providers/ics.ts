/**
 * Calendarios por ICS (docs/05 §6.1 y §6.3):
 * - Feed de AORAA → Apple/Google/Outlook (solo lectura para ellos).
 * - Calendario público de iCloud (webcal://…) → bloques bloqueados en AORAA.
 */
import { type FetchLike, ProviderError } from '../logic/http.ts'
import { type IcsEvent, buildIcs, parseIcs } from '../logic/ics.ts'
import { type ExternalItem, clampDuration, minutesBetween, safeTitle } from '../logic/sync.ts'

export interface FeedTask {
  id: string
  title: string
  scheduled_at: string
  duration_min: number
  version: number
  updated_at: string
  completed_at: string | null
}

/**
 * Feed del usuario: tareas agendadas de −14 a +60 días, sin notas ni lugares (privacidad: quien
 * tenga el enlace lo ve). Las completadas se marcan con ✓.
 */
export function buildFeed(tasks: FeedTask[], options: { timeZone: string; now: Date }): string {
  const events: IcsEvent[] = tasks.map((task) => {
    const start = new Date(task.scheduled_at)
    return {
      uid: `${task.id}@aoraa`,
      start,
      end: new Date(start.getTime() + task.duration_min * 60_000),
      summary: `${task.completed_at ? '✓ ' : ''}${task.title}`,
      sequence: task.version,
      lastModified: new Date(task.updated_at),
    }
  })
  const lastChange = tasks.reduce((max, task) => Math.max(max, new Date(task.updated_at).getTime()), 0)
  return buildIcs(events, {
    name: 'AORAA',
    timeZone: options.timeZone,
    stamp: lastChange > 0 ? new Date(lastChange) : options.now,
  })
}

/** Solo calendarios públicos de iCloud (evita usar la función como proxy a cualquier URL). */
export function normalizePublicCalendarUrl(raw: string): string | null {
  const value = raw.trim().replace(/^webcal:\/\//i, 'https://')
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (!/^p\d+-caldav\.icloud\.com$|^([a-z0-9-]+\.)?icloud\.com$/i.test(url.hostname)) return null
  if (!url.pathname.startsWith('/published/')) return null
  return url.toString()
}

/** Descarga y lee un calendario público. */
export async function fetchPublicCalendar(fetchImpl: FetchLike, url: string, timeZone: string, maxBytes = 2_000_000): Promise<ExternalItem[]> {
  const response = await fetchImpl(url, { headers: { Accept: 'text/calendar' } })
  if (!response.ok) throw new ProviderError(`ICS ${response.status}`, response.status, response.status === 404 ? 'not_found' : null)
  const text = await response.text()
  if (text.length > maxBytes) throw new ProviderError('Calendario demasiado grande', 413, 'too_large')
  return parseIcs(text, timeZone)
    .filter((event) => event.uid)
    .map((event) => {
      const id = event.recurrenceId ? `${event.uid}#${event.recurrenceId}` : event.uid
      const base = { external_id: id, etag: null, updated_at: event.lastModified?.toISOString() ?? null }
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
          locked: true,
          source: 'calendario' as const,
          completed_at: null,
        },
      }
    })
}
