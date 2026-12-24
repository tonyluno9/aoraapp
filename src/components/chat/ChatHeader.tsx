import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { useAppStore, useVisibleTasks } from '@/store/useAppStore'
import { usePlanContext } from '@/lib/usePlanContext'
import { useCountTo, useTourDemo } from '@/lib/tourDemo'
import { computeDayCapacity } from '@/lib/capacity'
import { nextUp } from '@/lib/dayPlan'
import { formatRelativeDay, formatTime } from '@/lib/dates'

const pill =
  'inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border border-line px-3.5 text-aux text-muted transition-colors duration-150 ease-out hover:border-lineStrong hover:text-text nav:min-h-[34px]'

/** Arriba del chat: cómo va hoy, lo que sigue y las otras vistas a un toque. */
export function ChatHeader() {
  const tasks = useVisibleTasks()
  const availability = useAppStore((state) => state.availability)
  const { plan, capacity } = usePlanContext()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const today = useMemo(() => computeDayCapacity(now, tasks, availability, capacity), [now, tasks, availability, capacity])
  const next = useMemo(() => nextUp(now, tasks, plan, 1)[0], [now, tasks, plan])
  const pending = tasks.filter((task) => !task.scheduledAt && task.status !== 'completada').length

  // El tutorial llena el aro y luego lo satura, como en la semana de verdad.
  const demo = useTourDemo()
  const pulse = useCountTo(0, 72, demo === 'pulso')
  const over = useCountTo(72, 118, demo === 'saturada')
  const percent = Math.round(demo === 'pulso' ? pulse : demo === 'saturada' ? over : today.percent)
  const overloaded = demo ? percent > 100 : today.overloaded

  return (
    <div className="flex flex-col gap-3 border-b border-line pb-4">
      <div data-tour="semana-panel" className="flex items-center gap-3">
        <CapacityRing value={percent} overloaded={overloaded} size="sm" label="Carga de hoy" />
        <div data-tour="lo-que-sigue" className="flex min-w-0 flex-1 flex-col">
          <span className="text-micro text-muted">Hoy al {percent} %</span>
          {next ? (
            <Link to={`/tarea/${next.task.id}`} className="truncate text-aux font-medium text-text underline-offset-4 hover:underline">
              Sigue {next.task.title}, {formatRelativeDay(next.task.scheduledAt as string).toLowerCase()} a las {formatTime(next.task.scheduledAt as string)}
            </Link>
          ) : (
            <span className="text-aux text-text">Nada más agendado por ahora</span>
          )}
        </div>
      </div>
      <nav aria-label="Otras vistas" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] nav:hidden">
        <Link to="/resumen" className={pill}>
          Resumen
        </Link>
        <Link to="/pendientes" data-tour="nav-pendientes" className={pill}>
          Pendientes
          {pending > 0 && <span className="measured text-text">{pending}</span>}
        </Link>
        <Link to="/metas" className={pill}>
          Metas
        </Link>
        <Link to="/repaso" className={pill}>
          Repaso
        </Link>
      </nav>
    </div>
  )
}
