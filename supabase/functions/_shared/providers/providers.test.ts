import { describe, expect, it } from 'vitest'
import { courseWorkToItem, googleEventToItem, listEvents, taskToGoogleEvent } from './google.ts'
import { AORAA_PROPERTY_ID, graphEventToItem, graphTimeToIso, taskToGraphEvent } from './microsoft.ts'
import { DEFAULT_MAPPING, notionPageToItem, taskToNotionProperties } from './notion.ts'
import { taskToTodoistArgs, todoistItemToItem, todoistPriority } from './todoist.ts'
import { icsToItems, parseMultistatus, taskToIcs } from './caldav.ts'
import { ProviderError } from '../logic/http.ts'

const TZ = 'America/Mexico_City'

describe('Google Calendar', () => {
  it('un evento ajeno llega bloqueado con su duración', () => {
    const item = googleEventToItem(
      { id: 'ev1', status: 'confirmed', summary: 'Dentista', start: { dateTime: '2026-12-03T10:00:00-06:00' }, end: { dateTime: '2026-12-03T11:00:00-06:00' }, updated: '2026-11-29T00:00:00Z' },
      { timeZone: TZ },
    )
    expect(item.deleted).toBe(false)
    expect(item.task).toMatchObject({ title: 'Dentista', scheduled_at: '2026-12-03T16:00:00.000Z', duration_min: 60, locked: true, source: 'calendario' })
  })
  it('libres, rechazados y de todo el día no se importan; cancelados se borran', () => {
    expect(googleEventToItem({ id: 'a', transparency: 'transparent', start: { dateTime: '2026-12-03T10:00:00Z' } }, { timeZone: TZ }).skip).toBe(true)
    expect(googleEventToItem({ id: 'b', attendees: [{ self: true, responseStatus: 'declined' }], start: { dateTime: '2026-12-03T10:00:00Z' } }, { timeZone: TZ }).skip).toBe(true)
    expect(googleEventToItem({ id: 'c', start: { date: '2026-12-03' }, end: { date: '2026-12-04' } }, { timeZone: TZ }).skip).toBe(true)
    expect(googleEventToItem({ id: 'd', status: 'cancelled' }, { timeZone: TZ }).deleted).toBe(true)
  })
  it('todo el día se bloquea si la persona lo activó', () => {
    const item = googleEventToItem({ id: 'c', start: { date: '2026-12-03' }, end: { date: '2026-12-04' } }, { timeZone: TZ, blockAllDay: true })
    expect(item.task?.scheduled_at).toBe('2026-12-03T06:00:00.000Z')
    expect(item.task?.duration_min).toBe(1440)
  })
  it('un evento creado por AORAA trae su id y no queda bloqueado', () => {
    const item = googleEventToItem(
      { id: 'e', start: { dateTime: '2026-12-03T10:00:00Z' }, end: { dateTime: '2026-12-03T10:30:00Z' }, extendedProperties: { private: { aoraaTaskId: 'task-1' } } },
      { timeZone: TZ },
    )
    expect(item.aoraa_task_id).toBe('task-1')
    expect(item.task?.locked).toBe(false)
  })
  it('tarea → evento del calendario AORAA', () => {
    const event = taskToGoogleEvent(
      { id: 't1', title: 'Estudiar Cálculo', category: 'escuela', duration_min: 90, scheduled_at: '2026-12-01T22:00:00.000Z', deadline: '2026-12-04T23:59:00.000Z', completed_at: null },
      TZ,
    )
    expect(event.start.dateTime).toBe('2026-12-01T22:00:00.000Z')
    expect(event.end.dateTime).toBe('2026-12-01T23:30:00.000Z')
    expect(event.colorId).toBe('9')
    expect(event.extendedProperties.private.aoraaTaskId).toBe('t1')
    expect(event.reminders.useDefault).toBe(false)
    expect(event.description).toMatch(/^Vence: /)
  })
  it('listEvents sigue las páginas y devuelve el nextSyncToken', async () => {
    const pages = [
      { items: [{ id: '1' }], nextPageToken: 'p2' },
      { items: [{ id: '2' }], nextSyncToken: 'sync-2' },
    ]
    let call = 0
    const fake = async () => new Response(JSON.stringify(pages[call++]), { status: 200 })
    const out = await listEvents(fake, 'tok', 'primary', { syncToken: 'sync-1' })
    expect(out.items.map((e) => e.id)).toEqual(['1', '2'])
    expect(out.nextSyncToken).toBe('sync-2')
  })
  it('un 410 marca el syncToken como vencido', async () => {
    const fake = async () => new Response(JSON.stringify({ error: { code: 410, errors: [{ reason: 'fullSyncRequired' }] } }), { status: 410 })
    await expect(listEvents(fake, 'tok', 'primary', { syncToken: 'x' })).rejects.toSatisfy(
      (error: unknown) => error instanceof ProviderError && error.syncTokenExpired,
    )
  })
})

