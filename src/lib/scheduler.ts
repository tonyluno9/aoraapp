import type {
  Availability,
  Category,
  DayConstraint,
  Place,
  Profile,
  Resource,
  Task,
  TransportMode,
  TransportModeId,
} from './types'
import { CATEGORY_LABEL } from './types'
import {
  DAY_NAME,
  addDays,
  atMinutes,
  dayKey,
  differenceInCalendarDays,
  formatDuration,
  isSameDate,
  minutesOfDay,
  minutesToClock,
  startOfDay,
  toDate,
} from './dates'
import { travelBetween, type TravelLeg, type TravelLookup } from './travel'
import { sleepWindow } from './profile'
import { bedtimeBufferMin } from './science'

/** Holgura mínima entre dos tareas, en minutos. */
export const GAP_MIN = 10
/** Todo se acomoda en bloques de 15 minutos. */
export const BLOCK_MIN = 15

export interface Slot {
  startMin: number
  endMin: number
}

/** Momento en que la persona tiene que estar presente en una tarea desatendida. */
export interface PresenceSegment {
  startISO: string
  minutes: number
  placeId?: string
  label: 'arrancar' | 'retirar'
}

export interface Placement {
  taskId: string
  scheduledAt: string
  explanation: string
  /** Minutos de traslado que se dejaron antes de la tarea. */
  travelMin?: number
  /** Solo tareas desatendidas: cuándo hay que arrancar y retirar. */
  presence?: PresenceSegment[]
  /** Solo tareas desatendidas: hasta cuándo queda ocupada la máquina (incluye el retiro). */
  resourceUntil?: string
}

/** Traslado que el planeador dejó entre dos lugares, para dibujarlo en el calendario. */
export interface TravelBlock {
  fromPlaceId: string
  toPlaceId: string
  /** Hora de salida. */
  startISO: string
  minutes: number
  mode: TransportModeId
}

export interface Conflict {
  taskId: string
  reason: string
}

export interface ScheduleResult {
  placements: Placement[]
  conflicts: Conflict[]
  travelBlocks?: TravelBlock[]
}

/** Todo lo que el planeador toma en cuenta. Solo `availability` y `from` son obligatorios. */
export interface PlanContext {
  availability: Availability
  /** Sueño protegido, descanso entre tareas, horarios preferidos, traslado por defecto. */
  profile?: Profile
  places?: Place[]
  transport?: TransportMode[]
  resources?: Resource[]
  travelLookup?: TravelLookup
  /** Restricciones de un día ("hoy no puedo después de las 8"). */
  dayConstraints?: DayConstraint[]
  /** Nada se coloca antes de este momento (más la holgura). */
  from: Date
  /** Momento real para las explicaciones ("hoy", "mañana"). Por defecto, `from`. */
  now?: Date
  /** Días hacia adelante en los que se busca hueco (por defecto 21). */
  horizonDays?: number
}

/** Quita un tramo ocupado de una lista de huecos. */
export function subtractSlot(slots: Slot[], busy: Slot): Slot[] {
  const result: Slot[] = []
  for (const slot of slots) {
    if (busy.endMin <= slot.startMin || busy.startMin >= slot.endMin) {
      result.push(slot)
      continue
    }
    if (busy.startMin > slot.startMin) {
      result.push({ startMin: slot.startMin, endMin: busy.startMin })
    }
    if (busy.endMin < slot.endMin) {
      result.push({ startMin: busy.endMin, endMin: slot.endMin })
    }
  }
  return result.filter((slot) => slot.endMin - slot.startMin > 0)
}

/** Huecos libres del día: disponibilidad menos bloques fijos menos tareas ya programadas. */
export function freeSlotsForDay(
  day: string | Date,
  tasks: Task[],
  availability: Availability,
): Slot[] {
  const date = toDate(day)
  const weekday = date.getDay()
  if (!availability.days.includes(weekday)) return []

  let slots: Slot[] = [{ startMin: availability.startMin, endMin: availability.endMin }]

  for (const block of availability.fixedBlocks) {
    if (!block.days.includes(weekday)) continue
    // La holgura también aplica junto a un bloque fijo: nadie sale de clase y entra a otra cosa.
    slots = subtractSlot(slots, { startMin: block.startMin - GAP_MIN, endMin: block.endMin + GAP_MIN })
  }

  for (const task of tasks) {
    if (!task.scheduledAt || task.status === 'completada') continue
    if (!isSameDate(task.scheduledAt, date)) continue
    const start = minutesOfDay(task.scheduledAt)
    slots = subtractSlot(slots, {
      startMin: start - GAP_MIN,
      endMin: start + task.durationMin + GAP_MIN,
    })
  }

  return slots
}

function ceilToBlock(minutes: number): number {
  return Math.ceil(minutes / BLOCK_MIN) * BLOCK_MIN
}

const PRIORITY_WEIGHT: Record<Task['priority'], number> = { alta: 0, media: 1, baja: 2 }

