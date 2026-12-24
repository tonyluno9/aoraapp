import { useAppStore, visibleTasks } from '@/store/useAppStore'
import type { Category, Goal, MemoryKind, Place, PlaceKind, Priority, RecurrenceRule, Task, TransportModeId } from '../types'
import { CATEGORIES, PRIORITIES } from '../types'
import type { NudgeLevel } from '../types'
import type { ParsedTask } from '../parser'
import { analyzePhrase } from '../parser'
import { addDays, atMinutes, dayKey, formatDuration, minutesOfDay, minutesToClock, startOfDay, toDate } from '../dates'
import { uid } from '../id'
import { applyDayChange, findSlot, moveDayTasks, tidyDay } from '../dayChange'
import { createGoal, removeGoal, setGoalStatus } from '../goalEngine'
import { recommendSlots } from '../recommend'
import { findTimeClash } from '../scheduler'
import { scienceWarning } from '../science'
import { applyMemoryChanges } from '../memory'
import { planParsed, savePlanned } from '../planParsed'
import { detachFromSeries, repeats, ruleOf, seriesIds, templateOf } from '../recurrence'
import { needsTripMode, placeForActivity, saveTripMode } from '../trips'
import { foldSpeech } from '../voice/commands'
import { DAY_NAMES, dayLines, taskLine, type Handles } from './agentState'

/**
 * Las herramientas de Aura (docs/20 §4). El modelo solo pide; aquí se valida cada dato y se hace
 * con las mismas funciones que usa el resto de la app. Un dato malo regresa como error en español
 * para que lo corrija; nunca se adivina.
 */

type Input = Record<string, unknown>

/** Error que lee el modelo (no la persona). */
export class ToolError extends Error {}

export interface ToolContext {
  handles: Handles
  now: Date
  /** Lo que la persona dijo por voz o escribió. */
  source: 'voz' | 'texto'
  /** Dónde se ve lo que se hizo ("Ver"). */
  link?: string
  /** Pidió abrir una pantalla. */
  open?: string
  /** Abre el mapa para elegir la dirección de un lugar (lo pone la pantalla). */
  pickPlace?: (placeId: string, query: string) => void
}

// ── Leer datos ───────────────────────────────────────────────────────────────

const text = (value: unknown, max = 200): string | undefined => {
  if (typeof value !== 'string') return undefined
  const clean = value.replace(/\s+/g, ' ').trim()
  return clean ? clean.slice(0, max) : undefined
}

const need = (value: string | undefined, name: string): string => {
  if (!value) throw new ToolError(`Falta ${name}.`)
  return value
}

function date(value: unknown, name = 'fecha'): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  const match = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim()) : null
  const parsed = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null
  if (!match || !parsed || dayKey(parsed) !== match[0]) throw new ToolError(`${name} debe ser una fecha AAAA-MM-DD que exista.`)
  return match[0]
}

function time(value: unknown, name = 'hora'): number | undefined {
  if (value === undefined || value === null || value === '') return undefined
  const match = typeof value === 'string' ? /^(\d{1,2}):(\d{2})$/.exec(value.trim()) : null
  const minutes = match ? Number(match[1]) * 60 + Number(match[2]) : Number.NaN
  if (!match || Number(match[2]) > 59 || !(minutes >= 0 && minutes <= 1440)) throw new ToolError(`${name} debe ser HH:MM de 24 horas.`)
  return minutes
}

function integer(value: unknown, name: string, min: number, max: number): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new ToolError(`${name} debe ser un número de ${min} a ${max}.`)
  return Math.round(value)
}

function option<T extends string>(value: unknown, options: readonly T[], name: string): T | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (!options.includes(value as T)) throw new ToolError(`${name} debe ser: ${options.join(', ')}.`)
  return value as T
}

function days(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || !value.length) return undefined
  const out = value.map((item) => DAY_NAMES.indexOf(foldSpeech(String(item))))
  if (out.some((day) => day < 0)) throw new ToolError('Los días van por su nombre: lunes, martes…')
  return Array.from(new Set(out)).sort((a, b) => a - b)
}

const list = (value: unknown, name: string, max = 30): Input[] => {
  if (!Array.isArray(value) || !value.length) throw new ToolError(`Falta ${name}.`)
  if (value.length > max) throw new ToolError(`Son demasiadas a la vez (máximo ${max}).`)
  return value.map((item) => (item && typeof item === 'object' ? (item as Input) : {}))
}

const PARTS = ['manana', 'tarde', 'noche'] as const
const KINDS: PlaceKind[] = ['casa', 'escuela', 'trabajo', 'gimnasio', 'tienda', 'otro']
const MODES: TransportModeId[] = ['coche', 'moto', 'transporte', 'bici', 'pie']

