import type { Availability, Profile, Task } from './types'
import { addDays, startOfDay } from './dates'
import { analyzePhrase, hasExplicitDuration } from './parser'
import { findPresenceClash } from './scheduler'
import { IDEAL_START, SCIENCE_RULES, activityKind, applyScienceDefaults, bedtimeBufferMin, bedtimeOfNight } from './science'
import { MEAL_TITLE } from './presets'
import { mealEndsOn, mealsOf } from './meals'

/**
 * "Recomiéndame una hora para ir al gimnasio", "¿a qué hora me conviene correr el martes y el
 * jueves?" (docs/18): sin IA, busca en tu semana la hora que más te conviene según la ciencia
 * (terminar con tiempo antes de dormir; el ejercicio rinde más por la tarde) y tu agenda (sin
 * chocar con nada). Si puede, la misma hora todos los días: la constancia ayuda a la rutina.
 */

export interface Recommendation {
  title: string
  category: Task['category']
  durationMin: number
  /** Días elegidos (ISO de inicio de cada sesión). */
  slots: string[]
  /** Hora común (minutos del día) si cupo igual todos los días. */
  timeMin: number | null
  /** Por qué esa hora, en una frase. */
  why: string
}

interface State {
  tasks: Task[]
  availability: Availability
  profile: Pick<Profile, 'bedtimeMin' | 'wakeMin' | 'preferredWindows'>
}

const STEP = 15

/** Reglas de un preset (docs/19) que mandan sobre las de la ciencia por título. */
interface Rules {
  bedBufferMin?: number
  afterMealMin?: number
  durationMin?: number
  /** Hora ideal (minutos del día): "en la mañana" → 7:00. */
  ideal?: number
}

/** Las horas de inicio que caben ese día (sin chocar y respetando la ciencia del sueño). */
function feasibleStarts(day: Date, task: Task, state: State, now: Date, rules: Rules = {}): number[] {
  const others = state.tasks.filter((other) => other.status !== 'completada')
  const buffer = rules.bedBufferMin ?? bedtimeBufferMin(task)
  // "2 h después de comer" (docs/19): las comidas de ese día apartan lo que sigue.
  // Tus comidas (bloques fijos, docs/19) y las comidas que tengas agendadas como tareas.
  const meals = rules.afterMealMin
    ? [
        ...mealEndsOn(state.availability.fixedBlocks ?? [], day.getDay()),
        ...others
          .filter((other) => other.scheduledAt && MEAL_TITLE.test(other.title) && startOfDay(new Date(other.scheduledAt)).getTime() === startOfDay(day).getTime())
          .map((other) => {
            const at = new Date(other.scheduledAt as string)
            return at.getHours() * 60 + at.getMinutes() + other.durationMin
          }),
      ]
    : []
  const latestEnd = Math.min(state.availability.endMin ?? 22 * 60, buffer ? bedtimeOfNight(state.profile.bedtimeMin) - buffer : 24 * 60)
  const isToday = startOfDay(day).getTime() === startOfDay(now).getTime()
  const earliest = Math.max(state.availability.startMin ?? 7 * 60, state.profile.wakeMin + 30, isToday ? Math.ceil((now.getHours() * 60 + now.getMinutes() + 30) / STEP) * STEP : 0)
  const out: number[] = []
  for (let minutes = Math.ceil(earliest / STEP) * STEP; minutes + task.durationMin <= latestEnd; minutes += STEP) {
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60)
    if (meals.some((end) => minutes >= end - 30 && minutes < end + (rules.afterMealMin ?? 0))) continue
    const clash = findPresenceClash({ scheduledAt: at.toISOString(), durationMin: task.durationMin, attendance: task.attendance }, others, state.availability)
    if (!clash) out.push(minutes)
  }
  return out
}

function spreadDays<T>(items: T[], count: number): T[] {
  if (count >= items.length) return items
  return Array.from({ length: count }, (_, index) => items[Math.min(items.length - 1, Math.round((index * items.length) / count + items.length / count / 2 - 0.5))])
}

