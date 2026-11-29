import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Screen } from '@/components/layout/Screen'
import { WeekGrid } from '@/components/calendar/WeekGrid'
import { Button, Card, Skeleton, useToast } from '@/components/ui'
import { useAppStore, useVisibleTasks } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'
import { AssistantBox } from '@/components/assistant/AssistantBox'
import { useSkeleton } from '@/lib/useSkeleton'
import { computeDayCapacity } from '@/lib/capacity'
import { findTimeClash } from '@/lib/scheduler'
import {
  DAY_NAME,
  addDays,
  dayKey,
  formatTime,
  isSameDate,
  toDate,
  weekDates,
  weekStart,
} from '@/lib/dates'

export function WeekScreen() {
  const loading = useSkeleton()
  const navigate = useNavigate()
  const toast = useToast()
  const tasks = useVisibleTasks()
  const allTasks = useAppStore((state) => state.tasks)
  const availability = useAppStore((state) => state.availability)
  const moveTask = useAppStore((state) => state.moveTask)

  const [anchor, setAnchor] = useState(() => weekStart(new Date()))
  // Lo que se pidió desde la paleta de comandos ("Pídele un cambio a tu semana").
  const request = useUIStore((state) => state.assistantRequest)
  const clearRequest = useUIStore((state) => state.clearAssistantRequest)
  const [assistantSeed, setAssistantSeed] = useState<{ text: string; at: number } | null>(null)
  useEffect(() => {
    if (!request) return
    setAssistantSeed(request)
    clearRequest()
  }, [request, clearRequest])
  const days = weekDates(anchor)
  const visibleIds = new Set(tasks.map((item) => item.id))

  const onMove = (taskId: string, scheduledAtISO: string) => {
    const task = allTasks.find((item) => item.id === taskId)
    if (!task) return
    const previous = task.scheduledAt
    moveTask(taskId, scheduledAtISO)

    const nextTasks = allTasks.map((item) =>
      item.id === taskId ? { ...item, scheduledAt: scheduledAtISO } : item,
    )
    const target = toDate(scheduledAtISO)
    const targetLoad = computeDayCapacity(target, nextTasks, availability)
    const originLoad = previous
      ? computeDayCapacity(toDate(previous), nextTasks, availability)
      : null

    const targetName = DAY_NAME[target.getDay()]
    const sameDay = previous ? isSameDate(previous, target) : false
    let message: string
    if (!originLoad) {
      message = `Movida al ${targetName} a las ${formatTime(target)}.`
    } else if (sameDay) {
      message = `Movida a las ${formatTime(target)}. El ${targetName} queda al ${targetLoad.percent}%.`
    } else {
      const originName = DAY_NAME[toDate(previous as string).getDay()]
      message = `Movida al ${targetName} a las ${formatTime(target)}. El ${originName} queda al ${originLoad.percent}% y el ${targetName} al ${targetLoad.percent}%.`
    }

    const clash = findTimeClash(
      scheduledAtISO,
      task.durationMin,
      nextTasks.filter((item) => item.id !== taskId && visibleIds.has(item.id)),
      availability,
    )
    if (clash) message = `${message} ${clash}`

    toast({
      message,
      actionLabel: 'Deshacer',
      onAction: () => moveTask(taskId, previous ?? scheduledAtISO),
    })
  }

  return (
    <Screen wide>
      <div className="flex flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-title font-medium text-text">Tu semana</h2>
            <p className="text-aux text-muted">
              Arrastra un bloque a otro día u hora. Los bloques fijos no se mueven.
            </p>
            <p id="week-move-hint" className="sr-only">
              Con el teclado: Alt más flechas arriba y abajo mueve 15 minutos; Alt más flechas
              izquierda y derecha cambia de día.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              iconOnly
              aria-label="Semana anterior"
              onClick={() => setAnchor((value) => addDays(value, -7))}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <Button size="sm" onClick={() => setAnchor(weekStart(new Date()))}>
              Esta semana
            </Button>
            <Button
              size="sm"
              iconOnly
              aria-label="Semana siguiente"
              onClick={() => setAnchor((value) => addDays(value, 7))}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          </div>
        </header>

        <Card>
          <AssistantBox
            key={assistantSeed?.at ?? 'inicio'}
            initialText={assistantSeed?.text ?? ''}
            autoFocus={assistantSeed !== null}
          />
        </Card>

        {loading ? (
          <Skeleton className="h-[520px] w-full" />
        ) : (
          <WeekGrid
            days={days}
            tasks={tasks}
            availability={availability}
            onMove={onMove}
            onSelectDay={(date) => navigate(`/sobrecarga?dia=${dayKey(date)}`)}
          />
        )}

        <Card className="flex flex-wrap items-center gap-x-6 gap-y-2 text-micro text-muted">
          <span className="flex items-center gap-2">
            <span className="h-3 w-[3px] rounded-full bg-accent" aria-hidden="true" />
            Flexible: se puede arrastrar
          </span>
          <span className="flex items-center gap-2">
            <span className="h-3 w-[3px] rounded-full bg-line" aria-hidden="true" />
            Bloque fijo o completado
          </span>
          <span className="flex items-center gap-2">
            <span className="h-px w-4 bg-accent" aria-hidden="true" />
            Hora actual
          </span>
          <span>Toca el anillo de un día para ver su carga.</span>
        </Card>
      </div>
    </Screen>
  )
}