function rule(value: unknown, anchor: string | undefined): RecurrenceRule | undefined {
  if (!value || typeof value !== 'object') return undefined
  const input = value as Input
  const every = option(input.cada, ['dia', 'semana', 'mes'] as const, 'cada')
  if (!every) throw new ToolError('repetir necesita cada: dia, semana o mes.')
  const until = date(input.hasta, 'hasta')
  if (until && anchor && until < anchor) throw new ToolError('hasta no puede ser antes del primer día.')
  const chosen = days(input.dias)
  return {
    freq: every === 'dia' ? 'diaria' : every === 'semana' ? 'semanal' : 'mensual',
    ...(chosen && every !== 'mes' ? { days: chosen } : {}),
    ...(until ? { until: new Date(`${until}T23:59:00`).toISOString() } : {}),
  }
}

/** El primer día que cumple la regla desde `from`: "cada martes" dicho en viernes empieza el martes. */
function firstDay(repeat: RecurrenceRule, from: string): string {
  if (!repeat.days?.length) return from
  let day = toDate(`${from}T12:00:00`)
  for (let index = 0; index < 7 && !repeat.days.includes(day.getDay()); index += 1) day = addDays(day, 1)
  return dayKey(day)
}

function taskOf(handle: unknown, ctx: ToolContext): Task {
  const id = typeof handle === 'string' ? ctx.handles.id(handle) : undefined
  const task = id ? useAppStore.getState().tasks.find((item) => item.id === id) : undefined
  if (!task) throw new ToolError(`No existe la tarea ${String(handle)}. Usa un id de <agenda> o buscar_tareas.`)
  return task
}

function goalOf(handle: unknown, ctx: ToolContext): Goal {
  const id = typeof handle === 'string' ? ctx.handles.id(handle) : undefined
  const goal = (useAppStore.getState().profile.goals ?? []).find((item) => item.id === id)
  if (!goal) throw new ToolError(`No existe la meta ${String(handle)}. Usa un id de METAS.`)
  return goal
}

function findPlace(name: string): Place | undefined {
  const { places } = useAppStore.getState()
  const folded = foldSpeech(name)
  return places.find((place) => [place.name, ...(place.aliases ?? [])].some((item) => foldSpeech(item) === folded)) ?? placeForActivity(name, places)
}

const placeFor = (value: unknown): Place | undefined => {
  const name = text(value, 60)
  if (!name) return undefined
  const place = findPlace(name)
  if (!place) throw new ToolError(`No hay un lugar guardado «${name}». Agrégalo con guardar_lugar o deja lugar vacío.`)
  return place
}

const isFixed = (task: Task) => task.locked || Boolean(task.externalOrigin)

/** Cómo quedó una tarea, con lo que conviene que el modelo sepa. */
function outcome(task: Task, ctx: ToolContext): string {
  const state = useAppStore.getState()
  const notes: string[] = []
  if (task.scheduledAt) {
    const own = new Set(seriesIds(state.tasks, task.id))
    const others = visibleTasks(state.tasks, state.integrations).filter((item) => !own.has(item.id) && item.status !== 'completada')
    const clash = findTimeClash(task.scheduledAt, task.durationMin, others, state.availability)
    if (clash) notes.push(`OJO: ${clash}`)
    const warning = scienceWarning({ ...task, scheduledAt: task.scheduledAt }, state.profile.bedtimeMin)
    if (warning) notes.push(`OJO: ${warning}`)
    if (toDate(task.scheduledAt).getTime() < ctx.now.getTime() - 15 * 60000) notes.push('OJO: esa hora ya pasó')
  } else notes.push('quedó en pendientes, sin hora')
  const place = state.places.find((item) => item.id === task.placeId)
  if (needsTripMode(place)) notes.push(`no se sabe en qué va a «${place.name}»; si importa, pregúntale y guárdalo con guardar_lugar`)
  return `${taskLine(task, state, ctx.handles, true)}${notes.length ? ` · ${notes.join(' · ')}` : ''}`
}

const dayLink = (task: Task | undefined) => (task?.scheduledAt ? `/dia/${dayKey(task.scheduledAt)}` : task ? '/pendientes' : undefined)

/** Las repeticiones nuevas aparecen ya, para que lo siguiente las tome en cuenta. */
const expand = () => useAppStore.getState().expandRecurrences(28)

// ── Herramientas ─────────────────────────────────────────────────────────────

