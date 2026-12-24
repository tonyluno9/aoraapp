import type { Task } from '../types'
import { addDays, startOfDay, toDate } from '../dates'
import { unplacedTasks } from '../weekInsights'
import { foldSpeech } from './commands'
import { useVoiceStore } from '@/store/useVoiceStore'

/**
 * Lo que Aura toca de los datos (docs/09 §4.4): qué tareas borra un "limpia mi semana" y qué
 * tarea es "la práctica de programación". Sin estado, para poder probarlo.
 */

/** Las de hoy y los próximos 6 días (lo que muestra Inicio), las pendientes sin acomodar, o las dos. */
function dayKeyOf(value: string): string {
  const date = toDate(value)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function tasksToClear(
  tasks: Task[],
  now: Date,
  scope: { week: boolean; pending: boolean; dateISO?: string; future?: boolean; past?: boolean },
): Task[] {
  // "Borra todas las tareas": las que vienen (cualquier fecha) y las pendientes; con `past`,
  // también las que ya pasaron. Los eventos de calendarios conectados no se tocan.
  if (scope.future || scope.past) {
    const nowMs = now.getTime()
    return tasks.filter((task) => {
      if (task.externalOrigin) return false
      if (!task.scheduledAt) return Boolean(scope.future)
      const at = toDate(task.scheduledAt).getTime()
      return at >= nowMs ? Boolean(scope.future) : Boolean(scope.past)
    })
  }
  // "Borra todo lo de hoy": solo ese día, no la semana ni los pendientes.
  if (scope.dateISO) {
    return tasks.filter((task) => Boolean(task.scheduledAt) && !task.externalOrigin && dayKeyOf(task.scheduledAt as string) === scope.dateISO)
  }
  const from = startOfDay(now).getTime()
  const to = addDays(startOfDay(now), 7).getTime()
  const pending = new Set(scope.pending ? unplacedTasks(tasks).map((task) => task.id) : [])
  return tasks.filter((task) => {
    if (pending.has(task.id)) return true
    if (!scope.week || !task.scheduledAt) return false
    const at = toDate(task.scheduledAt).getTime()
    return at >= from && at < to
  })
}

/**
 * La tarea que más se parece a lo dicho: cuenta las palabras de 3 letras o más que aparecen en
 * el título. Necesita la mitad de ellas como mínimo; si empatan, gana la que no está hecha y
 * luego la más próxima.
 */
/** Palabras que no ayudan a encontrar la tarea ("las asesorías del jueves", "mi turno de mañana"). */
const QUERY_STOP = /^(?:del|las|los|una|uno|unos|unas|que|para|por|con|mis|tus|sus|este|esta|ese|esa|tarea|tareas)$/
const WEEKDAY_WORDS: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 }

export function findTask(tasks: Task[], query: string, preferOpen = true): Task | null {
  const all = foldSpeech(query).split(' ')
  // "Las asesorías del jueves": el día no es parte del nombre, pero ayuda a elegir cuál.
  const weekday = all.map((word) => WEEKDAY_WORDS[word]).find((day) => day !== undefined)
  const words = all.filter((word) => word.length >= 3 && !QUERY_STOP.test(word) && WEEKDAY_WORDS[word] === undefined)
  if (!words.length) return null
  let best: { task: Task; score: number } | null = null
  for (const task of tasks) {
    const title = foldSpeech(task.title)
    // "Asesorías" encuentra "Asesoría de matemáticas" (singular y plural).
    const hits = words.filter((word) => title.includes(word) || title.includes(word.replace(/e?s$/, ''))).length
    if (hits * 2 < words.length || hits === 0) continue
    const open = task.status !== 'completada' ? 0.5 : 0
    const onDay = weekday !== undefined && task.scheduledAt && new Date(task.scheduledAt).getDay() === weekday ? 1 : 0
    const score = hits + (preferOpen ? open : 0) + onDay
    if (!best || score > best.score) best = { task, score }
  }
  return best?.task ?? null
}

/**
 * Lo último que hizo Aura con tus tareas (borrar, mover, posponer, renombrar…), para "deshaz" o
 * el botón Deshacer. `run` lo regresa y devuelve qué decir.
 */
let lastUndo: (() => string) | null = null
let undoCount = 0

/** Cada deshacer tiene su id: en el chat solo lo ofrece el mensaje al que le toca. */
export function rememberUndo(run: () => string): string {
  lastUndo = run
  undoCount += 1
  const id = `undo-${Date.now().toString(36)}-${undoCount}`
  useVoiceStore.getState().setUndoId(id)
  return id
}

/** Deshace lo último; null si no había nada. */
export function runUndo(): string | null {
  const run = lastUndo
  lastUndo = null
  useVoiceStore.getState().setUndoId(null)
  return run ? run() : null
}

/**
 * Qué opción eligió al contestar una pregunta de Aura: "la primera", "la segunda", o palabras de
 * la opción ("tarea", "cambiar la app"). null si no se parece a ninguna.
 */
export function matchChoice(text: string, labels: string[]): number | null {
  const said = foldSpeech(text)
  const ordinals = [/\b(?:primera|primero|uno|1)\b/, /\b(?:segunda|segundo|dos|2)\b/, /\b(?:tercera|tercero|tres|3)\b/]
  const byOrder = ordinals.findIndex((pattern, index) => index < labels.length && pattern.test(said))
  if (byOrder >= 0) return byOrder
  let best: { index: number; hits: number } | null = null
  labels.forEach((label, index) => {
    const hits = foldSpeech(label)
      .split(' ')
      .filter((word) => word.length >= 4 && said.includes(word)).length
    if (hits && (!best || hits > best.hits)) best = { index, hits }
  })
  return best ? (best as { index: number }).index : null
}

/** La última tarea de la que se habló, para "muévela", "márcala como hecha". */
let lastTaskId: string | null = null

export function rememberTask(id: string): void {
  lastTaskId = id
}

/** La tarea por su nombre dicho; sin nombre ("muévela"), la última de la que se habló o la más nueva. */
export function resolveTask(tasks: Task[], query: string, preferOpen = true): Task | null {
  if (query.trim()) return findTask(tasks, query, preferOpen)
  return tasks.find((task) => task.id === lastTaskId) ?? tasks[tasks.length - 1] ?? null
}
