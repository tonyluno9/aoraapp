import type { Goal, Task } from './types'
import { addDays, dayKey, startOfDay, toDate } from './dates'
import { analyzePhrase, hasKnownDuration } from './parser'
import { findPresenceClash, planCaptured, type PlanContext } from './scheduler'
import { uid } from './id'
import { presetSession } from './presets'
import { bedtimeBufferMin, bedtimeOfNight } from './science'
import { catalogSession } from './presetCatalog'

/**
 * Metas que avanzan solas (docs/17 §3.3), como los planes de Muse pero sobre el calendario:
 * cada semana AORA cuenta cuántas sesiones van (hechas y agendadas), y las que faltan las acomoda
 * en tus huecos sin chocar con nada ni con tu sueño. Las que no se hicieron no cuentan: la
 * siguiente vez se vuelven a acomodar (así se ajusta cuando fallas). Un proyecto con fecha y
 * tiempo total sube el ritmo si se atrasa.
 */

/** Lunes 00:00 de la semana de `now` (las semanas de AORA empiezan en lunes). */
export function weekStart(now: Date): Date {
  const day = startOfDay(now)
  const offset = (day.getDay() + 6) % 7
  return addDays(day, -offset)
}

const inRange = (task: Task, from: Date, to: Date) => {
  if (!task.scheduledAt) return false
  const at = toDate(task.scheduledAt).getTime()
  return at >= from.getTime() && at < to.getTime()
}

/** Las sesiones de una meta (hechas, agendadas o que se pasaron). */
export function goalSessions(goal: Pick<Goal, 'id'>, tasks: Task[]): Task[] {
  return tasks.filter((task) => task.goalId === goal.id)
}

function daysUntil(deadline: string, from: Date): number {
  return Math.round((startOfDay(toDate(`${deadline}T12:00:00`)).getTime() - startOfDay(from).getTime()) / 86_400_000)
}

/** Cuántas sesiones le tocan a esta semana. En un proyecto con tiempo total, sube si va atrasado. */
export function weeklyTarget(goal: Goal, tasks: Task[], now: Date, week: Date = weekStart(now)): number {
  if (goal.status !== 'activa') return 0
  if (goal.kind === 'habito') return goal.perWeek
  if (goal.deadline && daysUntil(goal.deadline, week) < 0) return 0
  if (!goal.totalMin) return goal.perWeek
  const doneBefore = goalSessions(goal, tasks)
    .filter((task) => task.status === 'completada' && task.scheduledAt && toDate(task.scheduledAt).getTime() < week.getTime())
    .reduce((sum, task) => sum + task.durationMin, 0)
  const remaining = goal.totalMin - doneBefore
  if (remaining <= 0) return 0
  const weeksLeft = goal.deadline ? Math.max(1, Math.ceil((daysUntil(goal.deadline, week) + 1) / 7)) : 4
  return Math.min(14, Math.max(goal.perWeek, Math.ceil(remaining / goal.sessionMin / weeksLeft)))
}

export interface GoalProgress {
  done: number
  planned: number
  missed: number
  target: number
  /** Proyecto con tiempo total: minutos hechos en total. */
  doneMin: number
  daysLeft: number | null
  /** "Esta semana: 1 de 3 · faltan 12 días". */
  line: string
  /** Ya no hay nada que hacer: tiempo total cubierto o pasó la fecha. */
  finished: boolean
}

