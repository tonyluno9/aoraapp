import { useEffect } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useToast } from '@/components/ui'
import { planContextFrom, useAppStore } from '@/store/useAppStore'
import { formatTime } from '@/lib/dates'
import { parseNotificationAction } from './actions'
import { nextSlotFor } from '../proposals'
import { logActivity } from '@/store/useActivityStore'

/**
 * Hace lo que se tocó en un aviso: el service worker abre `/tarea/<id>?accion=hecho` (o
 * `posponer-15`, `abrir`…). Se aplica una vez, se quita el parámetro y se avisa con Deshacer.
 */
export function useNotificationActions(): void {
  const toast = useToast()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const raw = params.get('accion')

  useEffect(() => {
    const action = parseNotificationAction(raw)
    if (!action) return
    const next = new URLSearchParams(params)
    next.delete('accion')
    setParams(next, { replace: true })

    const match = location.pathname.match(/^\/tarea\/([^/]+)/)
    const taskId = match ? decodeURIComponent(match[1]) : params.get('tarea')
    if (!taskId) return
    const state = useAppStore.getState()
    const task = state.tasks.find((item) => item.id === taskId)
    if (!task) return

    if (action.kind === 'reacomodar' && !task.locked && task.status !== 'completada') {
      const previous = task.scheduledAt
      const to = nextSlotFor(task, state.tasks, planContextFrom(state, new Date()), new Date())
      if (!to) {
        toast({ message: `No encontré hueco para "${task.title}" esta semana; quedó en Pendientes` })
        state.updateTask(task.id, { scheduledAt: null })
      } else {
        state.updateTask(task.id, { scheduledAt: to, status: 'programada' })
        toast({
          message: `Pasé "${task.title}" a las ${formatTime(to)}`,
          actionLabel: 'Deshacer',
          onAction: () => useAppStore.getState().updateTask(task.id, { scheduledAt: previous }),
        })
      }
      logActivity('aviso', to ? `Desde un aviso: pasé "${task.title}" a las ${formatTime(to)}` : `Desde un aviso: "${task.title}" quedó en Pendientes (no había hueco)`)
    } else if (action.kind === 'completar' && task.status !== 'completada') {
      state.toggleComplete(task.id)
      logActivity('aviso', `Desde un aviso: marqué "${task.title}" como hecha`)
      toast({
        message: `Marqué "${task.title}" como hecha`,
        actionLabel: 'Deshacer',
        onAction: () => useAppStore.getState().toggleComplete(task.id),
      })
    } else if (action.kind === 'posponer' && !task.locked && task.status !== 'completada') {
      const previous = task.scheduledAt
      state.postponeTask(task.id, action.minutes)
      const updated = useAppStore.getState().tasks.find((item) => item.id === task.id)
      toast({
        message: `Pospuse "${task.title}"${updated?.scheduledAt ? ` a las ${formatTime(updated.scheduledAt)}` : ''}`,
        actionLabel: 'Deshacer',
        onAction: () => useAppStore.getState().updateTask(task.id, { scheduledAt: previous }),
      })
    }
    // Solo cuando llega una acción nueva.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw])
}