function sortForScheduling(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    // Lo que ya se pasó va primero: no tiene fecha que respetar, pero sí urge.
    const lateA = a.status === 'vencida' ? 0 : 1
    const lateB = b.status === 'vencida' ? 0 : 1
    if (lateA !== lateB) return lateA - lateB
    const deadlineA = a.deadline ? toDate(a.deadline).getTime() : Number.POSITIVE_INFINITY
    const deadlineB = b.deadline ? toDate(b.deadline).getTime() : Number.POSITIVE_INFINITY
    if (deadlineA !== deadlineB) return deadlineA - deadlineB
    return PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority]
  })
}

function dayWord(date: Date, now: Date): string {
  const diff = differenceInCalendarDays(date, now)
  if (diff === 0) return 'hoy'
  if (diff === 1) return 'mañana'
  return `el ${DAY_NAME[date.getDay()]}`
}

// ---------------------------------------------------------------------------
// Planeador unificado
//
// Trabaja en minutos absolutos (minutos desde 1970) para que un trabajo que cruza la
// medianoche (una impresión de 17:00 a 01:00) no se parta en dos días.
// ---------------------------------------------------------------------------

const MS_PER_MIN = 60000
const DAY_MIN = 24 * 60
/** Una pieza terminada puede esperar en la máquina hasta un día a que la retiren. */
const MAX_TEARDOWN_WAIT_MIN = DAY_MIN
/** Arranque y retiro por defecto de una tarea desatendida. */
export const DEFAULT_SETUP_MIN = 15
export const DEFAULT_TEARDOWN_MIN = 15

const toAbs = (date: Date): number => Math.round(date.getTime() / MS_PER_MIN)
const fromAbs = (minutes: number): Date => new Date(minutes * MS_PER_MIN)

interface Interval {
  start: number
  end: number
}

/** Algo que ocupa a la persona: un bloque fijo, una tarea o el arranque de una máquina. */
interface Busy extends Interval {
  placeId?: string
  /** Segmentos de la misma máquina: cambiar una pieza por otra no necesita holgura. */
  chain?: string
  taskId?: string
}

/** ¿La tarea es desatendida de verdad? Si arrancar y retirar ya cubren todo, es presencial. */
export function isUnattended(
  task: Pick<Task, 'attendance' | 'durationMin' | 'setupMin' | 'teardownMin'>,
): boolean {
  if (task.attendance !== 'desatendida') return false
  const setup = task.setupMin ?? DEFAULT_SETUP_MIN
  const teardown = task.teardownMin ?? DEFAULT_TEARDOWN_MIN
  return task.durationMin > setup + teardown
}

/** Minutos en que la tarea ocupa a la persona: en desatendidas, solo arrancar y retirar. */
export function personMinutes(
  task: Pick<Task, 'attendance' | 'durationMin' | 'setupMin' | 'teardownMin'>,
): number {
  if (!isUnattended(task)) return task.durationMin
  return (task.setupMin ?? DEFAULT_SETUP_MIN) + (task.teardownMin ?? DEFAULT_TEARDOWN_MIN)
}

function resourceKey(task: Task): string | null {
  if (task.resourceId) return `res:${task.resourceId}`
  return isUnattended(task) ? `task:${task.id}` : null
}

interface Layout {
  start: number
  /** Segmentos en que la persona está ocupada. */
  segments: Busy[]
  /** Fin del trabajo de la máquina (sin contar la espera para retirar). */
  runEnd: number
  /** Momento en que la tarea queda terminada (en desatendidas, al retirar). */
  done: number
}

