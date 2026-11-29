import type { Task, TaskStatus } from './types'
import { startOfDay, toDate } from './dates'

/**
 * Estado que le toca a una tarea en este momento:
 * - completada se queda completada;
 * - vencida si ya pasó su fecha límite, o si es movible y estaba agendada en un día
 *   anterior y no se hizo (hay que reacomodarla). Un evento bloqueado que ya pasó
 *   simplemente ocurrió;
 * - programada si tiene hora;
 * - pendiente si no.
 */
export function deriveStatus(
  task: Pick<Task, 'status' | 'scheduledAt' | 'deadline' | 'locked'>,
  now: Date = new Date(),
): TaskStatus {
  if (task.status === 'completada') return 'completada'
  const pastDeadline = task.deadline ? toDate(task.deadline).getTime() < now.getTime() : false
  const missed =
    !task.locked &&
    task.scheduledAt !== null &&
    toDate(task.scheduledAt).getTime() < startOfDay(now).getTime()
  if (pastDeadline || missed) return 'vencida'
  return task.scheduledAt ? 'programada' : 'pendiente'
}