function createTasks(input: Input, ctx: ToolContext): string {
  const today = dayKey(ctx.now)
  const items = list(input.tareas, 'tareas')
  // Primero se lee todo: si algo está mal, no se crea nada a medias.
  const prepared = items.map((item) => {
    const title = need(text(item.titulo), 'titulo')
    const guess = analyzePhrase(title, ctx.now).tasks[0]
    const at = time(item.hora)
    const part = option(item.parte_del_dia, PARTS, 'parte_del_dia')
    const deadline = date(item.vence, 'vence')
    let day = date(item.fecha)
    const repeat = rule(item.repetir, day)
    if (at !== undefined && !day) {
      // "A las 6" sin día: hoy si todavía no pasa; si no, mañana.
      day = at > minutesOfDay(ctx.now) ? today : dayKey(addDays(startOfDay(ctx.now), 1))
    }
    if (repeat) day = firstDay(repeat, day ?? today)
    const duration = integer(item.duracion_min, 'duracion_min', 5, 1440)
    const place = placeFor(item.lugar) ?? placeForActivity(title, useAppStore.getState().places)
    const parsed: ParsedTask = {
      id: uid('task'),
      title,
      category: option(item.categoria, CATEGORIES as readonly Category[], 'categoria') ?? guess?.category ?? 'personal',
      priority: option(item.prioridad, PRIORITIES as readonly Priority[], 'prioridad') ?? guess?.priority ?? 'media',
      durationMin: duration ?? guess?.durationMin ?? 30,
      scheduledAt: at !== undefined && day ? atMinutes(toDate(`${day}T00:00:00`), at).toISOString() : null,
      deadline: deadline ? new Date(`${deadline}T23:59:00`).toISOString() : null,
      preferredDay: at === undefined && day ? new Date(`${day}T00:00:00`).toISOString() : null,
      // Con duración dicha, no se cambia por lo aprendido de otras veces.
      raw: duration ? `${title} ${duration} minutos` : title,
      ...(place ? { placeId: place.id } : {}),
      ...(repeat ? { recurrenceRule: repeat } : {}),
      ...(text(item.notas, 600) ? { notes: text(item.notas, 600) } : {}),
      ...(integer(item.aviso_min, 'aviso_min', 0, 10_080) !== undefined ? { reminderMin: integer(item.aviso_min, 'aviso_min', 0, 10_080) } : {}),
      ...(guess?.attendance === 'desatendida' ? { attendance: guess.attendance, setupMin: guess.setupMin, teardownMin: guess.teardownMin, resourceId: guess.resourceId } : {}),
    }
    return { parsed, part, unscheduled: item.sin_hora === true }
  })

  const created: Task[] = []
  // Lo que ya tiene hora ocupa su lugar antes de buscarle hueco a lo demás.
  const ordered = [...prepared].sort((a, b) => Number(!a.parsed.scheduledAt) - Number(!b.parsed.scheduledAt))
  const flexible: ParsedTask[] = []
  for (const { parsed, part, unscheduled } of ordered) {
    if (unscheduled) {
      created.push(...savePlanned([{ ...parsed, scheduledAt: null, explanation: '' }], ctx.source))
    } else if (parsed.scheduledAt || part) {
      const state = useAppStore.getState()
      const scheduledAt =
        parsed.scheduledAt ??
        findSlot(
          { ...parsed, status: 'pendiente', locked: false, source: ctx.source },
          parsed.preferredDay ? toDate(parsed.preferredDay) : startOfDay(ctx.now),
          state,
          { part, prefer: null, now: ctx.now },
        ).toISOString()
      created.push(...savePlanned(planParsed([{ ...parsed, scheduledAt, preferredDay: null }], { source: ctx.source, now: ctx.now }), ctx.source))
    } else flexible.push(parsed)
  }
  if (flexible.length) created.push(...savePlanned(planParsed(flexible, { source: ctx.source, now: ctx.now }), ctx.source))
  expand()
  ctx.link ??= dayLink(created[0])
  return `Creadas:\n${created.map((task) => outcome(task, ctx)).join('\n')}`
}

