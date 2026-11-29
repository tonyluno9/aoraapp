import { describe, expect, it } from 'vitest'
import { buildIcs, escapeIcsText, foldLine, parseIcs, unescapeIcsText } from './ics.ts'
import { buildFeed, normalizePublicCalendarUrl } from '../providers/ics.ts'

const stamp = new Date('2026-11-30T14:10:00Z')

describe('feed ICS (docs/05 §6.1)', () => {
  const ics = buildIcs(
    [
      {
        uid: '3f2b8c1e-0000-4000-8000-000000000001@aoraa',
        start: new Date('2026-12-01T15:00:00Z'),
        end: new Date('2026-12-01T16:30:00Z'),
        summary: 'Estudiar; Cálculo, cap. 4\nrepaso',
        sequence: 3,
        lastModified: stamp,
      },
    ],
    { name: 'AORAA', timeZone: 'America/Mexico_City', stamp },
  )

  it('usa CRLF y cierra el calendario', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true)
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n')
  })

  it('incluye nombre, refresco cada 15 min y VTIMEZONE de Ciudad de México', () => {
    expect(ics).toContain('X-WR-CALNAME:AORAA')
    expect(ics).toContain('REFRESH-INTERVAL;VALUE=DURATION:PT15M')
    expect(ics).toContain('X-PUBLISHED-TTL:PT15M')
    expect(ics).toContain('BEGIN:VTIMEZONE\r\nTZID:America/Mexico_City')
  })

  it('DTSTART/DTEND en hora local con TZID, DTSTAMP en UTC y SEQUENCE', () => {
    expect(ics).toContain('DTSTART;TZID=America/Mexico_City:20261201T090000')
    expect(ics).toContain('DTEND;TZID=America/Mexico_City:20261201T103000')
    expect(ics).toContain('DTSTAMP:20261130T141000Z')
    expect(ics).toContain('SEQUENCE:3')
    expect(ics).toContain('UID:3f2b8c1e-0000-4000-8000-000000000001@aoraa')
  })

  it('escapa ; , \\ y saltos de línea en SUMMARY', () => {
    expect(ics).toContain('SUMMARY:Estudiar\\; Cálculo\\, cap. 4\\nrepaso')
    expect(escapeIcsText('a\\b')).toBe('a\\\\b')
    expect(unescapeIcsText('a\\;b\\,c\\nd\\\\e')).toBe('a;b,c\nd\\e')
  })

  it('dobla líneas a 75 octetos sin partir caracteres multibyte', () => {
    const long = `SUMMARY:${'ñ'.repeat(60)}`
    const folded = foldLine(long)
    const physical = folded.split('\r\n')
    expect(physical.length).toBeGreaterThan(1)
    for (const line of physical) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
    expect(physical.slice(1).every((line) => line.startsWith(' '))).toBe(true)
    expect(folded.replace(/\r\n /g, '')).toBe(long)
  })

  it('otras zonas usan UTC', () => {
    const utc = buildIcs([{ uid: 'a@aoraa', start: new Date('2026-12-01T15:00:00Z'), end: new Date('2026-12-01T16:00:00Z'), summary: 'x' }], {
      name: 'AORAA',
      timeZone: 'Europe/Madrid',
      stamp,
    })
    expect(utc).toContain('DTSTART:20261201T150000Z')
    expect(utc).not.toContain('VTIMEZONE')
  })

  it('el feed marca completadas y vuelve a leerse igual', () => {
    const feed = buildFeed(
      [{ id: 't1', title: 'Pagar la luz', scheduled_at: '2026-12-02T18:00:00Z', duration_min: 20, version: 2, updated_at: '2026-11-30T10:00:00Z', completed_at: '2026-11-30T11:00:00Z' }],
      { timeZone: 'America/Mexico_City', now: stamp },
    )
    const [event] = parseIcs(feed)
    expect(event.uid).toBe('t1@aoraa')
    expect(event.summary).toBe('✓ Pagar la luz')
    expect(event.start?.toISOString()).toBe('2026-12-02T18:00:00.000Z')
    expect(event.end?.toISOString()).toBe('2026-12-02T18:20:00.000Z')
  })
})

describe('lectura de ICS externos', () => {
  const external = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'UID:abc-1',
    'DTSTART;TZID=America/Mexico_City:20261203T100000',
    'DURATION:PT1H30M',
    'SUMMARY:Junta con\\, el equipo',
    'BEGIN:VALARM',
    'SUMMARY:alarma',
    'END:VALARM',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:abc-2',
    'DTSTART;VALUE=DATE:20261204',
    'SUMMARY:Cumpleaños',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:abc-3',
    'DTSTART:20261205T150000Z',
    'DTEND:20261205T160000Z',
    'SUMMARY:Libre',
    'TRANSP:TRANSPARENT',
    'STATUS:CANCELLED',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')

  it('lee TZID, DURATION, todo el día, TRANSP y STATUS', () => {
    const events = parseIcs(external)
    expect(events).toHaveLength(3)
    expect(events[0].start?.toISOString()).toBe('2026-12-03T16:00:00.000Z')
    expect(events[0].end?.toISOString()).toBe('2026-12-03T17:30:00.000Z')
    expect(events[0].summary).toBe('Junta con, el equipo')
    expect(events[1].allDay).toBe(true)
    expect(events[2].transparent).toBe(true)
    expect(events[2].status).toBe('CANCELLED')
  })

  it('desdobla líneas continuadas', () => {
    const [event] = parseIcs('BEGIN:VEVENT\r\nUID:x\r\nSUMMARY:Hola\r\n  mundo\r\nDTSTART:20261201T000000Z\r\nEND:VEVENT')
    expect(event.summary).toBe('Hola mundo')
  })

  it('solo acepta calendarios públicos de iCloud', () => {
    expect(normalizePublicCalendarUrl('webcal://p42-caldav.icloud.com/published/2/abc')).toBe('https://p42-caldav.icloud.com/published/2/abc')
    expect(normalizePublicCalendarUrl('https://evil.example.com/published/x')).toBeNull()
    expect(normalizePublicCalendarUrl('http://p42-caldav.icloud.com/published/2/abc')).toBeNull()
    expect(normalizePublicCalendarUrl('https://p42-caldav.icloud.com/private/x')).toBeNull()
  })
})