describe('Google Classroom', () => {
  it('trabajo con fecha → tarea de escuela con fecha límite (UTC)', () => {
    const item = courseWorkToItem(
      { id: 'w1', courseId: 'c1', title: 'Ensayo', state: 'PUBLISHED', dueDate: { year: 2026, month: 12, day: 5 }, dueTime: { hours: 5, minutes: 59 }, alternateLink: 'https://classroom.google.com/x' },
      { id: 'c1', name: 'Historia' },
      { courseWorkId: 'w1', state: 'NEW' },
      { timeZone: TZ },
    )
    expect(item.external_id).toBe('c1:w1')
    expect(item.task).toMatchObject({ title: 'Historia: Ensayo', category: 'escuela', deadline: '2026-12-05T05:59:00.000Z', completed_at: null })
  })
  it('entregado → completado; sin hora → 23:59 local', () => {
    const item = courseWorkToItem(
      { id: 'w2', courseId: 'c1', title: 'Tarea', state: 'PUBLISHED', dueDate: { year: 2026, month: 12, day: 5 } },
      { id: 'c1', name: 'Mate' },
      { courseWorkId: 'w2', state: 'TURNED_IN', updateTime: '2026-11-29T10:00:00Z' },
      { timeZone: TZ },
    )
    expect(item.task?.deadline).toBe('2026-12-06T05:59:00.000Z')
    expect(item.task?.completed_at).toBe('2026-11-29T10:00:00Z')
  })
})

describe('Microsoft Graph', () => {
  it('horas en UTC sin Z se interpretan como UTC', () => {
    expect(graphTimeToIso({ dateTime: '2026-12-03T16:00:00.0000000', timeZone: 'UTC' })).toBe('2026-12-03T16:00:00.000Z')
  })
  it('evento ocupado → bloqueado; libre, cancelado y @removed', () => {
    const busy = graphEventToItem({ id: 'm1', subject: 'Junta', showAs: 'busy', start: { dateTime: '2026-12-03T16:00:00.0000000', timeZone: 'UTC' }, end: { dateTime: '2026-12-03T17:30:00.0000000', timeZone: 'UTC' } })
    expect(busy.task).toMatchObject({ title: 'Junta', duration_min: 90, locked: true })
    expect(graphEventToItem({ id: 'm2', showAs: 'free' }).skip).toBe(true)
    expect(graphEventToItem({ id: 'm3', isCancelled: true }).deleted).toBe(true)
    expect(graphEventToItem({ id: 'm4', '@removed': { reason: 'deleted' } }).deleted).toBe(true)
    expect(graphEventToItem({ id: 'm5', isAllDay: true, start: { dateTime: '2026-12-03T00:00:00' } }).skip).toBe(true)
  })
  it('tarea → evento con la propiedad extendida de AORAA', () => {
    const event = taskToGraphEvent({ id: 't1', title: 'Gimnasio', category: 'deporte', duration_min: 60, scheduled_at: '2026-12-01T00:00:00.000Z', completed_at: null })
    expect(event.start).toEqual({ dateTime: '2026-12-01T00:00:00.000', timeZone: 'UTC' })
    expect(event.end.dateTime).toBe('2026-12-01T01:00:00.000')
    expect(event.singleValueExtendedProperties[0]).toEqual({ id: AORAA_PROPERTY_ID, value: 't1' })
    expect(event.categories).toEqual(['AORAA · Deporte'])
  })
})

describe('Notion', () => {
  const mapping = { database_id: 'db1', ...DEFAULT_MAPPING }
  it('fila con fecha y hora → tarea agendada; Listo → completada', () => {
    const item = notionPageToItem(
      {
        id: 'p1',
        last_edited_time: '2026-11-29T12:00:00.000Z',
        properties: {
          Nombre: { type: 'title', title: [{ plain_text: 'Leer capítulo 4' }] },
          Fecha: { type: 'date', date: { start: '2026-12-02T10:00:00.000-06:00', end: '2026-12-02T11:30:00.000-06:00' } },
          Estado: { type: 'status', status: { name: 'Listo' } },
          Categoría: { type: 'select', select: { name: 'Escuela' } },
          'AORAA ID': { type: 'rich_text', rich_text: [{ plain_text: 'task-9' }] },
        },
      },
      mapping,
      TZ,
    )
    expect(item.aoraa_task_id).toBe('task-9')
    expect(item.task).toMatchObject({ title: 'Leer capítulo 4', scheduled_at: '2026-12-02T16:00:00.000Z', duration_min: 90, category: 'escuela', locked: false })
    expect(item.task?.completed_at).toBe('2026-11-29T12:00:00.000Z')
  })
  it('fila con solo fecha → día preferido y fecha límite; archivada → borrada', () => {
    const item = notionPageToItem({ id: 'p2', properties: { Nombre: { title: [{ plain_text: 'Pagar renta' }] }, Fecha: { date: { start: '2026-12-05' } } } }, mapping, TZ)
    expect(item.task).toMatchObject({ preferred_day: '2026-12-05', scheduled_at: null, deadline: '2026-12-06T05:59:00.000Z' })
    expect(notionPageToItem({ id: 'p3', archived: true }, mapping, TZ).deleted).toBe(true)
  })
  it('tarea → propiedades', () => {
    const props = taskToNotionProperties(
      { id: 't1', title: 'Leer', category: 'escuela', duration_min: 60, scheduled_at: '2026-12-02T16:00:00.000Z', deadline: null, completed_at: null },
      mapping,
    ) as Record<string, any>
    expect(props.Nombre.title[0].text.content).toBe('Leer')
    expect(props.Fecha.date).toEqual({ start: '2026-12-02T16:00:00.000Z', end: '2026-12-02T17:00:00.000Z' })
    expect(props.Estado).toEqual({ status: { name: 'Sin empezar' } })
    expect(props['AORAA ID'].rich_text[0].text.content).toBe('t1')
  })
})