function changeTasks(input: Input, ctx: ToolContext): string {
  const changes = list(input.cambios, 'cambios')
  // Igual que al crear: se valida todo antes de tocar nada.
  const prepared = changes.map((change) => {
    const task = taskOf(change.id, ctx)
    const day = date(change.fecha)
    const at = time(change.hora)
    const part = option(change.parte_del_dia, PARTS, 'parte_del_dia')
    const moves = day !== undefined || at !== undefined || part !== undefined || change.a_pendientes === true
    if (moves && isFixed(task)) throw new ToolError(`«${task.title}» viene de un calendario conectado o está fija: no se puede mover.`)
    const title = text(change.titulo)
    const duration = integer(change.duracion_min, 'duracion_min', 5, 1440)
    const category = option(change.categoria, CATEGORIES as readonly Category[], 'categoria')
    const priority = option(change.prioridad, PRIORITIES as readonly Priority[], 'prioridad')
    const deadline = date(change.vence, 'vence')
    const notes = text(change.notas, 600)
    const reminder = integer(change.aviso_min, 'aviso_min', 0, 10_080)
    const place = placeFor(change.lugar)
    const patch: Partial<Task> = {
      ...(title ? { title } : {}),
      ...(duration ? { durationMin: duration } : {}),
      ...(category ? { category } : {}),
      ...(priority ? { priority } : {}),
      ...(deadline ? { deadline: new Date(`${deadline}T23:59:00`).toISOString() } : {}),
      ...(notes ? { notes } : {}),
      ...(reminder !== undefined ? { reminderMin: reminder } : {}),
      ...(place ? { placeId: place.id } : {}),
    }
    const repeat = rule(change.repetir, day)
    const stops = change.dejar_de_repetir === true
    if (!moves && !repeat && !stops && !Object.keys(patch).length) throw new ToolError(`No dijiste qué cambiar de ${String(change.id)}.`)
    const scope = option(change.alcance, ['este_dia', 'toda_la_serie'] as const, 'alcance')
    return { task, day, at, part, patch, repeat, stops, toPending: change.a_pendientes === true, whole: repeats(task) && (scope === 'toda_la_serie' || stops || Boolean(repeat)) }
  })

  const touched: string[] = []
  for (const item of prepared) {
    const store = useAppStore.getState()
    // La serie se cambia desde su plantilla; un solo día, desde esa tarea.
    const current = store.tasks.find((task) => task.id === item.task.id) ?? item.task
    const target = item.whole ? (templateOf(store.tasks, current) ?? current) : current
    const base = target.scheduledAt ? toDate(target.scheduledAt) : null
    let scheduledAt: string | null | undefined
    if (item.toPending) scheduledAt = null
    else if (item.day !== undefined || item.at !== undefined || item.part !== undefined) {
      const day = item.day ? toDate(`${item.day}T00:00:00`) : startOfDay(base ?? ctx.now)
      scheduledAt =
        item.at !== undefined
          ? atMinutes(day, item.at).toISOString()
          : findSlot({ ...target, ...item.patch }, day, store, {
              part: item.part,
              prefer: item.part ? null : base ? minutesOfDay(base) : null,
              now: ctx.now,
            }).toISOString()
    }
    const patch: Partial<Task> = { ...item.patch }
    if (scheduledAt !== undefined) Object.assign(patch, { scheduledAt, status: scheduledAt ? 'programada' : 'pendiente' })
    if (item.stops) Object.assign(patch, { recurrence: null, recurrenceRule: undefined })
    else if (item.repeat) Object.assign(patch, { recurrence: null, recurrenceRule: item.repeat })
    else if (item.whole) {
      // Con la regla en el cambio, las repeticiones que faltan se vuelven a crear como la plantilla.
      const own = ruleOf(target)
      if (own) {
        // "El bazar ahora es los miércoles": si la serie era de un solo día, el día nuevo manda.
        const moved = scheduledAt && item.day && own.freq === 'semanal' && (own.days?.length ?? 1) === 1
        Object.assign(patch, { recurrence: null, recurrenceRule: moved ? { ...own, days: [toDate(scheduledAt as string).getDay()] } : own })
      }
    } else if (repeats(target)) {
      // Cualquier cambio a un solo día lo saca de la serie, para que los demás no lo hereden.
      useAppStore.setState((state) => ({ tasks: detachFromSeries(state.tasks, target.id) }))
    }
    useAppStore.getState().updateTask(target.id, patch)
    touched.push(target.id)
    expand()
  }
  const after = useAppStore.getState().tasks
  const tasks = touched.map((id) => after.find((task) => task.id === id)).filter((task): task is Task => Boolean(task))
  ctx.link ??= dayLink(tasks[0])
  return `Cambiadas:\n${tasks.map((task) => outcome(task, ctx)).join('\n')}`
}

function deleteTasks(input: Input, ctx: ToolContext): string {
  const { ids, titles } = deletion(input, ctx)
  const store = useAppStore.getState()
  store.removeTasks(ids)
  return `Borradas ${ids.length}: ${titles.join(', ')}.`
}

/** Qué se borraría, para hacerlo o para preguntar antes. */
function deletion(input: Input, ctx: ToolContext): { ids: string[]; titles: string[] } {
  if (!Array.isArray(input.ids) || !input.ids.length) throw new ToolError('Falta ids.')
  const whole = option(input.alcance, ['este_dia', 'toda_la_serie'] as const, 'alcance') === 'toda_la_serie'
  const { tasks } = useAppStore.getState()
  const picked = input.ids.map((id) => taskOf(id, ctx))
  const external = picked.find((task) => task.externalOrigin)
  if (external) throw new ToolError(`«${external.title}» viene de un calendario conectado: se borra allá.`)
  const ids = Array.from(new Set(picked.flatMap((task) => (whole ? seriesIds(tasks, task.id) : [task.id]))))
  return { ids, titles: Array.from(new Set(picked.map((task) => `«${task.title}»`))) }
}

function completeTasks(input: Input, ctx: ToolContext): string {
  if (!Array.isArray(input.ids) || !input.ids.length) throw new ToolError('Falta ids.')
  const done = input.hecha !== false
  const picked = input.ids.map((id) => taskOf(id, ctx))
  for (const task of picked) if ((task.status === 'completada') !== done) useAppStore.getState().toggleComplete(task.id)
  return `${done ? 'Hechas' : 'Otra vez pendientes'}: ${picked.map((task) => task.title).join(', ')}.`
}

const movedLines = (moved: Array<{ id: string; title: string; to: string | null }>, ctx: ToolContext) =>
  moved.map((item) => `${ctx.handles.of(item.id)} ${item.title} → ${item.to ? `${dayKey(item.to)} ${minutesToClock(minutesOfDay(item.to))}` : 'pendientes'}`).join('\n')