/** Herramientas del planeador para un contexto dado. Lo caro se guarda en caché. */
function createPlanner(ctx: PlanContext) {
  const { availability, profile } = ctx
  const gap = profile?.breakMin ?? GAP_MIN
  const sleep = profile ? sleepWindow(profile) : null
  const windowCache = new Map<string, Interval[]>()
  const travelCache = new Map<string, TravelLeg | null>()

  const at = (day: Date, minutes: number) => toAbs(atMinutes(day, minutes))
  const dayOf = (minutes: number) => startOfDay(fromAbs(minutes))

  /** Tramos del día en que la persona puede hacer algo: horario, restricción del día y sueño. */
  function personWindows(day: Date): Interval[] {
    const date = startOfDay(day)
    const key = dayKey(date)
    const cached = windowCache.get(key)
    if (cached) return cached

    let slots: Slot[] = []
    if (availability.days.includes(date.getDay())) {
      let start = availability.startMin
      let end = availability.endMin
      const constraint = ctx.dayConstraints?.find((item) => item.date === key)
      if (constraint?.startMin !== undefined) start = Math.max(start, constraint.startMin)
      if (constraint?.endMin !== undefined) end = Math.min(end, constraint.endMin)
      if (end > start && !constraint?.blocked) slots = [{ startMin: start, endMin: end }]
      if (sleep && sleep.durationMin > 0) {
        // El sueño se protege aunque el horario disponible sea más amplio.
        if (sleep.startMin > sleep.endMin) {
          slots = subtractSlot(slots, { startMin: sleep.startMin, endMin: DAY_MIN })
          slots = subtractSlot(slots, { startMin: 0, endMin: sleep.endMin })
        } else {
          slots = subtractSlot(slots, { startMin: sleep.startMin, endMin: sleep.endMin })
        }
      }
    }
    const result = slots.map((slot) => ({ start: at(date, slot.startMin), end: at(date, slot.endMin) }))
    windowCache.set(key, result)
    return result
  }

  function insideWindows(start: number, end: number): boolean {
    return personWindows(dayOf(start)).some((window) => window.start <= start && end <= window.end)
  }

  function fixedBusy(day: Date): Busy[] {
    const weekday = day.getDay()
    return availability.fixedBlocks
      .filter((block) => block.days.includes(weekday))
      .map((block) => ({
        start: at(day, block.startMin),
        end: at(day, block.endMin),
        placeId: block.placeId,
      }))
  }

  function travel(fromId: string | undefined, toId: string | undefined, when: number): TravelLeg | null {
    if (!fromId || !toId || fromId === toId) return null
    const day = dayOf(when)
    const key = `${fromId}|${toId}|${dayKey(day)}`
    if (travelCache.has(key)) return travelCache.get(key) ?? null
    const leg = travelBetween(fromId, toId, day, {
      places: ctx.places,
      transport: ctx.transport,
      lookup: ctx.travelLookup,
      bufferMin: profile?.travelBufferMin,
    })
    travelCache.set(key, leg)
    return leg
  }

  /** Separación mínima entre algo que termina (`before`) y algo que empieza después. */
  function separation(before: Busy, after: Busy): number {
    if (before.chain && before.chain === after.chain) return 0
    const leg = travel(before.placeId, after.placeId, before.end)
    return Math.max(gap, leg?.minutes ?? 0)
  }

  /**
   * El primer lugar fuera de casa del día: hay que llegar desde casa. Si antes no hay nada en
   * otro lugar ese día, lo de antes (o el inicio del día) se hace en casa y el viaje de casa a
   * ese lugar tiene que caber antes de empezar. Lo que ya tiene un lugar antes lo cuida
   * `separation`.
   */
  const homeId = ctx.places?.find((place) => place.kind === 'casa')?.id
  function leavesHomeInTime(segment: Busy, busy: Busy[]): boolean {
    if (!homeId || !segment.placeId || segment.placeId === homeId) return true
    const day = dayOf(segment.start)
    const dayStart = toAbs(day)
    const before = busy.filter((item) => item.taskId !== segment.taskId && item.end <= segment.start && item.end > dayStart)
    if (before.some((item) => item.placeId)) return true
    const leg = travel(homeId, segment.placeId, segment.start)
    if (!leg) return true
    const windows = personWindows(day)
    const wake = windows.length ? windows[0].start : dayStart
    const ready = Math.max(wake, ...before.map((item) => item.end))
    return segment.start >= ready + leg.minutes
  }

  function segmentFree(segment: Busy, busy: Busy[]): boolean {
    for (const item of busy) {
      if (item.taskId !== undefined && item.taskId === segment.taskId) continue
      if (item.end <= segment.start) {
        if (segment.start < item.end + separation(item, segment)) return false
      } else if (item.start >= segment.end) {
        if (segment.end + separation(segment, item) > item.start) return false
      } else {
        return false
      }
    }
    return true
  }

  function resource(id: string | undefined): Resource | undefined {
    return id ? ctx.resources?.find((item) => item.id === id) : undefined
  }

  /** ¿El recurso se puede usar en ese tramo? Ventanas semanales y límites de un día. */
  function resourceAllows(id: string | undefined, start: number, end: number): boolean {
    const found = resource(id)
    if (!found) return true
    const day = dayOf(start)
    if (found.windows && found.windows.length > 0) {
      const weekday = day.getDay()
      const fits = found.windows.some(
        (window) =>
          window.days.includes(weekday) &&
          at(day, window.startMin) <= start &&
          end <= at(day, window.endMin),
      )
      if (!fits) return false
    }
    const limit = found.limits?.find((item) => item.date === dayKey(day))
    if (limit && end > at(day, limit.untilMin)) return false
    return true
  }

  /** Lugar donde la persona hace la tarea: el de la máquina si tiene, si no el de la tarea. */
  function placeOf(task: Task): string | undefined {
    return isUnattended(task)
      ? (resource(task.resourceId)?.placeId ?? task.placeId)
      : (task.placeId ?? resource(task.resourceId)?.placeId)
  }

  /**
   * Dónde quedan los segmentos de una tarea si empieza en `start`.
   * Desatendida: arranque al inicio y retiro al final, en el lugar de la máquina. Si el
   * final cae cuando la persona duerme o no está, la pieza espera y se retira en el primer
   * momento posible (la máquina sigue ocupada hasta entonces).
   * Con `busy`, además se exige que el retiro no choque con nada.
   */
  function layout(task: Task, start: number, busy?: Busy[]): Layout | null {
    const placeId = placeOf(task)
    if (!isUnattended(task)) {
      const end = start + task.durationMin
      return { start, segments: [{ start, end, placeId, taskId: task.id }], runEnd: end, done: end }
    }
    const setupMin = task.setupMin ?? DEFAULT_SETUP_MIN
    const teardownMin = task.teardownMin ?? DEFAULT_TEARDOWN_MIN
    const chain = resourceKey(task) ?? undefined
    const runEnd = start + task.durationMin
    const setup: Busy = { start, end: start + setupMin, placeId, chain, taskId: task.id }

    const fits = (from: number): Busy | null => {
      const segment: Busy = { start: from, end: from + teardownMin, placeId, chain, taskId: task.id }
      if (!insideWindows(segment.start, segment.end)) return null
      if (busy && !segmentFree(segment, busy)) return null
      return segment
    }

    let teardown = fits(runEnd - teardownMin)
    if (!teardown) {
      const dayStart = toAbs(dayOf(runEnd))
      for (
        let from = dayStart + ceilToBlock(runEnd - dayStart);
        from <= runEnd + MAX_TEARDOWN_WAIT_MIN && !teardown;
        from += BLOCK_MIN
      ) {
        teardown = fits(from)
      }
    }
    if (!teardown) {
      // Para una tarea ya agendada se respeta lo que hay; para una nueva, no hay lugar.
      if (busy) return null
      teardown = { start: runEnd - teardownMin, end: runEnd, placeId, chain, taskId: task.id }
    }
    return { start, segments: [setup, teardown], runEnd, done: Math.max(runEnd, teardown.end) }
  }

  function preferredWindow(category: Category, day: Date): Interval | null {
    const window = profile?.preferredWindows?.[category]
    if (!window || window.endMin <= window.startMin) return null
    return { start: at(day, window.startMin), end: at(day, window.endMin) }
  }

  function placeName(id: string | undefined): string {
    return ctx.places?.find((place) => place.id === id)?.name ?? 'el lugar anterior'
  }

  return {
    dayOf,
    personWindows,
    insideWindows,
    fixedBusy,
    travel,
    segmentFree,
    leavesHomeInTime,
    resource,
    resourceAllows,
    placeOf,
    layout,
    preferredWindow,
    placeName,
  }
}

