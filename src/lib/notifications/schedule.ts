import type { Availability, LocationReminder, Place, Profile, Task, TransportMode } from '../types'
import { formatTime, isSameDate, minutesOfDay, toDate } from '../dates'
import { MODE_LABEL, travelBetween, type TravelLookup } from '../travel'

/**
 * Avisos de una tarea (docs/03 §7.6, docs/06 §6). Pura: con las tareas y el contexto dice
 * qué avisar y cuándo. La usan los avisos locales (con la app abierta) y, en modo nube,
 * las filas de `notifications` que manda el servidor por Web Push.
 *
 *   recordatorio = inicio − aviso (10 min por defecto o el de la tarea)
 *   sal_ahora    = inicio − traslado − colchón (5 min)
 *   sal_pronto   = sal_ahora − 5 min
 */

export type NotificationKind =
  | 'recordatorio'
  | 'sal_pronto'
  | 'sal_ahora'
  // Avisos de Aura (docs/17 §3.4): seguimiento, empezar, mañana saturado, meta en riesgo.
  | 'seguimiento'
  | 'empezar'
  | 'sobrecarga_manana'
  | 'meta'

export interface PlannedNotification {
  /** `<task_id>:<tipo>`: el mismo aviso nunca se repite (y sirve de `tag`). */
  key: string
  kind: NotificationKind
  /** Sin tarea en los avisos del día o de una meta. */
  taskId?: string
  at: number
  title: string
  body: string
  url: string
  /** Botones del aviso (máx. 2): `action` llega a la app como `?accion=`. */
  actions?: Array<{ action: string; title: string }>
}

export const ARRIVAL_BUFFER_MIN = 5
export const DEFAULT_LEAD_MIN = 10

export interface ScheduleContext {
  profile: Profile
  places: Place[]
  transport: TransportMode[]
  availability: Availability
  locationReminders?: LocationReminder[]
  travelLookup?: TravelLookup
}

/** Lugar de donde sale la persona: la actividad anterior del día con lugar, o casa. */
function originOf(task: Task, tasks: Task[], ctx: ScheduleContext): string | undefined {
  const start = toDate(task.scheduledAt!).getTime()
  const startMin = minutesOfDay(task.scheduledAt!)
  const weekday = toDate(task.scheduledAt!).getDay()
  let best: { end: number; placeId: string } | null = null
  for (const other of tasks) {
    if (other.id === task.id || !other.scheduledAt || !other.placeId || other.status === 'completada') continue
    if (!isSameDate(other.scheduledAt, task.scheduledAt!)) continue
    const end = toDate(other.scheduledAt).getTime() + other.durationMin * 60000
    if (end <= start && (!best || end > best.end)) best = { end, placeId: other.placeId }
  }
  for (const block of ctx.availability.fixedBlocks) {
    if (!block.placeId || !block.days.includes(weekday) || block.endMin > startMin) continue
    const end = start - (startMin - block.endMin) * 60000
    if (!best || end > best.end) best = { end, placeId: block.placeId }
  }
  return best?.placeId ?? ctx.places.find((place) => place.kind === 'casa')?.id
}

export function planNotifications(
  tasks: Task[],
  ctx: ScheduleContext,
  now: number = Date.now(),
  horizonMs = 24 * 60 * 60 * 1000,
): PlannedNotification[] {
  const out: PlannedNotification[] = []
  const lead = ctx.profile.reminderLeadMin ?? DEFAULT_LEAD_MIN
  for (const task of tasks) {
    if (!task.scheduledAt || task.status === 'completada') continue
    const start = toDate(task.scheduledAt).getTime()
    if (start <= now || start - now > horizonMs) continue
    const url = `/tarea/${task.id}`
    const minutes = task.reminderMin ?? lead
    out.push({
      key: `${task.id}:recordatorio`,
      kind: 'recordatorio',
      taskId: task.id,
      at: start - minutes * 60000,
      title: task.title,
      body: `Empieza a las ${formatTime(task.scheduledAt)} (en ${minutes} min).`,
      url,
    })

    if (!task.placeId) continue
    const origin = originOf(task, tasks, ctx)
    const leg = travelBetween(origin, task.placeId, toDate(task.scheduledAt), {
      places: ctx.places,
      transport: ctx.transport,
      lookup: ctx.travelLookup,
      bufferMin: ctx.profile.travelBufferMin,
    })
    if (!leg) continue
    const place = ctx.places.find((item) => item.id === task.placeId)
    const leave = start - (leg.minutes + ARRIVAL_BUFFER_MIN) * 60000
    const onRoute = (ctx.locationReminders ?? [])
      .filter((item) => item.active && item.trigger === 'en_ruta' && item.placeId === task.placeId)
      .map((item) => item.text)
    const remember = onRoute.length > 0 ? ` Recuerda: ${onRoute.join(', ')}.` : ''
    const where = place?.name ?? 'tu destino'
    out.push({
      key: `${task.id}:sal_ahora`,
      kind: 'sal_ahora',
      taskId: task.id,
      at: leave,
      title: 'Sal ahora',
      body: `Sal ahora para llegar a ${where} a las ${formatTime(task.scheduledAt)} · ${leg.minutes} min en ${MODE_LABEL[leg.mode]}.${remember}`,
      url,
    })
    out.push({
      key: `${task.id}:sal_pronto`,
      kind: 'sal_pronto',
      taskId: task.id,
      at: leave - 5 * 60000,
      title: 'Sal en 5 minutos',
      body: `En 5 min sal hacia ${where} para "${task.title}".`,
      url,
    })
  }
  // Solo lo que todavía no pasa, en orden.
  return out.filter((item) => item.at > now).sort((a, b) => a.at - b.at)
}
