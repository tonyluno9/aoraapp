import { dropFixedDuplicates, splitLongTasks } from './sessions'
import type { FixedBlock, PlaceKind, Task, TransportModeId } from './types'
import { DAY_INITIAL, minutesToClock } from './dates'
import { analyzePhrase, type ParsedTask } from './parser'
import { planCaptured, type PlanContext } from './scheduler'

/**
 * La bienvenida personalizada (docs/investigacion-bienvenida-precios-diseno.md §1.4 y §1.5):
 * ocupaciones, horarios de arranque, lugares sugeridos y la primera semana armada con la frase.
 * Sin estado, para poder probarlo; la pantalla está en src/screens/WelcomeScreen.tsx.
 */

export type OccupationId =
  | 'estudiante'
  | 'oficina'
  | 'independiente'
  | 'maquinas'
  | 'turnos'
  | 'entreno'
  | 'casa'
  | 'otro'

export interface Occupation {
  id: OccupationId
  label: string
  /** Pregunta de la pantalla de horario. */
  scheduleQuestion: string
  days: number[]
  startMin: number
  endMin: number
  blocks: Array<Omit<FixedBlock, 'id'>>
  places: Array<{ name: string; kind: PlaceKind }>
  example: string
}

const WEEKDAYS = [1, 2, 3, 4, 5]
const h = (hours: number, minutes = 0) => hours * 60 + minutes

export const OCCUPATIONS: Occupation[] = [
  {
    id: 'estudiante',
    label: 'Estudiante',
    scheduleQuestion: '¿Cuándo tienes clases?',
    days: [1, 2, 3, 4, 5, 6],
    startMin: h(7),
    endMin: h(22),
    blocks: [{ label: 'Clases', days: WEEKDAYS, startMin: h(8), endMin: h(14) }],
    places: [
      { name: 'Casa', kind: 'casa' },
      { name: 'Escuela', kind: 'escuela' },
    ],
    example: 'El martes entrego el ensayo de Historia, el jueves tengo examen de Cálculo y el lunes voy al gym',
  },
  {
    id: 'oficina',
    label: 'Trabajo de oficina',
    scheduleQuestion: '¿Cuál es tu horario?',
    days: [1, 2, 3, 4, 5, 6],
    startMin: h(7),
    endMin: h(22),
    blocks: [{ label: 'Trabajo', days: WEEKDAYS, startMin: h(9), endMin: h(18) }],
    places: [
      { name: 'Casa', kind: 'casa' },
      { name: 'Trabajo', kind: 'trabajo' },
    ],
    example: 'El miércoles presento el reporte a las 10 y el viernes voy al dentista a las 5',
  },
  {
    id: 'independiente',
    label: 'Independiente',
    scheduleQuestion: '¿A qué hora prefieres trabajar?',
    days: WEEKDAYS,
    startMin: h(8),
    endMin: h(20),
    blocks: [],
    places: [{ name: 'Casa', kind: 'casa' }],
    example: 'El jueves entrego el logo de Ana y el lunes entrego la página de Luis',
  },
  {
    id: 'maquinas',
    label: 'Negocio con máquinas',
    scheduleQuestion: '¿Cuándo abre tu taller?',
    days: [1, 2, 3, 4, 5, 6],
    startMin: h(9),
    endMin: h(19),
    blocks: [],
    places: [
      { name: 'Casa', kind: 'casa' },
      { name: 'Taller', kind: 'trabajo' },
    ],
    example: 'El viernes entrego la impresión 3D de Juan y el lunes entrego la de Ana',
  },
  {
    id: 'turnos',
    label: 'Turnos',
    scheduleQuestion: '¿Cómo son tus turnos?',
    days: [0, 1, 2, 3, 4, 5, 6],
    startMin: h(7),
    endMin: h(22),
    blocks: [{ label: 'Turno', days: WEEKDAYS, startMin: h(7), endMin: h(15) }],
    places: [
      { name: 'Casa', kind: 'casa' },
      { name: 'Trabajo', kind: 'trabajo' },
    ],
    example: 'El martes tengo turno de noche y el sábado comida con mi familia',
  },
  {
    id: 'entreno',
    label: 'Entreno o doy clases',
    scheduleQuestion: '¿Cuándo das clases?',
    days: [1, 2, 3, 4, 5, 6],
    startMin: h(6),
    endMin: h(21),
    blocks: [],
    places: [
      { name: 'Casa', kind: 'casa' },
      { name: 'Gimnasio', kind: 'gimnasio' },
    ],
    example: 'El lunes doy clase a Sofía a las 7 y el martes doy clase a Pedro a las 6',
  },
  {
    id: 'casa',
    label: 'Casa y familia',
    scheduleQuestion: '¿Cómo es tu día con la familia?',
    days: [0, 1, 2, 3, 4, 5, 6],
    startMin: h(7),
    endMin: h(21),
    blocks: [
      { label: 'Llevar a la escuela', days: WEEKDAYS, startMin: h(7, 30), endMin: h(8) },
      { label: 'Recoger de la escuela', days: WEEKDAYS, startMin: h(14), endMin: h(14, 30) },
    ],
    places: [
      { name: 'Casa', kind: 'casa' },
      { name: 'Escuela de los niños', kind: 'escuela' },
      { name: 'Súper', kind: 'tienda' },
    ],
    example: 'Llevo a los niños a la escuela a las 7:30, el jueves junta de padres a las 6 y el súper el sábado',
  },
  {
    id: 'otro',
    label: 'Otro',
    scheduleQuestion: '¿Cuándo acomodo tus pendientes?',
    days: WEEKDAYS,
    startMin: h(9),
    endMin: h(18),
    blocks: [],
    places: [{ name: 'Casa', kind: 'casa' }],
    example: 'Mañana entrego el reporte y el viernes voy al dentista a las tres',
  },
]