/** Minutos antes de dormir sin tareas pesadas (docs/09 §4.5). */
export const WIND_DOWN_MIN = 120

/** Pesada: escuela o trabajo de 30 min o más que hace la persona (no una máquina sola). */
export function isHeavy(task: Pick<Task, 'category' | 'durationMin' | 'attendance'>): boolean {
  return task.attendance !== 'desatendida' && (task.category === 'escuela' || task.category === 'trabajo') && task.durationMin >= 30
}

/**
 * Hasta cuándo puede terminar esa tarea ese día (minutos absolutos), según lo que dice la ciencia
 * del sueño (src/lib/science.ts, docs/18): ejercicio intenso 2 h antes de dormir, cena 3 h, café
 * 9 h, siesta 8 h, lo pesado de escuela o trabajo 2 h… null si no hay regla.
 */
function windDownStart(dayStart: number, bedtimeMin: number, bufferMin: number): number {
  // Dormir a la 1:00 es de la noche de este día, no de la madrugada.
  const bed = bedtimeMin < 6 * 60 ? bedtimeMin + DAY_MIN : bedtimeMin
  return dayStart + bed - bufferMin
}

function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end
}

function clock(minutes: number): string {
  return minutesToClock(minutesOfDay(fromAbs(minutes)))
}

/**
 * Planeador unificado. Acomoda `toPlace` alrededor de `existing` y explica cada decisión.
 *
 * - Bloques de 15 minutos, holgura entre tareas y junto a bloques fijos.
 * - Las vencidas primero, luego por fecha límite y prioridad; nunca mueve una bloqueada.
 * - Protege el sueño del perfil aunque el horario disponible sea más amplio.
 * - Deja traslado entre lugares distintos, antes y después de la tarea. Una tarea sin
 *   lugar no genera traslado.
 * - Tareas desatendidas: la persona solo arranca y retira; la máquina corre un trabajo a la
 *   vez y puede trabajar de noche o fuera del horario de la persona.
 * - Recursos con horario ("Claude hasta las 3"): la tarea cabe dentro de ese horario.
 * - Horario preferido por categoría: se intenta primero cada día, pero no es obligatorio.
 */