describe('Todoist', () => {
  it('prioridad 4/3/2/1 → alta/media/media/baja', () => {
    expect([4, 3, 2, 1].map(todoistPriority)).toEqual(['alta', 'media', 'media', 'baja'])
  })
  it('due.datetime → agendada; duración en minutos', () => {
    const item = todoistItemToItem({ id: 'i1', content: 'Llamar al banco', priority: 4, due: { date: '2026-12-02', datetime: '2026-12-02T16:00:00Z' }, duration: { amount: 15, unit: 'minute' } }, TZ)
    expect(item.task).toMatchObject({ title: 'Llamar al banco', priority: 'alta', scheduled_at: '2026-12-02T16:00:00.000Z', duration_min: 15 })
  })
  it('hora flotante se interpreta en la zona de la persona', () => {
    const item = todoistItemToItem({ id: 'i2', content: 'x', due: { date: '2026-12-02', datetime: '2026-12-02T10:00:00' } }, TZ)
    expect(item.task?.scheduled_at).toBe('2026-12-02T16:00:00.000Z')
  })
  it('solo fecha → día preferido y vence a las 23:59; completada; borrada', () => {
    const item = todoistItemToItem({ id: 'i3', content: 'Renovar INE', due: { date: '2026-12-10' }, checked: true, completed_at: '2026-11-29T00:00:00Z' }, TZ)
    expect(item.task).toMatchObject({ preferred_day: '2026-12-10', deadline: '2026-12-11T05:59:00.000Z', completed_at: '2026-11-29T00:00:00Z' })
    expect(todoistItemToItem({ id: 'i4', is_deleted: true }, TZ).deleted).toBe(true)
  })
  it('tarea → argumentos de item_add', () => {
    expect(taskToTodoistArgs({ id: 't', title: 'Leer', priority: 'alta', duration_min: 45, scheduled_at: '2026-12-02T16:00:00.000Z', deadline: null }, TZ)).toEqual({
      content: 'Leer',
      priority: 4,
      duration: { amount: 45, unit: 'minute' },
      due: { datetime: '2026-12-02T16:00:00Z' },
    })
  })
})

describe('Apple CalDAV', () => {
  it('lee un multistatus con prefijos de espacio de nombres', () => {
    const xml = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/123/calendars/home/a.ics</d:href><d:propstat><d:prop><d:getetag>"e1"</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response><d:response><d:href>/123/calendars/home/b.ics</d:href><d:status>HTTP/1.1 404 Not Found</d:status></d:response><d:sync-token>tok-2</d:sync-token></d:multistatus>`
    const responses = parseMultistatus(xml)
    expect(responses).toHaveLength(2)
    expect(responses[0]).toMatchObject({ href: '/123/calendars/home/a.ics', status: 200, etag: '"e1"' })
    expect(responses[1].status).toBe(404)
  })
  it('VEVENT → bloqueado; el de AORAA se reconoce por el UID', () => {
    const ics = taskToIcs({ id: '3f2b8c1e-0000-4000-8000-000000000001', title: 'Ir al gym', scheduled_at: '2026-12-01T00:00:00.000Z', duration_min: 60, version: 1, updated_at: '2026-11-30T00:00:00.000Z' }, TZ)
    const [own] = icsToItems(ics, 'https://caldav.icloud.com/x/a.ics', '"e"', { timeZone: TZ, aoraaCalendar: true })
    expect(own.aoraa_task_id).toBe('3f2b8c1e-0000-4000-8000-000000000001')
    expect(own.task).toMatchObject({ title: 'Ir al gym', scheduled_at: '2026-12-01T00:00:00.000Z', duration_min: 60, locked: false })
    const [foreign] = icsToItems(ics.replace(/UID:[^\r]+/, 'UID:otro'), 'u', null, { timeZone: TZ })
    expect(foreign.task?.locked).toBe(true)
  })
})
