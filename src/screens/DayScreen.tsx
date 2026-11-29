import { useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, TriangleAlert } from 'lucide-react'
import { Screen } from '@/components/layout/Screen'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { WeekGrid } from '@/components/calendar/WeekGrid'
import { TaskList } from '@/components/task/TaskList'
import { Button, Card, EmptyState, buttonClasses, useToast } from '@/components/ui'
import { useAppStore, useVisibleTasks } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'
import { useTaskActions } from '@/lib/useTaskActions'
import { usePlanContext } from '@/lib/usePlanContext'
import { computeDayCapacity, tasksOfDay } from '@/lib/capacity'
import { buildDayPlan } from '@/lib/dayPlan'
import { STATE_LABEL } from '@/lib/types'
import { addDays, dayKey, formatDuration, formatLongDate, formatTime, minutesToClock, startOfDay, toDate } from '@/lib/dates'

/** Un día en detalle (docs/09 §3.1): carga, traslados, línea de tiempo y la lista. */
export function DayScreen() {
  const { fecha } = useParams<{ fecha: string }>()
  const navigate = useNavigate()
  const toast = useToast()
  const tasks = useVisibleTasks()
  const availability = useAppStore((state) => state.availability)
  const places = useAppStore((state) => state.places)
  const moveTask = useAppStore((state) => state.moveTask)
  const startCapture = useUIStore((state) => state.startCapture)
  const { complete, postpone } = useTaskActions()
  const { plan, capacity: capacityOptions } = usePlanContext()

  const day = useMemo(() => {
    const parsed = fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? toDate(`${fecha}T00:00:00`) : null
    return parsed && !Number.isNaN(parsed.getTime()) ? parsed : startOfDay(new Date())
  }, [fecha])
  const capacity = computeDayCapacity(day, tasks, availability, capacityOptions)
  const dayTasks = tasksOfDay(day, tasks)
  const dayPlan = buildDayPlan(day, tasks, plan)
  const go = (delta: number) => navigate(`/dia/${dayKey(addDays(day, delta))}`, { replace: true })

  return (
    <Screen wide className="max-w-4xl">
      <div className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
            <ArrowLeft size={16} aria-hidden="true" />
            Volver
          </Button>
          <div className="flex items-center gap-2">
            <Button size="sm" iconOnly aria-label="Día anterior" onClick={() => go(-1)}>
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <Button size="sm" iconOnly aria-label="Día siguiente" onClick={() => go(1)}>
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          </div>
        </div>

        <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
          <CapacityRing value={capacity.percent} overloaded={capacity.overloaded} size="mid" label="Carga del día" />
          <div className="flex flex-1 flex-col gap-1">
            <h2 className="text-subtitle font-medium text-text">{formatLongDate(day)}</h2>
            <p className="text-aux text-muted">
              {STATE_LABEL[capacity.state]} · {formatDuration(capacity.taskMin)} de tareas
              {capacity.travelMin > 0 && ` · traslados: ${formatDuration(capacity.travelMin)}`} ·{' '}
              {capacity.availableMin === 0 ? 'sin horario' : `${formatDuration(capacity.freeMin)} libres`}
            </p>
            {dayPlan.constraint && (
              <p className="text-aux text-text">
                Ese día: {dayPlan.constraint.blocked ? 'no se planea nada' : dayPlan.constraint.note ?? 'horario limitado'}
                {dayPlan.constraint.endMin !== undefined && ` · hasta las ${minutesToClock(dayPlan.constraint.endMin)}`}
              </p>
            )}
          </div>
          {capacity.overloaded && (
            <Link to={`/sobrecarga?dia=${dayKey(day)}`} className={buttonClasses({ variant: 'secondary' })}>
              <TriangleAlert size={16} className="text-warn" aria-hidden="true" />
              Ver cómo aliviarlo
            </Link>
          )}
        </Card>

        {dayTasks.length === 0 ? (
          <EmptyState
            title={capacity.availableMin === 0 ? 'Día libre' : 'Nada agendado este día'}
            description="Dilo con tus palabras y AORAA lo acomoda en tus huecos reales."
            action={
              <Button variant="primary" onClick={() => startCapture({ mode: 'voz' })}>
                Capturar
              </Button>
            }
          />
        ) : (
          <div className="grid gap-5 nav:grid-cols-[1fr_1fr] nav:items-start">
            <section aria-labelledby="day-timeline" className="flex flex-col gap-3">
              <h3 id="day-timeline" className="text-body font-medium text-text">
                Línea de tiempo
              </h3>
              <p id="week-move-hint" className="sr-only">
                Con el teclado: Alt más flechas arriba y abajo mueve 15 minutos.
              </p>
              <WeekGrid
                single
                days={[day]}
                tasks={tasks}
                availability={availability}
                planContext={plan}
                capacityOptions={capacityOptions}
                places={places}
                onMove={(taskId, iso) => {
                  const previous = tasks.find((task) => task.id === taskId)?.scheduledAt ?? iso
                  moveTask(taskId, iso)
                  toast({
                    message: `Movida a las ${formatTime(iso)}.`,
                    actionLabel: 'Deshacer',
                    onAction: () => moveTask(taskId, previous),
                  })
                }}
              />
            </section>
            <section aria-labelledby="day-list" className="flex flex-col gap-3">
              <h3 id="day-list" className="text-body font-medium text-text">
                Tareas ({dayTasks.length})
              </h3>
              <TaskList tasks={dayTasks} onComplete={complete} onPostpone={postpone} />
            </section>
          </div>
        )}
      </div>
    </Screen>
  )
}
