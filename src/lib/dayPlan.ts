import type {
  Availability,
  DayConstraint,
  Place,
  Profile,
  Resource,
  Task,
  TransportMode,
  TransportModeId,
} from './types'
import { dayKey, isSameDate, minutesOfDay, toDate } from './dates'
import { DEFAULT_SETUP_MIN, DEFAULT_TEARDOWN_MIN, isUnattended } from './scheduler'
import { travelBetween, travelKey, type TravelLookup } from './travel'
import { sleepWindow } from './profile'

/**
 * Cómo se dibuja un día (docs/09 §6–9): tiempo de la persona, traslados entre lugares,
 * carriles de máquina de las tareas desatendidas, sueño protegido y restricciones del día.
 * Pura: la usan la semana, la vista del día y "lo que sigue" en Inicio.
 */

export interface DayPlanContext {
  availability: Availability
  profile?: Profile
  places?: Place[]
  transport?: TransportMode[]
  resources?: Resource[]
  dayConstraints?: DayConstraint[]
  lookup?: TravelLookup
}

export type SegmentKind = 'tarea' | 'arrancar' | 'retirar' | 'fijo'

export interface PersonSegment {
  kind: SegmentKind
  /** Tarea a la que pertenece (los bloques fijos no tienen). */
  taskId?: string
  label: string
  startMin: number
  endMin: number
  placeId?: string
}

export interface TravelSegment {
  fromPlaceId: string
  toPlaceId: string
  /** Hora de salida (minutos del día). */
  departMin: number
  /** Hora en que empieza lo siguiente. */
  arriveMin: number
  minutes: number
  mode: TransportModeId
  /** "Google Maps" si salió de la caché de Routes; si no, regla de 15 a 20 min. */
  source: 'maps' | 'estimado'
  /** Minutos que faltan para alcanzar (0 si alcanza). */
  shortByMin: number
}

export interface MachineLane {
  taskId: string
  title: string
  startMin: number
  endMin: number
  resourceName?: string
}

export interface ShadedRange {
  startMin: number
  endMin: number
  label: string
}

export interface DayPlan {
  segments: PersonSegment[]
  travel: TravelSegment[]
  machines: MachineLane[]
  sleep: ShadedRange[]
  /** Fuera de lo que se puede ese día por una restricción ("hoy no puedo después de las 8"). */
  unavailable: ShadedRange[]
  constraint?: DayConstraint
}

const DAY_MIN = 24 * 60

function lookupHas(lookup: TravelLookup | undefined, key: string): boolean {
  if (!lookup) return false
  return lookup instanceof Map ? lookup.has(key) : key in lookup
}

function sourceOf(lookup: TravelLookup | undefined, from: string, to: string, mode: TransportModeId) {
  return lookupHas(lookup, travelKey(from, to, mode)) || lookupHas(lookup, travelKey(to, from, mode))
    ? ('maps' as const)
    : ('estimado' as const)
}

/** Lugar de la persona en una tarea: el de la máquina en desatendidas, si no el de la tarea. */
export function taskPlace(task: Task, resources: Resource[] = []): string | undefined {
  const resourcePlace = resources.find((item) => item.id === task.resourceId)?.placeId
  return isUnattended(task) ? (resourcePlace ?? task.placeId) : (task.placeId ?? resourcePlace)
}

/** Segmentos en que la persona está ocupada por una tarea (dos en las desatendidas). */
export function taskSegments(task: Task, resources: Resource[] = []): PersonSegment[] {
  if (!task.scheduledAt) return []
  const start = minutesOfDay(task.scheduledAt)
  const placeId = taskPlace(task, resources)
  if (!isUnattended(task)) {
    return [
      { kind: 'tarea', taskId: task.id, label: task.title, startMin: start, endMin: start + task.durationMin, placeId },
    ]
  }
  const setup = task.setupMin ?? DEFAULT_SETUP_MIN
  const teardown = task.teardownMin ?? DEFAULT_TEARDOWN_MIN
  const end = start + task.durationMin
  return [
    { kind: 'arrancar', taskId: task.id, label: task.title, startMin: start, endMin: start + setup, placeId },
    { kind: 'retirar', taskId: task.id, label: task.title, startMin: end - teardown, endMin: end, placeId },
  ]
}

