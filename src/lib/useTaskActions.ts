import { useToast } from '@/components/ui'
import { useAppStore, visibleTasks } from '@/store/useAppStore'
import type { Task } from '@/lib/types'
import { formatDuration } from '@/lib/dates'
import { findTimeClash } from '@/lib/scheduler'

/** Acciones de tarea con su aviso emergente y su deshacer. */
export function useTaskActions() {
  const toast = useToast()
  const toggleComplete = useAppStore((state) => state.toggleComplete)
  const postponeTask = useAppStore((state) => state.postponeTask)
  const removeTask = useAppStore((state) => state.removeTask)
  const restoreTask = useAppStore((state) => state.restoreTask)
  const updateTask = useAppStore((state) => state.updateTask)

  const complete = (task: Task) => {
    const wasDone = task.status === 'completada'
    toggleComplete(task.id)
    toast({
      message: wasDone ? 'Tarea reabierta' : 'Tarea completada',
      actionLabel: 'Deshacer',
      onAction: () => toggleComplete(task.id),
    })
  }

  const postpone = (task: Task, minutes = 30) => {
    if (task.locked || task.status === 'completada') return
    const before = { scheduledAt: task.scheduledAt, status: task.status }
    postponeTask(task.id, minutes)
    // Tras posponer, avisa si ahora choca con otra tarea, un bloque fijo o el fin del horario.
    const state = useAppStore.getState()
    const moved = state.tasks.find((item) => item.id === task.id)
    const clash = moved?.scheduledAt
      ? findTimeClash(
          moved.scheduledAt,
          moved.durationMin,
          visibleTasks(state.tasks, state.integrations).filter((item) => item.id !== task.id),
          state.availability,
        )
      : null
    toast({
      message: clash
        ? `Pospuesta ${formatDuration(minutes)}. ${clash}`
        : `Pospuesta ${formatDuration(minutes)}`,
      actionLabel: 'Deshacer',
      // Deshacer regresa la hora y el estado exactos de antes, no "resta" minutos.
      onAction: () => updateTask(task.id, before),
    })
  }

  const remove = (task: Task) => {
    const removed = removeTask(task.id)
    toast({
      message: 'Tarea eliminada',
      actionLabel: 'Deshacer',
      // Cada aviso guarda su propia tarea: deshacer uno no regresa otra que se borró después.
      onAction: () => {
        if (removed) restoreTask(removed)
      },
    })
  }

  /** Quita algo que se repite con todos sus días. */
  const removeAll = (task: Task) => {
    const removed = useAppStore.getState().removeSeries(task.id)
    toast({
      message: removed.length > 1 ? `Quité las ${removed.length} repeticiones` : 'Tarea eliminada',
      actionLabel: 'Deshacer',
      onAction: () => useAppStore.getState().restoreTasks(removed),
    })
  }

  return { complete, postpone, remove, removeAll }
}