export function goalProgress(goal: Goal, tasks: Task[], now: Date): GoalProgress {
  const start = weekStart(now)
  const end = addDays(start, 7)
  const sessions = goalSessions(goal, tasks)
  const week = sessions.filter((task) => inRange(task, start, end))
  const done = week.filter((task) => task.status === 'completada').length
  const planned = week.filter((task) => task.status !== 'completada' && toDate(task.scheduledAt as string).getTime() >= now.getTime()).length
  const missed = week.length - done - planned
  const target = weeklyTarget(goal, tasks, now)
  const doneMin = sessions.filter((task) => task.status === 'completada').reduce((sum, task) => sum + task.durationMin, 0)
  const daysLeft = goal.deadline ? daysUntil(goal.deadline, now) : null
  const finished = Boolean((goal.totalMin && doneMin >= goal.totalMin) || (daysLeft !== null && daysLeft < 0))
  const hours = (minutes: number) => (minutes % 60 ? `${Math.round(minutes / 6) / 10} h` : `${minutes / 60} h`)
  const parts = [
    goal.totalMin ? `Llevas ${hours(doneMin)} de ${hours(goal.totalMin)}` : `Esta semana: ${done} de ${target}`,
    planned > 0 ? `${planned} ${planned === 1 ? 'agendada' : 'agendadas'}` : null,
    daysLeft !== null && daysLeft >= 0 ? (daysLeft === 0 ? 'es hoy' : `faltan ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'}`) : null,
    missed > 0 ? `${missed} sin hacer (las vuelvo a acomodar)` : null,
  ]
  return { done, planned, missed, target, doneMin, daysLeft, finished, line: parts.filter(Boolean).join(' · ') }
}

/** Reparte `count` días entre los candidatos, lo más separados posible ("lu, mi, vi"). */
function spread<T>(items: T[], count: number): T[] {
  if (count >= items.length) return items
  if (count <= 0) return []
  return Array.from({ length: count }, (_, index) => items[Math.min(items.length - 1, Math.round((index * items.length) / count + items.length / count / 2 - 0.5))])
}

export interface GoalPlan {
  tasks: Task[]
  /** Por meta: cuántas se agendaron y cuántas no cupieron. */
  perGoal: Array<{ goalId: string; title: string; placed: number; unplaced: number }>
}

/**
 * Las sesiones que faltan esta semana (y la siguiente, si hoy es fin de semana), ya acomodadas.
 * No toca el store: devuelve las tareas nuevas para agregarlas.
 */