export function occupationById(id: OccupationId): Occupation {
  return OCCUPATIONS.find((item) => item.id === id) ?? OCCUPATIONS[OCCUPATIONS.length - 1]
}

export interface ScheduleDraft {
  days: number[]
  startMin: number
  endMin: number
  blocks: Array<Omit<FixedBlock, 'id'>>
}

/** Si salta todo: lunes a viernes de 9 a 18, sin bloques (investigación §1.4). */
export const DEFAULT_SCHEDULE: ScheduleDraft = { days: WEEKDAYS, startMin: h(9), endMin: h(18), blocks: [] }

/** El horario de arranque de una o dos ocupaciones: se suman días, horas y bloques. */
export function scheduleFor(ids: OccupationId[]): ScheduleDraft {
  const chosen = ids.map(occupationById)
  if (!chosen.length) return { ...DEFAULT_SCHEDULE, blocks: [] }
  const days = Array.from(new Set(chosen.flatMap((item) => item.days))).sort((a, b) => a - b)
  return {
    days,
    startMin: Math.min(...chosen.map((item) => item.startMin)),
    endMin: Math.max(...chosen.map((item) => item.endMin)),
    blocks: chosen.flatMap((item) => item.blocks.map((block) => ({ ...block, days: [...block.days] }))),
  }
}

/** Lugares sugeridos sin repetir ("Casa" una vez aunque las dos ocupaciones la sugieran). */
export function placesFor(ids: OccupationId[]): Array<{ name: string; kind: PlaceKind }> {
  const seen = new Set<string>()
  const list = (ids.length ? ids : (['otro'] as OccupationId[])).flatMap((id) => occupationById(id).places)
  return list.filter((place) => (seen.has(place.name) ? false : (seen.add(place.name), true)))
}

export function exampleFor(ids: OccupationId[]): string {
  return occupationById(ids[0] ?? 'otro').example
}

/** Lo que contestó en la bienvenida; lo que saltó llega como `null` y se queda como estaba. */
export interface OnboardingAnswers {
  name: string
  /** "Estudiante y Turnos"; sin ocupación, undefined. */
  occupation?: string
  schedule: ScheduleDraft
  bedtimeMin: number
  wakeMin: number
  sleepTargetMin: number
  places: Array<{ name: string; kind: PlaceKind }> | null
  transport: TransportModeId[] | null
}