export function planTasks(toPlace: Task[], existing: Task[], ctx: PlanContext): ScheduleResult {
  const horizonDays = ctx.horizonDays ?? 21
  const from = ctx.from
  // "Hoy" y "mañana" se dicen respecto al momento real, aunque se busque desde otro día.
  const now = ctx.now ?? from
  const planner = createPlanner(ctx)
  const placements: Placement[] = []
  const conflicts: Conflict[] = []

  // Lo ocupado: bloques fijos de los días que pueden tocarse y tareas ya agendadas.
  const busy: Busy[] = []
  const firstDay = addDays(startOfDay(from), -1)
  for (let offset = 0; offset <= horizonDays + 3; offset += 1) {
    busy.push(...planner.fixedBusy(addDays(firstDay, offset)))
  }
  const resourceBusy = new Map<string, Interval[]>()
  const occupy = (task: Task, result: Layout) => {
    busy.push(...result.segments)
    const key = resourceKey(task)
    if (key) {
      const list = resourceBusy.get(key) ?? []
      list.push({ start: result.start, end: result.done })
      resourceBusy.set(key, list)
    }
  }
  for (const task of existing) {
    if (!task.scheduledAt || task.status === 'completada') continue
    const result = planner.layout(task, toAbs(toDate(task.scheduledAt)))
    if (result) occupy(task, result)
  }

  const fromDayStart = toAbs(startOfDay(from))
  const earliest = fromDayStart + ceilToBlock(minutesOfDay(from) + GAP_MIN)
  const placed: Array<{ task: Task; segments: Busy[] }> = []

  const tryStart = (task: Task, start: number, nearby: Busy[], deadlineAbs: number | null): Layout | null => {
    const unattended = isUnattended(task)
    const key = resourceKey(task)
    if (task.resourceId && !planner.resourceAllows(task.resourceId, start, start + task.durationMin)) {
      return null
    }
    const firstEnd = start + (unattended ? (task.setupMin ?? DEFAULT_SETUP_MIN) : task.durationMin)
    const first: Busy = {
      start,
      end: firstEnd,
      placeId: planner.placeOf(task),
      chain: unattended ? (key ?? undefined) : undefined,
      taskId: task.id,
    }
    if (!planner.insideWindows(first.start, first.end)) return null
    if (!planner.segmentFree(first, nearby)) return null
    if (!planner.leavesHomeInTime(first, nearby)) return null
    const machineBusy = key ? (resourceBusy.get(key) ?? []) : []
    const run = { start, end: start + task.durationMin }
    // Primero lo barato: si la máquina ya está ocupada en ese tramo, ni se busca el retiro.
    if (machineBusy.some((other) => overlaps(other, run))) return null
    const result = unattended ? planner.layout(task, start, busy) : planner.layout(task, start)
    if (!result) return null
    if (deadlineAbs !== null && result.done > deadlineAbs) return null
    const machine = { start, end: result.done }
    if (machineBusy.some((other) => overlaps(other, machine))) return null
    return result
  }

  // Una tarea bloqueada (evento de calendario, bloque fijo) nunca se reacomoda.
  for (const task of sortForScheduling(toPlace.filter((item) => !item.locked))) {
    const deadline = task.deadline ? toDate(task.deadline) : null
    const deadlineAbs = deadline ? toAbs(deadline) : null
    const firstSegment = isUnattended(task) ? (task.setupMin ?? DEFAULT_SETUP_MIN) : task.durationMin
    let found: { layout: Layout; day: Date; preferred: boolean } | null = null

    for (let offset = 0; offset <= horizonDays && !found; offset += 1) {
      const day = addDays(startOfDay(from), offset)
      if (deadline && differenceInCalendarDays(day, deadline) > 0) break
      const windows = planner.personWindows(day)
      if (windows.length === 0) continue
      const dayStart = toAbs(day)
      const nearby = busy.filter(
        (item) => item.end > dayStart - DAY_MIN && item.start < dayStart + 3 * DAY_MIN,
      )

      // Antes de dormir, lo que dice la ciencia (docs/18): lo pesado de escuela o trabajo y el
      // ejercicio intenso terminan 2 h antes, la cena 3 h, el café 9 h, la siesta 8 h…
      const buffer = Math.max(isHeavy(task) ? WIND_DOWN_MIN : 0, bedtimeBufferMin(task))
      const windDown = buffer > 0 && ctx.profile ? windDownStart(dayStart, ctx.profile.bedtimeMin, buffer) : null
      const calm = (list: Interval[]) =>
        windDown === null
          ? list
          : list.map((window) => ({ start: window.start, end: Math.min(window.end, windDown) })).filter((window) => window.end > window.start)

      const preferred = planner.preferredWindow(task.category, day)
      const passes: Array<{ windows: Interval[]; preferred: boolean }> = []
      if (preferred) {
        const clipped = windows
          .map((window) => ({
            start: Math.max(window.start, preferred.start),
            end: Math.min(window.end, preferred.end),
          }))
          .filter((window) => window.end > window.start)
        passes.push({ windows: calm(clipped), preferred: true })
      }
      passes.push({ windows: calm(windows), preferred: false })
      // Último recurso: el día de la fecha límite, si no hay otro hueco, también en la noche.
      if (windDown !== null && deadline && differenceInCalendarDays(day, deadline) === 0) {
        passes.push({ windows, preferred: false })
      }

      search: for (const pass of passes) {
        for (const window of pass.windows) {
          let start = Math.max(dayStart + ceilToBlock(window.start - dayStart), earliest)
          for (; start + firstSegment <= window.end; start += BLOCK_MIN) {
            const result = tryStart(task, start, nearby, deadlineAbs)
            if (result) {
              found = { layout: result, day, preferred: pass.preferred }
              break search
            }
          }
        }
      }
    }

    if (!found) {
      const limit = deadline ? ` antes del ${DAY_NAME[deadline.getDay()]}` : ' en las próximas tres semanas'
      conflicts.push({
        taskId: task.id,
        reason: `No encontré un hueco de ${formatDuration(task.durationMin)}${limit}.`,
      })
      continue
    }

    occupy(task, found.layout)
    placed.push({ task, segments: found.layout.segments })
    placements.push(describePlacement(task, found.layout, found.day, found.preferred, deadline !== null))
  }

  function describePlacement(
    task: Task,
    chosen: Layout,
    day: Date,
    preferred: boolean,
    hasDeadline: boolean,
  ): Placement {
    const duration = formatDuration(task.durationMin)
    const category = CATEGORY_LABEL[task.category]
    let reason: string
    if (isUnattended(task)) {
      reason = hasDeadline
        ? 'es el primer momento en que la máquina está libre y termina antes de tu fecha límite'
        : 'es el primer momento en que la máquina está libre'
    } else if (preferred) {
      reason = hasDeadline
        ? `es el primer hueco de ${duration} en tu horario preferido para ${category}, antes de tu fecha límite`
        : `es el primer hueco de ${duration} en tu horario preferido para ${category}`
    } else {
      reason = hasDeadline
        ? `es el primer hueco de ${duration} antes de tu fecha límite`
        : `es el primer hueco de ${duration} en tu semana`
    }
    const today = dayWord(day, now)
    let text = `Colocada ${today} a las ${clock(chosen.start)} porque ${reason}.`
    const placement: Placement = {
      taskId: task.id,
      scheduledAt: fromAbs(chosen.start).toISOString(),
      explanation: text,
    }

    // Traslado antes del primer segmento y después del último, con lo que hay ese día.
    const first = chosen.segments[0]
    const last = chosen.segments[chosen.segments.length - 1]
    const { previous, next } = neighbours(task.id, first, last)
    const before = previous ? planner.travel(previous.placeId, first.placeId, previous.end) : null
    const after = next ? planner.travel(last.placeId, next.placeId, last.end) : null
    if (before && previous) {
      text += ` Dejé ${before.minutes} min de traslado desde ${planner.placeName(previous.placeId)}.`
      placement.travelMin = before.minutes
    }
    if (after && next) {
      text += ` Quedan ${after.minutes} min para llegar a ${planner.placeName(next.placeId)}.`
    }

    if (isUnattended(task)) {
      const machine = planner.resource(task.resourceId)?.name ?? 'La máquina'
      const setup = chosen.segments[0]
      const teardown = chosen.segments[chosen.segments.length - 1]
      const endDay = dayWord(planner.dayOf(chosen.runEnd), now)
      const teardownDay = dayWord(planner.dayOf(teardown.start), now)
      const where = setup.placeId ? ` en ${planner.placeName(setup.placeId)}` : ''
      text +=
        ` ${machine} trabaja sola hasta las ${clock(chosen.runEnd)}${endDay !== today ? ` (${endDay})` : ''};` +
        ` solo te necesito${where} ${setup.end - setup.start} min para arrancar y` +
        ` ${teardown.end - teardown.start} min para retirar a las ${clock(teardown.start)}` +
        `${teardownDay !== today ? ` (${teardownDay})` : ''}.`
      placement.presence = [
        {
          startISO: fromAbs(setup.start).toISOString(),
          minutes: setup.end - setup.start,
          placeId: setup.placeId,
          label: 'arrancar',
        },
        {
          startISO: fromAbs(teardown.start).toISOString(),
          minutes: teardown.end - teardown.start,
          placeId: teardown.placeId,
          label: 'retirar',
        },
      ]
      placement.resourceUntil = fromAbs(chosen.done).toISOString()
    }

    const used = planner.resource(task.resourceId)
    if (used && ((used.windows?.length ?? 0) > 0 || (used.limits?.length ?? 0) > 0)) {
      text += ` Cabe dentro del horario en que puedes usar ${used.name}.`
    }

    placement.explanation = text
    return placement
  }

  /** Lo ocupado justo antes de `first` y justo después de `last`, el mismo día. */
  function neighbours(taskId: string, first: Busy, last: Busy) {
    const sameDay = (item: Busy, ref: number) => dayKey(fromAbs(item.start)) === dayKey(fromAbs(ref))
    const others = busy.filter((item) => item.taskId !== taskId)
    const previous = others
      .filter((item) => item.end <= first.start && sameDay(item, first.start))
      .sort((a, b) => b.end - a.end)[0]
    const next = others
      .filter((item) => item.start >= last.end && sameDay(item, last.end))
      .sort((a, b) => a.start - b.start)[0]
    return { previous, next }
  }

  // Traslados finales: con todo ya colocado, entre cada tarea nueva y lo que tiene junto.
  const travelBlocks: TravelBlock[] = []
  const seen = new Set<string>()
  const pushBlock = (fromId: string, toId: string, startAbs: number, leg: TravelLeg) => {
    const block: TravelBlock = {
      fromPlaceId: fromId,
      toPlaceId: toId,
      startISO: fromAbs(startAbs).toISOString(),
      minutes: leg.minutes,
      mode: leg.mode,
    }
    const id = `${fromId}|${toId}|${block.startISO}`
    if (seen.has(id)) return
    seen.add(id)
    travelBlocks.push(block)
  }
  for (const { task, segments } of placed) {
    for (const segment of segments) {
      const { previous, next } = neighbours(task.id, segment, segment)
      const before = previous ? planner.travel(previous.placeId, segment.placeId, previous.end) : null
      if (previous?.placeId && segment.placeId && before) {
        pushBlock(previous.placeId, segment.placeId, segment.start - before.minutes, before)
      }
      const after = next ? planner.travel(segment.placeId, next.placeId, segment.end) : null
      if (next?.placeId && segment.placeId && after) {
        pushBlock(segment.placeId, next.placeId, segment.end, after)
      }
    }
  }
  travelBlocks.sort((a, b) => a.startISO.localeCompare(b.startISO))

  return { placements, conflicts, travelBlocks }
}