function rearrange(input: Input, ctx: ToolContext): string {
  const mode = option(input.modo, ['dia', 'mover_dia', 'pendientes'] as const, 'modo')
  if (mode === 'pendientes') {
    const before = useAppStore.getState().tasks
    const result = useAppStore.getState().scheduleAllPending()
    ctx.link ??= '/semana'
    if (!result.placements.length) return result.conflicts.length ? `No hubo hueco para ninguna (${result.conflicts.length}).` : 'No había pendientes que acomodar.'
    const moved = result.placements.map((item) => ({ id: item.taskId, title: before.find((task) => task.id === item.taskId)?.title ?? 'Tarea', to: item.scheduledAt }))
    return `Acomodadas:\n${movedLines(moved, ctx)}${result.conflicts.length ? `\nSin hueco: ${result.conflicts.length}` : ''}`
  }
  const day = need(date(input.fecha), 'fecha')
  if (mode === 'mover_dia') {
    const to = need(date(input.a_fecha, 'a_fecha'), 'a_fecha')
    const result = moveDayTasks(day, to, ctx.now)
    ctx.link ??= `/dia/${to}`
    return result.moved.length ? `Movidas:\n${movedLines(result.moved, ctx)}` : 'Ese día no tenía tareas que mover.'
  }
  if (mode !== 'dia') throw new ToolError('Falta modo.')
  const result = tidyDay(day, ctx.now)
  ctx.link ??= `/dia/${day}`
  return result.moved.length ? `Reacomodadas:\n${movedLines(result.moved, ctx)}` : 'Ese día ya estaba acomodado: nada se encima ni quedó atrás.'
}

