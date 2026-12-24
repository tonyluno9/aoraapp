import { Link } from 'react-router-dom'
import { TriangleAlert } from 'lucide-react'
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
import { visitSpan } from '@/lib/location/visits'
import { useVisitStore } from '@/store/useVisitStore'
import { STATE_LABEL } from '@/lib/types'
import { dayKey, formatDuration, formatLongDate, formatTime, minutesToClock } from '@/lib/dates'

interface DayDetailProps {
  day: Date
  /** En el calendario la fecha ya está en el encabezado: el título de la tarjeta se queda para lectores. */
  hideTitle?: boolean
}

/** Un día en detalle (docs/09 §3.1 y §19): carga, traslados, línea de tiempo y la lista. */
export function DayDetail({ day, hideTitle }: DayDetailProps) {
  const toast = useToast()
  const tasks = useVisibleTasks()
  const availability = useAppStore((state) => state.availability)
  const places = useAppStore((state) => state.places)
  const moveTask = useAppStore((state) => state.moveTask)
  const startCapture = useUIStore((state) => state.startCapture)
  const { complete, postpone } = useTaskActions()
  const { plan, capacity: capacityOptions } = usePlanContext()

  const capacity = computeDayCapacity(day, tasks, availability, capacityOptions)
  const dayTasks = tasksOfDay(day, tasks)
  const dayPlan = buildDayPlan(day, tasks, plan)
  const hasVisits = useVisitStore((state) => state.visits.some((visit) => visit.status === 'pendiente' && visitSpan(visit).day === dayKey(day)))

  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
        <CapacityRing value={capacity.percent} overloaded={capacity.overloaded} size="mid" label="Carga del día" />
        <div className="flex flex-1 flex-col gap-1">
          <h2 className={hideTitle ? 'sr-only' : 'text-subtitle font-medium text-text'}>{formatLongDate(day)}</h2>
          <p className="text-aux text-text">{STATE_LABEL[capacity.state]}</p>
          <dl className="flex flex-wrap gap-y-1 divide-x divide-line text-aux">
            <Figure label="Tareas" value={formatDuration(capacity.taskMin)} />
            {capacity.travelMin > 0 && <Figure label="Traslados" value={formatDuration(capacity.travelMin)} />}
            <Figure label="Libres" value={capacity.availableMin === 0 ? null : formatDuration(capacity.freeMin)} />
          </dl>
          {dayPlan.constraint && (
            <p className="text-aux text-text">
              Ese día: {dayPlan.constraint.blocked ? 'no se planea nada' : dayPlan.constraint.note ?? 'horario limitado'}
              {dayPlan.constraint.endMin !== undefined && (
                <>
                  {' '}
                  · hasta las <span className="measured">{minutesToClock(dayPlan.constraint.endMin)}</span>
                </>
              )}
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

      {dayTasks.length === 0 && !hasVisits ? (
        <EmptyState
          title={capacity.availableMin === 0 ? 'Día libre' : 'Nada agendado este día'}
          description="Dilo con tus palabras y AORA lo acomoda en tus huecos reales."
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
              Tareas (<span className="measured">{dayTasks.length}</span>)
            </h3>
            <TaskList tasks={dayTasks} onComplete={complete} onPostpone={postpone} />
          </section>
        </div>
      )}
    </div>
  )
}

/** Una cifra del día con su nombre; las separa una línea fina, no un punto medio. */
function Figure({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex items-baseline gap-1.5 px-3 first:pl-0">
      <dt className="text-muted">{label}</dt>
      <dd className={value === null ? 'text-muted' : 'measured text-text'}>{value ?? 'sin horario'}</dd>
    </div>
  )
}