export function recommendSlots(
  activity: string,
  options: { days?: number[]; count?: number } & Rules,
  state: State,
  now: Date = new Date(),
): Recommendation | null {
  const parsed = analyzePhrase(activity, now).tasks[0]
  if (!parsed) return null
  const [base] = applyScienceDefaults([parsed], hasExplicitDuration)
  const kind = activityKind(base)
  const sport = kind === 'ejercicio_pesado' || kind === 'ejercicio_intenso' || kind === 'ejercicio_suave'
  const category = sport ? 'deporte' : base.category
  // Sin duración dicha, el ejercicio es de una hora.
  const durationMin = options.durationMin ?? (sport && !hasExplicitDuration(base.raw) ? 60 : base.durationMin)
  const task: Task = {
    id: 'recomendacion', title: base.title, category, priority: 'media', status: 'pendiente', durationMin,
    scheduledAt: null, deadline: null, locked: false, source: 'voz',
  }
  const ideal = options.ideal ?? (kind && IDEAL_START[kind]) ?? state.profile.preferredWindows[category]?.startMin ?? null

  // Los próximos 7 días; si dijo días, el siguiente de cada uno que tenga hueco (si hoy martes ya
  // no cabe, el martes que viene).
  const candidates: Array<{ day: Date; starts: number[] }> = []
  const taken = new Set<number>()
  for (let offset = 0; offset < (options.days?.length ? 14 : 7); offset += 1) {
    const day = addDays(startOfDay(now), offset)
    if (options.days?.length && (!options.days.includes(day.getDay()) || taken.has(day.getDay()))) continue
    const starts = feasibleStarts(day, task, state, now, options)
    if (!starts.length) continue
    candidates.push({ day, starts })
    taken.add(day.getDay())
  }
  if (!candidates.length) return null
  const count = options.days?.length ? candidates.length : Math.min(candidates.length, options.count ?? (sport ? 3 : 1))
  // Una sola vez: el primer día con hueco. Varias: repartidas en la semana.
  const chosen = options.days?.length ? candidates : count === 1 ? candidates.slice(0, 1) : spreadDays(candidates, count)

  // La misma hora en todos los días elegidos, lo más cerca de la ideal (o la más temprana).
  const allTimes = Array.from(new Set(chosen.flatMap((item) => item.starts))).sort((a, b) => a - b)
  const score = (minutes: number) => {
    const coverage = chosen.filter((item) => item.starts.includes(minutes)).length
    const distance = ideal === null ? minutes : Math.abs(minutes - ideal)
    return coverage * 10_000 - distance
  }
  const best = allTimes.reduce((a, b) => (score(b) > score(a) ? b : a), allTimes[0])
  const pick = (item: (typeof chosen)[number]) =>
    item.starts.includes(best) ? best : item.starts.reduce((a, b) => (Math.abs(b - best) < Math.abs(a - best) ? b : a), item.starts[0])
  const slots = chosen.map((item) => {
    const minutes = pick(item)
    return new Date(item.day.getFullYear(), item.day.getMonth(), item.day.getDate(), Math.floor(minutes / 60), minutes % 60).toISOString()
  })
  const same = chosen.every((item) => item.starts.includes(best))

  const reasons: string[] = []
  const bedBuffer = options.bedBufferMin ?? (kind && SCIENCE_RULES[kind].enforce ? bedtimeBufferMin(task) : 0)
  if (bedBuffer > 0) reasons.push(`termina ${bedBuffer / 60} h o más antes de dormir`)
  // "2 h después de comer" solo si tiene comidas en la agenda (si no, no hay de qué apartarse).
  // Cómo queda respecto a tus comidas ese día: 2 h después de una, o antes de la siguiente.
  if (options.afterMealMin) {
    const firstDay = new Date(slots[0])
    const startMin = firstDay.getHours() * 60 + firstDay.getMinutes()
    const spans = [
      ...mealsOf(state.availability.fixedBlocks ?? [])
        .filter((block) => block.days.includes(firstDay.getDay()))
        .map((block) => ({ start: block.startMin, end: block.endMin })),
      ...state.tasks
        .filter((other) => other.scheduledAt && MEAL_TITLE.test(other.title) && startOfDay(new Date(other.scheduledAt)).getTime() === startOfDay(firstDay).getTime())
        .map((other) => {
          const at = new Date(other.scheduledAt as string)
          const start = at.getHours() * 60 + at.getMinutes()
          return { start, end: start + other.durationMin }
        }),
    ]
    const before = spans.filter((span) => span.end <= startMin).sort((a, b) => b.end - a.end)[0]
    const after = spans.filter((span) => span.start >= startMin + durationMin).sort((a, b) => a.start - b.start)[0]
    if (before && startMin - before.end >= options.afterMealMin) reasons.push(`${options.afterMealMin / 60} h después de comer`)
    else if (after) reasons.push('termina antes de tu comida, así no entrenas con el estómago lleno')
  }
  const afternoon = best >= 15 * 60 && best <= 20 * 60
  if (sport && afternoon && ideal !== null && Math.abs(best - ideal) <= 90) reasons.push('por la tarde el cuerpo rinde más')
  if (same && slots.length > 1) reasons.push('a la misma hora para que se vuelva rutina')
  reasons.push('no choca con nada de tu agenda')
  return { title: base.title, category, durationMin, slots, timeMin: same ? best : null, why: reasons.length > 1 ? `${reasons.slice(0, -1).join(', ')} y ${reasons[reasons.length - 1]}` : reasons.join('') }
}