function limitDay(input: Input, ctx: ToolContext): string {
  const day = need(date(input.fecha), 'fecha')
  const from = time(input.desde, 'desde')
  const until = time(input.hasta, 'hasta')
  if (input.libre !== true && from === undefined && until === undefined) throw new ToolError('Di si es libre, o desde o hasta qué hora puede.')
  if (from !== undefined && until !== undefined && until <= from) throw new ToolError('hasta debe ser después de desde.')
  const result = applyDayChange(
    [
      input.libre === true
        ? { kind: 'bloqueo-dia', date: day }
        : { kind: 'disponibilidad-dia', date: day, ...(from !== undefined ? { startMin: from } : {}), ...(until !== undefined ? { endMin: until } : {}) },
    ],
    ctx.now,
  )
  ctx.link ??= `/dia/${day}`
  return [
    'Listo.',
    result.moved.length ? `Movidas:\n${movedLines(result.moved, ctx)}` : 'No hubo que mover nada.',
    result.kept.length ? `No se movieron por ser fijas: ${result.kept.map((task) => task.title).join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

const MEAL_MINUTES: Record<string, number> = { Desayuno: 30, Colación: 15, Comida: 60, Cena: 45 }

function adjustRoutine(input: Input, ctx: ToolContext): string {
  const bed = time(input.dormir, 'dormir')
  const wake = time(input.despertar, 'despertar')
  const schedule = input.horario && typeof input.horario === 'object' ? (input.horario as Input) : null
  const start = schedule ? time(schedule.inicio, 'inicio') : undefined
  const end = schedule ? time(schedule.fin, 'fin') : undefined
  const open = schedule ? days(schedule.dias) : undefined
  const current = useAppStore.getState().availability
  if (schedule && (end ?? current.endMin) <= (start ?? current.startMin)) throw new ToolError('fin debe ser después de inicio.')
  const meals = Array.isArray(input.comidas)
    ? list(input.comidas, 'comidas', 6).map((meal) => {
        const label = need(option(meal.nombre, ['Desayuno', 'Colación', 'Comida', 'Cena'] as const, 'nombre'), 'nombre')
        const at = time(meal.hora)
        if (at === undefined) throw new ToolError('Falta la hora de la comida.')
        return { label, startMin: at, durationMin: integer(meal.duracion_min, 'duracion_min', 5, 240) ?? MEAL_MINUTES[label] }
      })
    : null
  const added = Array.isArray(input.agregar_bloques) && input.agregar_bloques.length
    ? list(input.agregar_bloques, 'agregar_bloques', 20).map((block) => {
        const startMin = time(block.inicio, 'inicio')
        const endMin = time(block.fin, 'fin')
        const on = days(block.dias)
        if (startMin === undefined || endMin === undefined || !on) throw new ToolError('Cada bloque necesita dias, inicio y fin.')
        if (endMin <= startMin) throw new ToolError('fin debe ser después de inicio (parte en dos lo que cruza la medianoche).')
        return { label: need(text(block.nombre, 60), 'nombre'), days: on, startMin, endMin }
      })
    : []
  const removed = Array.isArray(input.quitar_bloques)
    ? input.quitar_bloques.map((name) => {
        const matches = current.fixedBlocks.filter((block) => foldSpeech(block.label) === foldSpeech(String(name)))
        if (!matches.length) throw new ToolError(`No hay un bloque «${String(name)}» en su rutina.`)
        return matches
      }).flat()
    : []
  const nudges = option(input.avisos, ['apagado', 'poco', 'normal', 'mucho'] as const, 'avisos') as NudgeLevel | undefined

  const store = useAppStore.getState()
  const said: string[] = []
  if (bed !== undefined || wake !== undefined) {
    store.setProfile({ ...(bed !== undefined ? { bedtimeMin: bed % 1440 } : {}), ...(wake !== undefined ? { wakeMin: wake } : {}) })
    said.push('sueño')
  }
  if (start !== undefined || end !== undefined || open) {
    store.setAvailability({ ...(open ? { days: open } : {}), ...(start !== undefined ? { startMin: start } : {}), ...(end !== undefined ? { endMin: end } : {}) })
    said.push('horario')
  }
  for (const block of removed) store.removeFixedBlock(block.id)
  for (const block of added) store.addFixedBlock(block)
  if (removed.length) said.push(`${removed.length} bloques quitados`)
  if (added.length) said.push(`${added.length} bloques agregados`)
  if (meals) {
    store.setMeals(meals)
    said.push('comidas')
  }
  if (nudges) {
    store.setProfile({ auraNudges: nudges })
    said.push(`avisos: ${nudges}`)
  }
  if (!said.length) throw new ToolError('No dijiste qué cambiar.')
  ctx.link ??= bed !== undefined || wake !== undefined ? '/ajustes/sueno' : '/ajustes/horario'
  // Lo ya agendado que ahora choca con la rutina nueva: que lo sepa y lo ofrezca.
  const state = useAppStore.getState()
  const upcoming = state.tasks.filter((task) => task.scheduledAt && task.status !== 'completada' && !isFixed(task) && toDate(task.scheduledAt).getTime() > ctx.now.getTime())
  const clashing = upcoming.filter((task) => findTimeClash(task.scheduledAt as string, task.durationMin, [], state.availability)).slice(0, 8)
  return `Guardado: ${said.join(', ')}.${clashing.length ? `\nTareas que ahora chocan con la rutina (no se movieron):\n${clashing.map((task) => taskLine(task, state, ctx.handles, true)).join('\n')}` : ''}`
}

function newGoal(input: Input, ctx: ToolContext): string {
  const title = need(text(input.titulo, 80), 'titulo')
  const sessionTitle = need(text(input.sesion, 60), 'sesion')
  const chosen = days(input.dias)
  const at = time(input.hora)
  const deadline = date(input.fecha_limite, 'fecha_limite')
  if (deadline && deadline < dayKey(ctx.now)) throw new ToolError('fecha_limite ya pasó.')
  const perWeek = integer(input.veces_por_semana, 'veces_por_semana', 1, 7) ?? chosen?.length ?? 3
  const place = placeForActivity(`${title} ${sessionTitle}`, useAppStore.getState().places)
  const { goal, plan } = createGoal(
    {
      title,
      sessionTitle,
      category: option(input.categoria, CATEGORIES as readonly Category[], 'categoria') ?? 'personal',
      kind: deadline ? 'proyecto' : 'habito',
      perWeek,
      sessionMin: integer(input.minutos, 'minutos', 5, 480) ?? 45,
      status: 'activa',
      ...(deadline ? { deadline } : {}),
      ...(chosen ? { days: chosen } : {}),
      ...(at !== undefined ? { preferredMin: at, fixedTime: true } : {}),
      ...(place ? { placeId: place.id } : {}),
    },
    ctx.now,
  )
  ctx.link ??= '/metas'
  const state = useAppStore.getState()
  return `Meta creada: ${ctx.handles.of(goal.id, 'm')}. ${
    plan.tasks.length
      ? `Sesiones de esta semana:\n${plan.tasks.map((task) => taskLine(state.tasks.find((item) => item.id === task.id) ?? task, state, ctx.handles, true)).join('\n')}`
      : 'Esta semana ya no hubo hueco; empieza la que viene.'
  }`
}

function changeGoal(input: Input, ctx: ToolContext): string {
  const goal = goalOf(input.id, ctx)
  const action = option(input.accion, ['pausar', 'reanudar', 'cumplida', 'borrar'] as const, 'accion')
  if (!action) throw new ToolError('Falta accion.')
  if (action === 'borrar') removeGoal(goal.id, ctx.now)
  else setGoalStatus(goal.id, action === 'pausar' ? 'pausada' : action === 'reanudar' ? 'activa' : 'cumplida', ctx.now)
  ctx.link ??= '/metas'
  return `Meta «${goal.title}»: ${action}.`
}

function recommend(input: Input, ctx: ToolContext): string {
  const activity = need(text(input.actividad, 80), 'actividad')
  const duration = integer(input.duracion_min, 'duracion_min', 5, 600)
  const result = recommendSlots(
    activity,
    { days: days(input.dias), count: integer(input.veces, 'veces', 1, 7), ...(duration ? { durationMin: duration } : {}) },
    useAppStore.getState(),
    ctx.now,
  )
  if (!result) return 'No hay un hueco esta semana que no choque y le deje dormir bien.'
  return `Mejor hora (${formatDuration(result.durationMin)}): ${result.slots.map((slot) => `${DAY_NAMES[toDate(slot).getDay()]} ${dayKey(slot)} ${minutesToClock(minutesOfDay(slot))}`).join(', ')}. Por qué: ${result.why}. No está agendado.`
}

async function savePlace(input: Input, ctx: ToolContext): Promise<string> {
  const name = need(text(input.nombre, 60), 'nombre')
  const kind = option(input.tipo, KINDS, 'tipo')
  const mode = option(input.medio, MODES, 'medio')
  const query = text(input.buscar_direccion, 120)
  const store = useAppStore.getState()
  const known = findPlace(name)
  const place = known ?? store.addPlace({ name: name.charAt(0).toUpperCase() + name.slice(1), kind: kind ?? 'otro', radiusM: 150 })
  if (known && kind && kind !== known.kind) store.updatePlace(known.id, { kind })
  const said = [known ? `«${place.name}» ya estaba guardado` : `«${place.name}» guardado`]
  if (mode) {
    const trip = await saveTripMode(place.id, mode)
    said.push(trip.minutes === null ? `va en ${mode}` : `va en ${mode}, ${trip.minutes} min desde su casa`)
  }
  if (query && ctx.pickPlace) {
    ctx.pickPlace(place.id, query)
    said.push('se abrió el mapa para que elija la dirección')
  }
  ctx.link ??= '/ajustes/lugares'
  return `${said.join('; ')}.`
}

function placeReminder(input: Input): string {
  const what = need(text(input.texto, 120), 'texto')
  const place = placeFor(need(text(input.lugar, 60), 'lugar')) as Place
  const when = option(input.cuando, ['al_llegar', 'cerca', 'en_camino'] as const, 'cuando') ?? 'al_llegar'
  useAppStore.getState().addLocationReminder({ text: what, placeId: place.id, trigger: when === 'al_llegar' ? 'en' : when === 'cerca' ? 'cerca' : 'en_ruta' })
  return `Le aviso «${what}» ${when === 'al_llegar' ? 'al llegar a' : when === 'cerca' ? 'cerca de' : 'camino a'} «${place.name}».${
    place.lat === undefined ? ' OJO: ese lugar no tiene dirección, sin ella no puedo saber cuándo llega; ofrece buscarla.' : ''
  }`
}

function remember(input: Input): string {
  const { profile, setProfile } = useAppStore.getState()
  if (profile.memoryEnabled === false) throw new ToolError('La persona apagó la memoria: no se guarda nada.')
  const rows = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is Input => Boolean(item) && typeof item === 'object') : [])
  const next = applyMemoryChanges(profile.memories, {
    add: rows(input.agregar).flatMap((item) => {
      const note = text(item.texto, 140)
      return note ? [{ text: note, kind: (text(item.tipo) ?? 'otro') as MemoryKind }] : []
    }),
    update: rows(input.corregir).flatMap((item) => (text(item.id) && text(item.texto, 140) ? [{ id: text(item.id) as string, text: text(item.texto, 140) as string }] : [])),
    remove: Array.isArray(input.olvidar) ? input.olvidar.map(String) : [],
  })
  if (!next.added && !next.updated && !next.removed) return 'Eso ya lo sabías o no había nada que cambiar.'
  setProfile({ memories: next.memories })
  return `Memoria: ${next.added} agregadas, ${next.updated} corregidas, ${next.removed} olvidadas.`
}

const SCREENS: Record<string, string> = {
  calendario: '/semana', resumen: '/resumen', pendientes: '/pendientes', metas: '/metas', repaso: '/repaso', conexiones: '/conexiones',
  ajustes: '/ajustes', horario: '/ajustes/horario', lugares: '/ajustes/lugares', sueno: '/ajustes/sueno', memoria: '/ajustes/memoria', historial: '/aura',
}

function openScreen(input: Input, ctx: ToolContext): string {
  const screen = need(text(input.pantalla), 'pantalla')
  const to = screen === 'dia' ? `/dia/${date(input.fecha) ?? dayKey(ctx.now)}` : SCREENS[screen]
  if (!to) throw new ToolError(`No existe la pantalla ${screen}.`)
  ctx.open = to
  return 'Se abre al terminar tu respuesta.'
}

function readAgenda(input: Input, ctx: ToolContext): string {
  const from = toDate(`${need(date(input.desde, 'desde'), 'desde')}T00:00:00`)
  const to = toDate(`${need(date(input.hasta, 'hasta'), 'hasta')}T00:00:00`)
  const count = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1
  if (count < 1 || count > 31) throw new ToolError('Pide de 1 a 31 días, con desde antes que hasta.')
  const state = useAppStore.getState()
  return Array.from({ length: count }, (_, index) => dayLines(addDays(from, index), state, ctx.handles, ctx.now))
    .flat()
    .join('\n')
    .slice(0, 11_000)
}

function searchTasks(input: Input, ctx: ToolContext): string {
  const words = foldSpeech(need(text(input.texto), 'texto')).split(' ').filter((word) => word.length > 2)
  const state = useAppStore.getState()
  const seen = new Set<string>()
  const found = visibleTasks(state.tasks, state.integrations)
    .map((task) => ({ task, hits: words.filter((word) => foldSpeech(`${task.title} ${task.notes ?? ''}`).includes(word.replace(/e?s$/, ''))).length }))
    .filter((item) => item.hits > 0)
    .sort((a, b) => b.hits - a.hits || Math.abs(distance(a.task, ctx.now)) - Math.abs(distance(b.task, ctx.now)))
    // De una serie basta la más cercana.
    .filter(({ task }) => {
      const key = task.seriesId ?? task.id
      return !seen.has(key) && Boolean(seen.add(key))
    })
    .slice(0, 15)
  return found.length ? found.map(({ task }) => taskLine(task, state, ctx.handles, true)).join('\n') : 'No hay tareas con esas palabras.'
}

const distance = (task: Task, now: Date) => (task.scheduledAt ? toDate(task.scheduledAt).getTime() - now.getTime() : 0)

const TOOLS: Record<string, (input: Input, ctx: ToolContext) => string | Promise<string>> = {
  consultar_agenda: readAgenda,
  buscar_tareas: searchTasks,
  crear_tareas: createTasks,
  cambiar_tareas: changeTasks,
  borrar_tareas: deleteTasks,
  completar_tareas: completeTasks,
  reacomodar: rearrange,
  limitar_dia: limitDay,
  ajustar_rutina: adjustRoutine,
  crear_meta: newGoal,
  cambiar_meta: changeGoal,
  recomendar_hora: recommend,
  guardar_lugar: savePlace,
  recordatorio_en_lugar: placeReminder,
  recordar: remember,
  abrir_pantalla: openScreen,
}

/** `preguntar` la atiende el agente (termina el turno). */
export const TOOL_NAMES = [...Object.keys(TOOLS), 'preguntar']

export async function runTool(name: string, input: Input, ctx: ToolContext): Promise<{ content: string; isError: boolean }> {
  const run = TOOLS[name]
  if (!run) return { content: `No existe la herramienta ${name}.`, isError: true }
  try {
    return { content: await run(input, ctx), isError: false }
  } catch (error) {
    if (error instanceof ToolError) return { content: error.message, isError: true }
    console.warn('Falló una herramienta de Aura', name, error)
    return { content: 'La app no pudo hacerlo.', isError: true }
  }
}

/** Qué se le dice mientras trabaja. */
export const WORKING: Record<string, string> = {
  consultar_agenda: 'Revisando tu agenda…', buscar_tareas: 'Buscando…', crear_tareas: 'Agendando…', cambiar_tareas: 'Haciendo los cambios…',
  borrar_tareas: 'Haciendo los cambios…', reacomodar: 'Reacomodando…', limitar_dia: 'Reacomodando tu día…', ajustar_rutina: 'Ajustando tu rutina…',
  crear_meta: 'Armando tu meta…', recomendar_hora: 'Buscando la mejor hora…', guardar_lugar: 'Guardando el lugar…',
}

/** Borrar más de estas tareas, o mover un día con más de estas, se pregunta antes. */
const BIG = 3

/**
 * "borrar 5 tareas: «A», «B»…" si el cambio es grande y hay que confirmarlo; null si se hace ya.
 * Un dato malo no se pregunta: la herramienta lo regresa como error.
 */
export function confirmationFor(name: string, input: Input, ctx: ToolContext): string | null {
  try {
    if (name === 'borrar_tareas') {
      const { ids, titles } = deletion(input, ctx)
      if (ids.length <= BIG) return null
      const shown = titles.slice(0, 3).join(', ')
      return titles.length === 1
        ? `borrar ${shown} con sus ${ids.length} días`
        : `borrar ${ids.length} tareas: ${shown}${titles.length > 3 ? ` y ${titles.length - 3} más` : ''}`
    }
    if (name === 'cambiar_meta' && input.accion === 'borrar') return `borrar tu meta «${goalOf(input.id, ctx).title}» y sus sesiones`
    if (name === 'reacomodar' && input.modo === 'mover_dia') {
      const from = need(date(input.fecha), 'fecha')
      const to = need(date(input.a_fecha, 'a_fecha'), 'a_fecha')
      const count = useAppStore.getState().tasks.filter((task) => task.scheduledAt && dayKey(task.scheduledAt) === from && task.status !== 'completada' && !isFixed(task)).length
      const name = (iso: string) => toDate(`${iso}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric' })
      return count > BIG ? `pasar ${count} tareas del ${name(from)} al ${name(to)}` : null
    }
    if (name === 'ajustar_rutina' && Array.isArray(input.quitar_bloques) && input.quitar_bloques.length > 1) {
      return `quitar ${input.quitar_bloques.length} bloques de tu rutina: ${input.quitar_bloques.slice(0, 3).join(', ')}`
    }
  } catch {
    return null
  }
  return null
}