export function planGoalSessions(goals: Goal[], tasks: Task[], ctx: Omit<PlanContext, 'from'>, now: Date): GoalPlan {
  const result: GoalPlan = { tasks: [], perGoal: [] }
  let existing = [...tasks]
  const lateInDay = now.getHours() >= 20
  for (const goal of goals) {
    if (goal.status !== 'activa') continue
    let placed = 0
    let unplaced = 0
    const weeks = [weekStart(now)]
    // El fin de semana ya se acomoda la que viene.
    if (now.getDay() === 6 || now.getDay() === 0) weeks.push(addDays(weekStart(now), 7))
    for (const week of weeks) {
      const end = addDays(week, 7)
      const sessions = goalSessions(goal, existing).filter((task) => inRange(task, week, end))
      const counted = sessions.filter((task) => task.status === 'completada' || toDate(task.scheduledAt as string).getTime() >= now.getTime()).length
      const need = weeklyTarget(goal, existing, now, week) - counted
      if (need <= 0) continue
      const busyDays = new Set(sessions.map((task) => dayKey(task.scheduledAt as string)))
      const first = week.getTime() > now.getTime() ? week : lateInDay ? addDays(startOfDay(now), 1) : startOfDay(now)
      const candidates: Date[] = []
      for (let day = startOfDay(first); day.getTime() < end.getTime(); day = addDays(day, 1)) {
        if (goal.deadline && dayKey(day) > goal.deadline) break
        if (busyDays.has(dayKey(day))) continue
        candidates.push(day)
      }
      const preferred = goal.days?.length ? candidates.filter((day) => goal.days?.includes(day.getDay())) : candidates
      // Primero los días que prefiere (el largo el sábado); si no alcanzan, se completan con
      // otros días repartidos (antes, si faltaba uno, se ignoraban todos los preferidos).
      const others = candidates.filter((day) => !preferred.includes(day))
      const picks =
        preferred.length >= need
          ? spread(preferred, need)
          : [...preferred, ...spread(others, Math.min(need - preferred.length, others.length))].sort((a, b) => a.getTime() - b.getTime())
      if (!picks.length) {
        unplaced += need
        continue
      }
      // Un preset alterna sesiones (Torso, Pierna, Torso…) y deja su detalle en la descripción.
      const done = goalSessions(goal, existing).length
      const fresh: Task[] = picks.map((day, index) => {
        const endOfDay = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59)
        const session: { title: string; notes: string; durationMin?: number } | null = presetSession(goal, done + index) ?? catalogSession(goal, done + index)
        return {
          id: uid('task'),
          title: session?.title ?? goal.sessionTitle,
          ...(session ? { notes: session.notes } : {}),
          category: goal.category,
          priority: 'media',
          status: 'pendiente',
          durationMin: session?.durationMin ?? goal.sessionMin,
          scheduledAt: null,
          // Que no se pase al día siguiente (ni de la fecha de la meta).
          deadline: endOfDay.toISOString(),
          locked: false,
          source: 'manual',
          goalId: goal.id,
          ...(goal.placeId ? { placeId: goal.placeId } : {}),
        }
      })
      // A la hora que prefiere (la que recomendó Aura), si ese día cabe; si no, el primer hueco.
      const exact = new Map<string, string>()
      if (goal.preferredMin !== undefined) {
        fresh.forEach((task, index) => {
          const day = picks[index]
          const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor((goal.preferredMin as number) / 60), (goal.preferredMin as number) % 60)
          if (at.getTime() <= now.getTime()) return
          // La hora que dijo la persona se respeta fuera de su horario libre (sin encimarse con nada).
          const availability = goal.fixedTime ? { ...ctx.availability, days: [0, 1, 2, 3, 4, 5, 6], startMin: 0, endMin: 24 * 60 } : ctx.availability
          const busy = [...existing, ...fresh.filter((other) => exact.has(other.id)).map((other) => ({ ...other, scheduledAt: exact.get(other.id) as string }))]
          const fits = (when: Date) =>
            when.getTime() > now.getTime() &&
            !findPresenceClash({ scheduledAt: when.toISOString(), durationMin: task.durationMin, attendance: task.attendance }, busy, availability)
          if (fits(at)) {
            exact.set(task.id, at.toISOString())
            return
          }
          // Si a esa hora no cabe, lo más cerca de ella ese mismo día (no a primera hora).
          if (goal.fixedTime) return
          for (const delta of [30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180, -180]) {
            const near = new Date(at.getTime() + delta * 60_000)
            if (near.getDate() !== at.getDate()) continue
            // Sin pasarse de la hora de terminar antes de dormir (docs/18).
            const endMin = near.getHours() * 60 + near.getMinutes() + task.durationMin
            if (ctx.profile && endMin > bedtimeOfNight(ctx.profile.bedtimeMin) - bedtimeBufferMin(task)) continue
            if (fits(near)) {
              exact.set(task.id, near.toISOString())
              return
            }
          }
        })
      }
      const plan = planCaptured(
        fresh.filter((task) => !exact.has(task.id)).map((task) => ({ task, preferredDay: picks[fresh.indexOf(task)].toISOString() })),
        [...existing, ...fresh.filter((task) => exact.has(task.id)).map((task) => ({ ...task, scheduledAt: exact.get(task.id) as string, status: 'programada' as const }))],
        { ...ctx, from: now },
      )
      for (const task of fresh) {
        const at = exact.get(task.id) ?? plan.placements.find((entry) => entry.taskId === task.id)?.scheduledAt
        if (!at) {
          unplaced += 1
          continue
        }
        const placedTask: Task = { ...task, scheduledAt: at, status: 'programada' }
        result.tasks.push(placedTask)
        existing = [...existing, placedTask]
        placed += 1
      }
      unplaced += Math.max(0, need - picks.length)
    }
    if (placed || unplaced) result.perGoal.push({ goalId: goal.id, title: goal.title, placed, unplaced })
  }
  return result
}