/**
 * Acomoda tareas sin agendar en el primer hueco que las contenga completas.
 * Envoltura del planeador unificado sin perfil ni lugares; se conserva por compatibilidad.
 */
export function scheduleTasks(
  toPlace: Task[],
  existing: Task[],
  availability: Availability,
  from: Date = new Date(),
  horizonDays = 21,
): ScheduleResult {
  return planTasks(toPlace, existing, { availability, from, horizonDays })
}

/** Una tarea recién capturada y el día que dijo la persona ("mañana entregar…"), si lo dijo. */
export interface CapturedItem {
  task: Task
  preferredDay: string | null
  /** Va después de esta otra tarea de la misma captura ("lo imprimo y luego lo entrego"). */
  afterId?: string
}

function mergeTravel(target: ScheduleResult, source: ScheduleResult) {
  const list = target.travelBlocks ?? []
  for (const block of source.travelBlocks ?? []) {
    const repeated = list.some(
      (item) =>
        item.startISO === block.startISO &&
        item.fromPlaceId === block.fromPlaceId &&
        item.toPlaceId === block.toPlaceId,
    )
    if (!repeated) list.push(block)
  }
  target.travelBlocks = list
}

/**
 * Lo que hace la hoja de captura: las tareas con hora dicha ocupan su lugar; las demás se
 * acomodan una por una, en el orden en que se dijeron, desde el día que pidió la persona
 * y no antes. Cada tarea colocada ocupa su lugar para la siguiente.
 */
