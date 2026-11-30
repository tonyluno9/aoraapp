import type {
  Hhmm,
  ReplanResult,
  ReplanRuleKind,
} from '../../../supabase/functions/_shared/contracts.ts'
import type { Availability, Category, DayConstraint, Place, Profile, Resource, Task, TransportMode } from '../types'
import { CATEGORY_LABEL } from '../types'
import {
  DAY_NAME,
  addDays,
  atMinutes,
  dayKey,
  formatTime,
  minutesToClock,
  startOfDay,
  toDate,
} from '../dates'
import { normalizeText } from '../parser'
import { findTimeClash, planMoveToDay, planTasks, type PlanContext } from '../scheduler'
import { computeDayCapacity, overloadSuggestions } from '../capacity'

/**
 * Reorganizaciones deterministas de la semana (docs/04-ia.md §2.3). Si una frase se puede
 * traducir a reglas, se aplica con el motor sin gastar IA. La salida de la IA (`replan`) se
 * aplica con el mismo motor: primero las reglas, luego los movimientos uno por uno, y
 * cada movimiento se revisa con `findTimeClash` (nunca se confía en la IA a ciegas).
 */

export type ReplanRule = ReplanResult['rules'][number]

/** Ventanas de "en la mañana / tarde / noche" (docs §2.3). */
export const DAYPART: Record<'manana' | 'tarde' | 'noche', { start: number; end: number }> = {
  manana: { start: 7 * 60, end: 12 * 60 },
  tarde: { start: 12 * 60, end: 19 * 60 },
  noche: { start: 19 * 60, end: 22 * 60 },
}

const CATEGORY_WORDS: Array<[Category, string[]]> = [
  ['escuela', ['escuela', 'uni', 'universidad', 'clase', 'clases', 'tarea', 'tareas', 'estudio', 'estudiar', 'facultad', 'prepa']],
  ['trabajo', ['trabajo', 'chamba', 'oficina', 'juntas', 'clientes', 'negocio']],
  ['salud', ['salud', 'doctor', 'medico', 'citas', 'terapia']],
  ['deporte', ['deporte', 'gym', 'gimnasio', 'ejercicio', 'entrenamiento', 'entrenar']],
  ['personal', ['personal', 'casa', 'pendientes personales', 'mandados']],
]

function categoryOf(word: string): Category | null {
  for (const [category, words] of CATEGORY_WORDS) if (words.includes(word)) return category
  return null
}

const WEEKDAYS: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 }
const DAY = '(lunes|martes|miercoles|jueves|viernes|sabado|domingo)'
const NUM: Record<string, number> = { una: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12 }
const HOUR = '(\\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)(?::(\\d{2}))?'