// ── Crear una meta de lo que se dice ────────────────────────────────────────

const NUMBER: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7 }
const WEEKDAY: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 }
const SPORT = /\b(?:gym|gimnasio|correr|nadar|natacion|entrenar|entreno|yoga|pesas|bici|ciclismo|futbol|box|crossfit|pilates|caminar)\b/
const PROJECT_VERB = /^(?:aprobar|terminar|acabar|entregar|preparar(?:me)?|presentar|lograr|pasar|sacar|estudiar para|aprender|bajar|ahorrar|juntar|escribir|leer)\b/

function fold(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[¿?¡!.;:"]/g, ' ').replace(/\s+/g, ' ').trim()
}

const num = (word: string) => (/^\d+$/.test(word) ? Number(word) : (NUMBER[word] ?? NaN))

/**
 * "Quiero ir al gym 3 veces por semana", "mi meta es leer 20 minutos diario", "quiero aprobar
 * cálculo para el 12 de diciembre, unas 10 horas en total". null si no se entiende qué meta es.
 */
export function parseGoal(text: string, now: Date = new Date()): Omit<Goal, 'id' | 'createdAt'> | null {
  let rest = fold(text)
    .replace(/^(?:(?:oye|aura|bueno|porfa|por favor)\s+)*/, '')
    .replace(/^(?:nueva meta|meta|mi meta es|mi objetivo es|tengo (?:la|como) meta|ponme (?:como |una )?meta|quiero lograr|me propongo|quiero|voy a)\s*(?:de\s+|que\s+)?/, '')
  let perWeek: number | null = null
  let days: number[] | undefined
  let sessionMin: number | null = null
  let totalMin: number | undefined

  const freq = /\b(\d+|una|dos|tres|cuatro|cinco|seis|siete)\s+(?:veces|dias)\s+(?:a la|por|cada|en la|a|x|de la)\s+semana\b/.exec(rest)
  if (freq) {
    perWeek = num(freq[1])
    rest = rest.replace(freq[0], ' ')
  } else if (/\b(?:todos los dias|diario|diariamente|cada dia)\b/.test(rest)) {
    perWeek = 7
    rest = rest.replace(/\b(?:todos los dias|diario|diariamente|cada dia)\b/, ' ')
  } else if (/\bentre semana\b/.test(rest)) {
    perWeek = 5
    days = [1, 2, 3, 4, 5]
    rest = rest.replace(/\bentre semana\b/, ' ')
  }
  const named = [...rest.matchAll(/\b(?:los\s+)?(lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)\b/g)]
  if (named.length >= 2 || (named.length === 1 && /\blos\s+/.test(named[0][0]))) {
    days = Array.from(new Set(named.map((match) => WEEKDAY[match[1].replace(/s$/, '')] ?? WEEKDAY[match[1]])))
    perWeek = perWeek ?? days.length
    for (const match of named) rest = rest.replace(match[0], ' ')
    rest = rest.replace(/\s+y\s+(?=\s|$)/g, ' ')
  }
  const total = /\b(?:unas?\s+)?(\d+(?:[.,]\d+)?|una|dos|tres|cuatro|cinco|seis|siete|ocho|diez)\s+(horas?|hrs?)\s+(?:en total|de estudio en total|en todo)\b/.exec(rest)
  if (total) {
    const value = total[1] === 'ocho' ? 8 : total[1] === 'diez' ? 10 : num(total[1].replace(',', '.')) || Number(total[1].replace(',', '.'))
    if (Number.isFinite(value)) totalMin = Math.round(value * 60)
    rest = rest.replace(total[0], ' ')
  }
  const each = /\b(?:de\s+|por\s+|unos?\s+|cada vez\s+)?(\d+(?:[.,]\d+)?|media|una|un|dos|tres)\s+(horas?|hrs?|minutos?|mins?)\b/.exec(rest)
  if (each) {
    const value = each[1] === 'media' ? 0.5 : num(each[1]) || Number(each[1].replace(',', '.'))
    if (Number.isFinite(value)) sessionMin = /^h/.test(each[2]) ? Math.round(value * 60) : Math.round(value)
    rest = rest.replace(each[0], ' ')
  }
  // La fecha ("para el 12 de diciembre", "antes del viernes") la entiende el intérprete de siempre.
  const analysis = analyzePhrase(rest, now).tasks[0]
  const deadline = analysis?.deadline ? dayKey(analysis.deadline) : undefined
  let title = (analysis?.title ?? rest)
    .replace(/\b(?:para el|antes del|antes de|para|hasta el)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!title || title.length < 3) return null
  // Se trabajó sin acentos: cada palabra regresa como se dijo ("calculo" → "cálculo").
  const original = new Map(text.split(/[\s,.;:¿?¡!]+/).filter(Boolean).map((word) => [fold(word), word.toLowerCase()] as const))
  title = title
    .split(' ')
    .map((word) => original.get(fold(word)) ?? word)
    .join(' ')
  title = title.charAt(0).toLocaleUpperCase('es-MX') + title.slice(1)
  const folded = fold(title)
  const kind: Goal['kind'] = deadline || totalMin || (PROJECT_VERB.test(folded) && perWeek === null) ? 'proyecto' : 'habito'
  const category = SPORT.test(folded) ? 'deporte' : (analysis?.category ?? 'personal')
  // Sin decir cuánto: lo que el intérprete ya conoce (leer, tesis…) o una hora.
  const minutes = sessionMin ?? (analysis?.durationMin && analysis.durationMin <= 180 && hasKnownDuration(folded) ? analysis.durationMin : 60)
  // La sesión de un proyecto se llama por lo que se hace ("Aprobar cálculo" → "Estudiar: aprobar cálculo").
  const sessionTitle = kind === 'proyecto' && /^(?:aprobar|pasar|sacar|prepararme|preparar)\b/.test(folded) ? `Estudiar: ${title.charAt(0).toLowerCase()}${title.slice(1)}` : title
  return {
    title,
    sessionTitle,
    category,
    kind,
    perWeek: Math.min(14, Math.max(1, perWeek ?? 3)),
    sessionMin: Math.min(240, Math.max(10, minutes)),
    ...(totalMin ? { totalMin } : {}),
    ...(deadline ? { deadline } : {}),
    ...(days?.length ? { days } : {}),
    status: 'activa',
  }
}

/** "Gimnasio, 3 veces por semana de 1 h" / "Aprobar cálculo: 10 h antes del 12/12". */
export function describeGoal(goal: Pick<Goal, 'title' | 'kind' | 'perWeek' | 'sessionMin' | 'totalMin' | 'deadline'>): string {
  const minutes = goal.sessionMin % 60 ? `${goal.sessionMin} min` : `${goal.sessionMin / 60} h`
  const rhythm = goal.perWeek === 7 ? `diario, ${minutes}` : `${goal.perWeek} ${goal.perWeek === 1 ? 'vez' : 'veces'} por semana, ${minutes}`
  const date = goal.deadline ? toDate(`${goal.deadline}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long' }) : null
  const total = goal.totalMin ? `${Math.round(goal.totalMin / 6) / 10} h en total` : null
  return [goal.title, [rhythm, total, date ? `antes del ${date}` : null].filter(Boolean).join(', ')].join(': ')
}

/** Para Aura: "Meta: Gimnasio (3 veces por semana, 60 min) · Esta semana: 1 de 3". */
export function goalLines(goals: Goal[] | undefined, tasks: Task[], now: Date): string[] {
  return (goals ?? [])
    .filter((goal) => goal.status === 'activa')
    .slice(0, 8)
    .map((goal) => `Meta: ${describeGoal(goal)} · ${goalProgress(goal, tasks, now).line}`)
}