/** "L a V", "L, M y J", "todos los días". */
export function describeDays(days: number[]): string {
  const sorted = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
  if (sorted.length === 7) return 'todos los días'
  const mondayFirst = sorted.map((day) => (day + 6) % 7)
  const consecutive = mondayFirst.every((day, index) => index === 0 || day === mondayFirst[index - 1] + 1)
  if (consecutive && sorted.length >= 3) return `${DAY_INITIAL[sorted[0]]} a ${DAY_INITIAL[sorted[sorted.length - 1]]}`
  const initials = sorted.map((day) => DAY_INITIAL[day])
  return initials.length > 1 ? `${initials.slice(0, -1).join(', ')} y ${initials[initials.length - 1]}` : (initials[0] ?? '')
}

export function describeRange(startMin: number, endMin: number): string {
  return `${minutesToClock(startMin)} a ${minutesToClock(endMin)}`
}

/** Horas de sueño entre dormir y despertar (cruza la medianoche). */
export function sleepMinutes(bedtimeMin: number, wakeMin: number): number {
  return (wakeMin - bedtimeMin + 24 * 60) % (24 * 60)
}

/**
 * La primera semana con la frase: el intérprete local (sin IA, sin cuenta, sin gastar cuota) y
 * el mismo planeador de la hoja de captura. Devuelve las tareas listas para guardar.
 */
export function planPhrase(phrase: string, existing: Task[], ctx: PlanContext, now: Date): Array<Omit<Task, 'id'>> {
  if (!phrase.trim()) return []
  const analysis = analyzePhrase(phrase, now, { places: ctx.places, resources: ctx.resources })
  return planParsed(analysis.tasks, existing, ctx, now)
}

/** Acomoda tareas ya interpretadas (por el intérprete local o por Haiku) con el planeador. */
export function planParsed(items: ParsedTask[], existing: Task[], ctx: PlanContext, now: Date): Array<Omit<Task, 'id'>> {
  // Lo largo (estudiar 6 horas) va en sesiones repartidas antes de la fecha límite.
  // En la bienvenida repite su rutina ("mañana entreno a las 5"): lo que ya es bloque fijo no se duplica.
  const fresh = dropFixedDuplicates(items, ctx.availability?.fixedBlocks ?? []).kept
  const analysis = { tasks: splitLongTasks(fresh, now, ctx.profile?.focusBlockMin) }
  const asTask = (item: ParsedTask): Task => ({
    id: item.id,
    title: item.title,
    category: item.category,
    priority: item.priority,
    status: item.scheduledAt ? 'programada' : 'pendiente',
    durationMin: item.durationMin,
    scheduledAt: item.scheduledAt ?? null,
    deadline: item.deadline,
    locked: false,
    source: 'texto',
    ...(item.placeId ? { placeId: item.placeId } : {}),
    ...(item.attendance ? { attendance: item.attendance } : {}),
    ...(item.setupMin !== undefined ? { setupMin: item.setupMin } : {}),
    ...(item.teardownMin !== undefined ? { teardownMin: item.teardownMin } : {}),
    ...(item.resourceId ? { resourceId: item.resourceId } : {}),
    ...(item.recurrenceRule ? { recurrenceRule: item.recurrenceRule } : {}),
  })
  const result = planCaptured(
    analysis.tasks.map((item) => ({ task: asTask(item), preferredDay: item.preferredDay })),
    existing,
    { ...ctx, from: now },
  )
  return analysis.tasks.map((item) => {
    const placement = result.placements.find((entry) => entry.taskId === item.id)
    const scheduledAt = item.scheduledAt ?? placement?.scheduledAt ?? null
    const { id: _id, ...task } = asTask(item)
    return { ...task, scheduledAt, status: scheduledAt ? 'programada' : 'pendiente', recurrence: null }
  })
}