const hhmm = (minutes: number): Hhmm => minutesToClock(minutes)
const toMin = (value: Hhmm | null): number | null => {
  if (!value) return null
  const match = /^(\d{1,2}):(\d{2})$/.exec(value)
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

/** ¿Parece una petición para reorganizar la semana? */
export function isReplanRequest(text: string): boolean {
  const norm = normalizeText(text)
  return (
    /\b(pon(?:me)?|mueve(?:me)?|deja(?:me)?|pasa(?:me)?|junta|agrupa|libera|vacia|desocupa|aligera|alivia|baja la carga|reorganiza|reacomoda|acomoda(?:me)? (?:la|mi) semana|organiza(?:me)?|ordena|mas descansos|descanso cada|bloques de|nada (?:antes|despues) de)\b/.test(norm) ||
    REARRANGE_EXISTING.test(norm)
  )
}

/**
 * Habla de tareas que ya tiene ("regrésalas a hoy", "ponlas en un horario en que esté
 * disponible", "no las cambies para el martes"): es reorganizar, no anotar algo nuevo.
 */
export const REARRANGE_EXISTING =
  /\b(?:(?:pon|mueve|pasa|regresa|devuelve|cambia|acomoda|reacomoda|recorre|organiza|manda|lleva)(?:me)?(?:las|los)|no (?:me )?(?:las|los) (?:cambies|muevas|pases|pongas|mandes)|en (?:un|el) horario (?:en )?(?:que|donde) (?:yo )?(?:este|pueda|tenga)|cuando (?:yo )?(?:este|tenga tiempo) (?:disponible|libre)|donde (?:yo )?(?:pueda|tenga tiempo)|(?:mis|las) tareas de (?:hoy|manana|ayer|el lunes|el martes|el miercoles|el jueves|el viernes|el sabado|el domingo|lunes|martes|miercoles|jueves|viernes|sabado|domingo))\b/

function rule(kind: ReplanRuleKind, patch: Partial<ReplanRule> = {}): ReplanRule {
  return { kind, category: null, days: [], start: null, end: null, value_min: null, ...patch }
}

export interface ParsedReplan {
  rules: ReplanRule[]
  /** true si se entendió toda la frase (no queda nada sin traducir). */
  complete: boolean
}

/** Traduce la frase a reglas. Devuelve `null` si no se reconoció nada. */
export function parseReplan(text: string): ParsedReplan | null {
  let norm = normalizeText(text).replace(/[¿?¡!]/g, ' ')
  const rules: ReplanRule[] = []
  const take = (match: RegExpMatchArray) => {
    if (match.index === undefined) return
    norm = norm.slice(0, match.index) + ' '.repeat(match[0].length) + norm.slice(match.index + match[0].length)
  }

  const windowRe =
    /\b(?:pon(?:me)?|mueve(?:me)?|deja(?:me)?|manda|pasa(?:me)?)\s+(?:todo\s+)?lo\s+(?:de|del)\s+(?:la\s+|el\s+|mi\s+)?(\w+)\s+(?:en|para|a|por)\s+la(?:s)?\s+(manana|mananas|tarde|tardes|noche|noches)\b/g
  for (const match of norm.matchAll(windowRe)) {
    const category = categoryOf(match[1])
    if (!category) continue
    const part = DAYPART[match[2].replace(/s$/, '') as keyof typeof DAYPART]
    rules.push(rule('ventana_categoria', { category, start: hhmm(part.start), end: hhmm(part.end) }))
    take(match)
  }

  const limitRe = new RegExp(
    `\\bnada\\s+(antes|despues)\\s+de\\s+las?\\s+${HOUR}(?:\\s+de\\s+la\\s+(manana|tarde|noche))?((?:\\s+(?:esta semana|los?\\s+${DAY}(?:\\s*(?:,|y)\\s*${DAY})*|entre semana|los fines de semana))?)`,
    'g',
  )
  for (const match of norm.matchAll(limitRe)) {
    const before = match[1] === 'antes'
    let hour = /^\d+$/.test(match[2]) ? Number(match[2]) : NUM[match[2]]
    const minutes = Number(match[3] ?? 0)
    const meridiem = match[4]
    if (meridiem === 'tarde' || meridiem === 'noche') hour = hour < 12 ? hour + 12 : hour
    else if (!meridiem && !before && hour >= 1 && hour < 12) hour += 12
    else if (!meridiem && before && hour >= 1 && hour <= 5) hour += 12
    const tail = match[5] ?? ''
    const days = /fines de semana/.test(tail)
      ? [0, 6]
      : /entre semana/.test(tail)
        ? [1, 2, 3, 4, 5]
        : [...tail.matchAll(new RegExp(DAY, 'g'))].map((item) => WEEKDAYS[item[1]])
    rules.push(rule(before ? 'no_antes_de' : 'no_despues_de', { start: hhmm(hour * 60 + minutes), days }))
    take(match)
  }

  const freeRe = new RegExp(`\\b(?:deja(?:me)?\\s+libre|libera(?:me)?|vacia(?:me)?|desocupa(?:me)?)\\s+(?:el\\s+|este\\s+)?${DAY}`, 'g')
  for (const match of norm.matchAll(freeRe)) {
    rules.push(rule('liberar_dia', { days: [WEEKDAYS[match[1]]] }))
    take(match)
  }

  const groupRe = new RegExp(`\\b(?:junta(?:me)?|agrupa(?:me)?)\\s+(?:todo\\s+)?lo\\s+(?:de|del)\\s+(?:la\\s+|el\\s+)?(\\w+)\\s+(?:el|en el)\\s+${DAY}`, 'g')
  for (const match of norm.matchAll(groupRe)) {
    const category = categoryOf(match[1])
    if (!category) continue
    rules.push(rule('agrupar_dia', { category, days: [WEEKDAYS[match[2]]] }))
    take(match)
  }

  const breaks = norm.match(/\b(?:quiero\s+)?mas\s+descansos\b|\bdescansos?\s+cada\s+(\d+|una|dos|tres)\s+(horas?|minutos?)\b/)
  if (breaks) {
    const every = breaks[1] ? (/^\d+$/.test(breaks[1]) ? Number(breaks[1]) : NUM[breaks[1]]) * (breaks[2].startsWith('hora') ? 60 : 1) : null
    rules.push(rule('descansos', { value_min: every }))
    take(breaks)
  }

  const focus = norm.match(/\bbloques\s+de\s+(\d+|una|dos|tres|cuatro)\s+(horas?|minutos?)\b/)
  if (focus) {
    const amount = /^\d+$/.test(focus[1]) ? Number(focus[1]) : NUM[focus[1]]
    rules.push(rule('bloque_concentracion', { value_min: amount * (focus[2].startsWith('hora') ? 60 : 1) }))
    take(focus)
  }

  const lighten = norm.match(new RegExp(`\\b(?:aligera(?:me)?|alivia(?:me)?|baja(?:me)?\\s+la\\s+carga\\s+(?:de|del))\\s+(?:el\\s+|este\\s+)?${DAY}`))
  if (lighten) {
    // No es una regla del contrato: se expresa como liberar parcialmente (value_min = 90 %).
    rules.push(rule('liberar_dia', { days: [WEEKDAYS[lighten[1]]], value_min: 90 }))
    take(lighten)
  }

  if (rules.length === 0) return null
  const leftover = norm
    .replace(/\b(y|e|tambien|ademas|porfa|por favor|gracias|que|todo|toda|mi|la|el|semana|esta|por|fa)\b/g, ' ')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim()
  return { rules, complete: leftover.length < 3 }
}

export interface ReplanState {
  tasks: Task[]
  availability: Availability
  profile: Profile
  places: Place[]
  transport: TransportMode[]
  resources: Resource[]
  dayConstraints: DayConstraint[]
}

export interface ReplanChange {
  taskId: string
  title: string
  from: string | null
  to: string
}

export interface ReplanOutcome {
  tasks: Task[]
  profile: Profile
  dayConstraints: DayConstraint[]
  changes: ReplanChange[]
  /** Lo que no se pudo (choques, sin hueco). */
  conflicts: string[]
  explanation: string
}

/** ¿Se puede mover? No bloqueada, no hecha, no de un calendario, y no en el pasado. */
export function isMovable(task: Task, now: Date): boolean {
  if (task.locked || task.status === 'completada' || task.externalOrigin) return false
  if (!task.scheduledAt) return false
  return toDate(task.scheduledAt).getTime() >= now.getTime()
}

/** Próxima fecha (hoy incluido) que cae en ese día de la semana. */
function nextDate(weekday: number, now: Date): Date {
  const today = startOfDay(now)
  return addDays(today, (weekday - today.getDay() + 7) % 7)
}

function upsertConstraint(list: DayConstraint[], next: DayConstraint): DayConstraint[] {
  return list.some((item) => item.date === next.date)
    ? list.map((item) => (item.date === next.date ? { ...item, ...next } : item))
    : [...list, next]
}

/**
 * Aplica reglas (y, si vienen de la IA, movimientos) a una copia del estado. Pura.
 * `moves` usa ids reales de tareas; los que chocan se descartan y se informan.
 */
export function applyReplan(
  state: ReplanState,
  rules: ReplanRule[],
  now: Date = new Date(),
  moves: ReplanResult['moves'] = [],
): ReplanOutcome {
  let profile = { ...state.profile, preferredWindows: { ...state.profile.preferredWindows } }
  let dayConstraints = [...state.dayConstraints]
  let tasks = state.tasks.map((task) => ({ ...task }))
  const changes: ReplanChange[] = []
  const conflicts: string[] = []
  const said: string[] = []
  const horizonEnd = addDays(startOfDay(now), 14).getTime()

  const ctx = (): PlanContext => ({
    availability: state.availability,
    profile,
    places: state.places,
    transport: state.transport,
    resources: state.resources,
    dayConstraints: dayConstraints.filter((item) => item.date >= dayKey(now)),
    from: now,
    now,
  })

  const record = (task: Task, to: string) => {
    const existing = changes.find((item) => item.taskId === task.id)
    if (existing) existing.to = to
    else changes.push({ taskId: task.id, title: task.title, from: task.scheduledAt, to })
  }

  /** Vuelve a acomodar estas tareas con el motor; las que no caben se quedan donde estaban. */
  const replace = (ids: Set<string>) => {
    if (ids.size === 0) return
    const toPlace = tasks.filter((task) => ids.has(task.id)).map((task) => ({ ...task, scheduledAt: null }))
    const others = tasks.filter((task) => !ids.has(task.id))
    const result = planTasks(toPlace, others, ctx())
    tasks = tasks.map((task) => {
      if (!ids.has(task.id)) return task
      const placement = result.placements.find((item) => item.taskId === task.id)
      if (!placement) {
        conflicts.push(`No encontré otro hueco para "${task.title}"; se queda donde estaba.`)
        return task
      }
      if (placement.scheduledAt !== task.scheduledAt) record(task, placement.scheduledAt)
      return { ...task, scheduledAt: placement.scheduledAt, status: 'programada' }
    })
  }

  /** Coloca la tarea en la franja [start, end) del primer día posible (hasta su fecha límite). */
  const placeInWindow = (task: Task, start: number, end: number): boolean => {
    const others = tasks.filter((entry) => entry.id !== task.id)
    const limit = task.deadline ? toDate(task.deadline).getTime() : horizonEnd
    for (let offset = 0; offset < 14; offset += 1) {
      const day = addDays(startOfDay(now), offset)
      if (day.getTime() > limit) break
      const key = dayKey(day)
      const current = dayConstraints.find((entry) => entry.date === key)
      if (current?.blocked) continue
      const window: DayConstraint = {
        date: key,
        startMin: Math.max(start, current?.startMin ?? 0),
        endMin: Math.min(end, current?.endMin ?? 24 * 60),
      }
      const result = planTasks([{ ...task, scheduledAt: null }], others, {
        ...ctx(),
        dayConstraints: [...dayConstraints.filter((entry) => entry.date !== key), window],
        from: day.getTime() > now.getTime() ? day : now,
        horizonDays: 0,
      })
      const placement = result.placements[0]
      if (!placement) continue
      record(task, placement.scheduledAt)
      tasks = tasks.map((entry) =>
        entry.id === task.id ? { ...entry, scheduledAt: placement.scheduledAt, status: 'programada' } : entry,
      )
      return true
    }
    return false
  }

  for (const item of rules) {
    switch (item.kind) {
      case 'ventana_categoria': {
        const category = item.category as Category | null
        const start = toMin(item.start)
        const end = toMin(item.end)
        if (!category || start === null || end === null || end <= start) break
        profile.preferredWindows = { ...profile.preferredWindows, [category]: { startMin: start, endMin: end } }
        const affected = tasks.filter(
          (task) => task.category === category && isMovable(task, now) && toDate(task.scheduledAt!).getTime() < horizonEnd,
        )
        // Ya dentro de la ventana: se queda. Fuera: el primer día con hueco dentro de la ventana.
        const outside = affected.filter((task) => {
          const minutes = toDate(task.scheduledAt!).getHours() * 60 + toDate(task.scheduledAt!).getMinutes()
          return minutes < start || minutes + task.durationMin > end
        })
        // Lo que no cabe en la franja se queda donde estaba: moverlo a otra hora fuera de la
        // franja no cumple lo que se pidió.
        for (const task of outside) {
          if (!placeInWindow(task, start, end)) {
            conflicts.push(`"${task.title}" no cabe de ${item.start} a ${item.end} antes de su fecha; se queda donde estaba.`)
          }
        }
        said.push(`lo de ${CATEGORY_LABEL[category]} va de ${item.start} a ${item.end}`)
        break
      }
      case 'no_antes_de':
      case 'no_despues_de': {
        const minutes = toMin(item.start ?? item.end)
        if (minutes === null) break
        const dates: string[] = []
        for (let offset = 0; offset < (item.days.length > 0 ? 28 : 7); offset += 1) {
          const date = addDays(startOfDay(now), offset)
          if (item.days.length === 0 || item.days.includes(date.getDay())) dates.push(dayKey(date))
        }
        for (const date of dates) {
          dayConstraints = upsertConstraint(
            dayConstraints,
            item.kind === 'no_antes_de' ? { date, startMin: minutes } : { date, endMin: minutes },
          )
        }
        const ids = new Set(
          tasks
            .filter((task) => {
              if (!isMovable(task, now) || !dates.includes(dayKey(task.scheduledAt!))) return false
              const start = toDate(task.scheduledAt!).getHours() * 60 + toDate(task.scheduledAt!).getMinutes()
              return item.kind === 'no_antes_de' ? start < minutes : start + task.durationMin > minutes
            })
            .map((task) => task.id),
        )
        replace(ids)
        said.push(`nada ${item.kind === 'no_antes_de' ? 'antes' : 'después'} de las ${minutesToClock(minutes)}`)
        break
      }
      case 'liberar_dia': {
        for (const weekday of item.days) {
          const date = nextDate(weekday, now)
          const key = dayKey(date)
          if (item.value_min !== null) {
            // Aligerar: mover sugerencias hasta bajar del 90 %.
            for (let round = 0; round < 4; round += 1) {
              const capacity = computeDayCapacity(date, tasks, state.availability)
              if (capacity.percent < item.value_min) break
              const suggestion = overloadSuggestions(date, tasks, state.availability).find((entry) => entry.kind === 'mover')
              if (!suggestion?.targetDateISO) break
              const task = tasks.find((entry) => entry.id === suggestion.taskId)
              if (!task) break
              const others = tasks.filter((entry) => entry.id !== task.id)
              const placement = planMoveToDay(task, others, suggestion.targetDateISO, ctx())
              if (!placement) break
              record(task, placement.scheduledAt)
              tasks = tasks.map((entry) => (entry.id === task.id ? { ...entry, scheduledAt: placement.scheduledAt, status: 'programada' } : entry))
            }
            said.push(`aligeré el ${DAY_NAME[weekday]}`)
            continue
          }
          dayConstraints = upsertConstraint(dayConstraints, { date: key, blocked: true })
          const ids = new Set(
            tasks.filter((task) => isMovable(task, now) && dayKey(task.scheduledAt!) === key).map((task) => task.id),
          )
          replace(ids)
          said.push(`dejé libre el ${DAY_NAME[weekday]}`)
        }
        break
      }
      case 'agrupar_dia': {
        const category = item.category as Category | null
        const weekday = item.days[0]
        if (!category || weekday === undefined) break
        const target = nextDate(weekday, now)
        for (const task of tasks.filter((entry) => entry.category === category && isMovable(entry, now))) {
          if (dayKey(task.scheduledAt!) === dayKey(target)) continue
          if (task.deadline && toDate(task.deadline).getTime() < target.getTime()) continue
          const others = tasks.filter((entry) => entry.id !== task.id)
          const placement = planMoveToDay(task, others, target.toISOString(), ctx())
          if (!placement) {
            conflicts.push(`"${task.title}" no cabe el ${DAY_NAME[weekday]}.`)
            continue
          }
          record(task, placement.scheduledAt)
          tasks = tasks.map((entry) => (entry.id === task.id ? { ...entry, scheduledAt: placement.scheduledAt, status: 'programada' } : entry))
        }
        said.push(`junté lo de ${CATEGORY_LABEL[category]} el ${DAY_NAME[weekday]}`)
        break
      }
      case 'descansos':
        profile = { ...profile, breakMin: Math.max(profile.breakMin, item.value_min && item.value_min <= 30 ? item.value_min : 15) }
        said.push(`dejo al menos ${profile.breakMin} min entre tareas`)
        break
      case 'bloque_concentracion':
        if (item.value_min) {
          profile = { ...profile, focusBlockMin: item.value_min }
          said.push(`guardé tus bloques de concentración de ${item.value_min} min`)
        }
        break
    }
  }

  // Movimientos concretos (solo de la IA): cada uno se revisa con el motor.
  for (const move of moves.slice(0, 15)) {
    const task = tasks.find((entry) => entry.id === move.id)
    if (!task || task.locked || task.status === 'completada') continue
    const others = tasks.filter((entry) => entry.id !== task.id)
    const day = toDate(`${move.day}T00:00:00`)
    if (Number.isNaN(day.getTime())) continue
    const minutes = toMin(move.time)
    if (minutes !== null) {
      const at = atMinutes(day, minutes).toISOString()
      const clash = findTimeClash(at, task.durationMin, others, state.availability)
      if (clash) {
        conflicts.push(`"${task.title}" el ${DAY_NAME[day.getDay()]} a las ${move.time}: ${clash.replace(/^Ojo: /, '')}`)
        continue
      }
      record(task, at)
      tasks = tasks.map((entry) => (entry.id === task.id ? { ...entry, scheduledAt: at, status: 'programada' } : entry))
    } else {
      const placement = planMoveToDay(task, others, day.toISOString(), ctx())
      if (!placement) {
        conflicts.push(`"${task.title}" no cabe el ${DAY_NAME[day.getDay()]}.`)
        continue
      }
      record(task, placement.scheduledAt)
      tasks = tasks.map((entry) => (entry.id === task.id ? { ...entry, scheduledAt: placement.scheduledAt, status: 'programada' } : entry))
    }
  }

  const moved = changes.filter((item) => item.from !== item.to)
  let explanation = said.length > 0 ? `Listo: ${said.join('; ')}.` : 'No hubo cambios.'
  if (moved.length > 0) {
    explanation += ` Moví ${moved.length} ${moved.length === 1 ? 'tarea' : 'tareas'}.`
  } else if (said.length > 0) {
    explanation += ' No hizo falta mover nada.'
  }
  return { tasks, profile, dayConstraints, changes: moved, conflicts, explanation }
}

/** "Estudiar Cálculo: martes 16:00 → lunes 09:00". */
export function describeChange(change: ReplanChange): string {
  const to = toDate(change.to)
  const from = change.from ? toDate(change.from) : null
  const fromText = from ? `${DAY_NAME[from.getDay()]} ${formatTime(from)}` : 'sin hora'
  return `${change.title}: ${fromText} → ${DAY_NAME[to.getDay()]} ${formatTime(to)}`
}