export function planCaptured(
  items: CapturedItem[],
  existing: Task[],
  ctx: Omit<PlanContext, 'from'> & { from?: Date },
): ScheduleResult {
  const now = ctx.from ?? new Date()
  const withTime = items.filter((item) => item.task.scheduledAt).map((item) => item.task)
  const busy: Task[] = [...existing, ...withTime]
  const result: ScheduleResult = { placements: [], conflicts: [], travelBlocks: [] }
  /** Cuándo queda terminada cada tarea ya colocada (en desatendidas, al retirar). */
  const doneAt = new Map<string, number>()
  for (const task of withTime) {
    if (task.scheduledAt) doneAt.set(task.id, toDate(task.scheduledAt).getTime() + task.durationMin * 60000)
  }
  for (const item of items) {
    if (item.task.scheduledAt) continue
    const dayStart = item.preferredDay ? startOfDay(toDate(item.preferredDay)) : null
    let from = dayStart && dayStart.getTime() > now.getTime() ? dayStart : now
    const after = item.afterId ? doneAt.get(item.afterId) : undefined
    if (after !== undefined && after > from.getTime()) from = new Date(after)
    const single = planTasks([item.task], busy, { ...ctx, from, now })
    result.placements.push(...single.placements)
    result.conflicts.push(...single.conflicts)
    mergeTravel(result, single)
    const placement = single.placements[0]
    if (placement) {
      busy.push({ ...item.task, scheduledAt: placement.scheduledAt, status: 'programada' })
      const end = placement.resourceUntil
        ? toDate(placement.resourceUntil).getTime()
        : toDate(placement.scheduledAt).getTime() + item.task.durationMin * 60000
      doneAt.set(item.task.id, end)
    }
  }
  return result
}

/**
 * "Acomodar todo": pendientes sin hora y vencidas movibles. Una fecha límite que ya pasó no
 * puede respetarse: se busca el primer hueco libre y la nueva fecha límite pasa a ser el
 * final de ese día. Devuelve también la lista de tareas ya actualizada.
 */