export function buildDayPlan(day: Date, tasks: Task[], ctx: DayPlanContext): DayPlan {
  const weekday = day.getDay()
  const resources = ctx.resources ?? []
  const dayTasks = tasks.filter((task) => task.scheduledAt && isSameDate(task.scheduledAt, day))
  const activeIds = new Set(dayTasks.filter((task) => task.status !== 'completada').map((task) => task.id))

  const segments: PersonSegment[] = [
    ...dayTasks.flatMap((task) => taskSegments(task, resources)),
    ...ctx.availability.fixedBlocks
      .filter((block) => block.days.includes(weekday))
      .map(
        (block): PersonSegment => ({
          kind: 'fijo',
          label: block.label,
          startMin: block.startMin,
          endMin: block.endMin,
          placeId: block.placeId,
        }),
      ),
  ].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin)

  // Traslados: entre cosas seguidas con lugar distinto (sin contar las ya hechas).
  const located = segments.filter(
    (segment) => segment.placeId && (segment.taskId === undefined || activeIds.has(segment.taskId)),
  )
  const travel: TravelSegment[] = []
  for (let index = 1; index < located.length; index += 1) {
    const before = located[index - 1]
    const after = located[index]
    const leg = travelBetween(before.placeId, after.placeId, day, {
      places: ctx.places,
      transport: ctx.transport,
      lookup: ctx.lookup,
      bufferMin: ctx.profile?.travelBufferMin,
    })
    if (!leg) continue
    const from = before.placeId as string
    const to = after.placeId as string
    travel.push({
      fromPlaceId: from,
      toPlaceId: to,
      departMin: after.startMin - leg.minutes,
      arriveMin: after.startMin,
      minutes: leg.minutes,
      mode: leg.mode,
      source: sourceOf(ctx.lookup, from, to, leg.mode),
      shortByMin: Math.max(0, leg.minutes - (after.startMin - before.endMin)),
    })
  }

  const machines: MachineLane[] = dayTasks
    .filter((task) => isUnattended(task))
    .map((task) => {
      const start = minutesOfDay(task.scheduledAt as string)
      return {
        taskId: task.id,
        title: task.title,
        startMin: start,
        endMin: Math.min(DAY_MIN, start + task.durationMin),
        resourceName: resources.find((item) => item.id === task.resourceId)?.name,
      }
    })

  const sleep: ShadedRange[] = []
  if (ctx.profile) {
    const window = sleepWindow(ctx.profile)
    if (window.durationMin > 0) {
      if (window.startMin > window.endMin) {
        sleep.push({ startMin: 0, endMin: window.endMin, label: 'Sueño' })
        sleep.push({ startMin: window.startMin, endMin: DAY_MIN, label: 'Sueño' })
      } else {
        sleep.push({ startMin: window.startMin, endMin: window.endMin, label: 'Sueño' })
      }
    }
  }

  const key = dayKey(day)
  const constraint = ctx.dayConstraints?.find((item) => item.date === key)
  const unavailable: ShadedRange[] = []
  if (constraint) {
    const label = constraint.note ?? 'No disponible'
    if (constraint.blocked) unavailable.push({ startMin: 0, endMin: DAY_MIN, label })
    else {
      if (constraint.startMin !== undefined) unavailable.push({ startMin: 0, endMin: constraint.startMin, label })
      if (constraint.endMin !== undefined) unavailable.push({ startMin: constraint.endMin, endMin: DAY_MIN, label })
    }
  }

  return { segments, travel, machines, sleep, unavailable, constraint }
}

export interface NextItem {
  task: Task
  /** Hora de salida si hay que moverse antes. */
  leave?: {
    atISO: string
    minutes: number
    mode: TransportModeId
    source: 'maps' | 'estimado'
    fromPlaceId: string
  }
  /** En desatendidas: cuándo arrancar y cuándo retirar. */
  presence?: { startISO: string; endISO: string; setupMin: number; teardownMin: number }
}

/**
 * Lo que sigue (máximo `limit`): tareas no hechas que todavía no terminan, en orden. Si hay
 * que moverse, la hora de salida: desde lo anterior del día o, si no hay nada antes, desde casa.
 */
export function nextUp(now: Date, tasks: Task[], ctx: DayPlanContext, limit = 2): NextItem[] {
  const upcoming = tasks
    .filter((task) => {
      if (!task.scheduledAt || task.status === 'completada') return false
      return toDate(task.scheduledAt).getTime() + task.durationMin * 60000 > now.getTime()
    })
    .sort((a, b) => (a.scheduledAt as string).localeCompare(b.scheduledAt as string))
    .slice(0, limit)

  return upcoming.map((task) => {
    const start = toDate(task.scheduledAt as string)
    const item: NextItem = { task }
    if (isUnattended(task)) {
      item.presence = {
        startISO: start.toISOString(),
        endISO: new Date(start.getTime() + task.durationMin * 60000).toISOString(),
        setupMin: task.setupMin ?? DEFAULT_SETUP_MIN,
        teardownMin: task.teardownMin ?? DEFAULT_TEARDOWN_MIN,
      }
    }
    const leave = leaveFor(task, tasks, ctx)
    if (leave) item.leave = leave
    return item
  })
}

/**
 * Hora de salida hacia una tarea con lugar: desde lo anterior del día o, si es lo primero del
 * día con lugar, desde casa. Sin lugar o sin traslado, undefined.
 */
export function leaveFor(task: Task, tasks: Task[], ctx: DayPlanContext): NextItem['leave'] {
  if (!task.scheduledAt) return undefined
  const placeId = taskPlace(task, ctx.resources)
  if (!placeId) return undefined
  const start = toDate(task.scheduledAt)
  const plan = buildDayPlan(start, tasks, ctx)
  const startMin = minutesOfDay(start)
  const inbound = plan.travel.find((leg) => leg.arriveMin === startMin && leg.toPlaceId === placeId)
  if (inbound) {
    return {
      atISO: new Date(start.getTime() - inbound.minutes * 60000).toISOString(),
      minutes: inbound.minutes,
      mode: inbound.mode,
      source: inbound.source,
      fromPlaceId: inbound.fromPlaceId,
    }
  }
  const earlier = plan.segments.some(
    (segment) => segment.placeId && segment.startMin < startMin && segment.taskId !== task.id,
  )
  const home = ctx.places?.find((place) => place.kind === 'casa')
  if (earlier || !home || home.id === placeId) return undefined
  const leg = travelBetween(home.id, placeId, start, {
    places: ctx.places,
    transport: ctx.transport,
    lookup: ctx.lookup,
    bufferMin: ctx.profile?.travelBufferMin,
  })
  if (!leg) return undefined
  return {
    atISO: new Date(start.getTime() - leg.minutes * 60000).toISOString(),
    minutes: leg.minutes,
    mode: leg.mode,
    source: sourceOf(ctx.lookup, home.id, placeId, leg.mode),
    fromPlaceId: home.id,
  }
}
