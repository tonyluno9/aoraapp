import type { Task } from '../types'
import { addDays, startOfDay, toDate } from '../dates'
import { unplacedTasks } from '../weekInsights'
import { foldSpeech } from './commands'

/**
 * Lo que Aura toca de los datos (docs/09 §4.4): qué tareas borra un "limpia mi semana" y qué
 * tarea es "la práctica de programación". Sin estado, para poder probarlo.
 */

/** Las de hoy y los próximos 6 días (lo que muestra Inicio), las pendientes sin acomodar, o las dos. */
export function tasksToClear(tasks: Task[], now: Date, scope: { week: boolean; pending: boolean }): Task[] {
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
export function findTask(tasks: Task[], query: string, preferOpen = true): Task | null {
  const words = foldSpeech(query)
    .split(' ')
    .filter((word) => word.length >= 3)
  if (!words.length) return null
  let best: { task: Task; score: number } | null = null
  for (const task of tasks) {
    const title = foldSpeech(task.title)
    const hits = words.filter((word) => title.includes(word)).length
    if (hits * 2 < words.length || hits === 0) continue
    const open = task.status !== 'completada' ? 0.5 : 0
    const score = hits + (preferOpen ? open : 0)
    if (!best || score > best.score) best = { task, score }
  }
  return best?.task ?? null
}

/** Lo último que borró Aura, para "deshaz" o el botón Deshacer. */
let lastRemoved: Task[] = []

export function rememberRemoved(tasks: Task[]): void {
  lastRemoved = tasks
}

export function takeRemoved(): Task[] {
  const tasks = lastRemoved
  lastRemoved = []
  return tasks
}