export function planAllPending(
  tasks: Task[],
  ctx: PlanContext,
): { result: ScheduleResult; tasks: Task[] } {
  const now = ctx.from
  // Las bloqueadas (eventos de calendario) nunca se reacomodan.
  const toPlace = tasks.filter(
    (task) => !task.locked && task.status !== 'completada' && !task.scheduledAt,
  )
  const overdue = tasks.filter(
    (task) => !task.locked && task.status === 'vencida' && task.scheduledAt !== null,
  )
  const expired = (task: Task) =>
    task.deadline !== null && toDate(task.deadline).getTime() < now.getTime()
  const candidates = [...toPlace, ...overdue].map((task) =>
    expired(task) ? { ...task, deadline: null } : task,
  )
  const busy = tasks.filter((task) => !candidates.some((item) => item.id === task.id))
  const result = planTasks(candidates, busy, ctx)

  const next = tasks.map((task): Task => {
    const placement = result.placements.find((item) => item.taskId === task.id)
    if (!placement) return task
    const deadline = expired(task)
      ? atMinutes(startOfDay(toDate(placement.scheduledAt)), 23 * 60 + 59).toISOString()
      : task.deadline
    return { ...task, scheduledAt: placement.scheduledAt, deadline, status: 'programada' }
  })
  return { result, tasks: next }
}

/** Busca hueco solo en el día destino. Si ya no cabe, devuelve null: no se encima con nada. */
export function planMoveToDay(
  task: Task,
  others: Task[],
  targetDateISO: string,
  ctx: PlanContext,
): Placement | null {
  if (task.locked) return null
  const targetDay = startOfDay(toDate(targetDateISO))
  const now = ctx.from
  const result = planTasks(
    [{ ...task, scheduledAt: null, deadline: atMinutes(targetDay, 23 * 60 + 59).toISOString() }],
    others,
    { ...ctx, from: targetDay.getTime() > now.getTime() ? targetDay : now, now, horizonDays: 0 },
  )
  return result.placements[0] ?? null
}

/**
 * Como `findTimeClash`, pero para una tarea desatendida (la máquina trabaja sola) revisa
 * solo los momentos en que la persona debe estar: el arranque y el recoger. Que la
 * impresora trabaje durante las clases no es un choque.
 */
export function findPresenceClash(
  task: {
    scheduledAt: string
    durationMin: number
    attendance?: Task['attendance']
    setupMin?: number
    teardownMin?: number
  },
  others: Pick<Task, 'title' | 'scheduledAt' | 'durationMin' | 'status'>[],
  availability: Availability,
): string | null {
  if (task.attendance !== 'desatendida') {
    return findTimeClash(task.scheduledAt, task.durationMin, others, availability)
  }
  const start = toDate(task.scheduledAt)
  const setup = Math.max(1, task.setupMin ?? 15)
  const teardown = Math.max(1, task.teardownMin ?? 15)
  const pickup = new Date(start.getTime() + (task.durationMin - teardown) * 60000)
  return (
    findTimeClash(start.toISOString(), setup, others, availability) ??
    findTimeClash(pickup.toISOString(), teardown, others, availability)
  )
}

/**
 * Revisa si una hora fija (la que dijo la persona o la que eligió al ajustar)
 * choca con su horario, sus bloques fijos u otra tarea. Devuelve el aviso o null.
 */
export function findTimeClash(
  scheduledAt: string,
  durationMin: number,
  others: Pick<Task, 'title' | 'scheduledAt' | 'durationMin' | 'status'>[],
  availability: Availability,
): string | null {
  const date = toDate(scheduledAt)
  const weekday = date.getDay()
  const start = minutesOfDay(date)
  const end = start + durationMin

  if (!availability.days.includes(weekday)) {
    return `Ojo: el ${DAY_NAME[weekday]} no está entre tus días disponibles.`
  }

  for (const block of availability.fixedBlocks) {
    if (!block.days.includes(weekday)) continue
    if (start < block.endMin && end > block.startMin) {
      return `Ojo: choca con tu bloque fijo "${block.label}" (${minutesToClock(
        block.startMin,
      )} a ${minutesToClock(block.endMin)}).`
    }
  }

  for (const other of others) {
    if (!other.scheduledAt || other.status === 'completada') continue
    if (!isSameDate(other.scheduledAt, date)) continue
    const otherStart = minutesOfDay(other.scheduledAt)
    if (start < otherStart + other.durationMin && end > otherStart) {
      return `Ojo: se encima con "${other.title}" a las ${minutesToClock(otherStart)}.`
    }
  }

  if (start < availability.startMin || end > availability.endMin) {
    return `Ojo: queda fuera de tu horario (${minutesToClock(
      availability.startMin,
    )} a ${minutesToClock(availability.endMin)}).`
  }

  return null
}

/** Sugiere el siguiente hueco libre para una tarea concreta. */
export function nextSlotFor(
  task: Task,
  existing: Task[],
  availability: Availability,
  from: Date = new Date(),
): Placement | null {
  const result = scheduleTasks([task], existing, availability, from)
  return result.placements[0] ?? null
}
