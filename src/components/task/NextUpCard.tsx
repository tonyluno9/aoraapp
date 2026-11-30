import { Link } from 'react-router-dom'
import { Printer } from 'lucide-react'
import type { NextItem } from '@/lib/dayPlan'
import type { Place } from '@/lib/types'
import { MODE_LABEL } from '@/lib/travel'
import { formatDuration, formatRelativeDay, formatTime, toDate } from '@/lib/dates'
import { ModeIcon, sourceLabel } from '@/components/travel/ModeIcon'
import { cn } from '@/lib/cn'

/**
 * Una fila de "Lo que sigue", leída como un horario: la hora a la izquierda, la tarea y, si
 * hay que moverse, la hora de salida a la derecha. Va dentro de una lista partida por líneas.
 */
export function NextUpCard({ item, places, now }: { item: NextItem; places: Place[]; now: Date }) {
  const { task, leave, presence } = item
  const start = toDate(task.scheduledAt as string)
  const running = start.getTime() <= now.getTime()
  const place = places.find((entry) => entry.id === task.placeId)
  const day = formatRelativeDay(start, now)
  const leaveSoon = leave && toDate(leave.atISO).getTime() - now.getTime() < 15 * 60000

  return (
    <Link
      to={`/tarea/${task.id}`}
      className="group grid grid-cols-[96px_minmax(0,1fr)] gap-x-4 px-4 py-3.5 transition-colors duration-150 ease-out hover:bg-elevated focus-visible:ring-inset focus-visible:ring-offset-0"
    >
      <span className="flex flex-col pt-px">
        {running ? (
          <span className="text-body font-medium text-accent">Ahora</span>
        ) : (
          <>
            <span className="measured text-body text-text">{formatTime(start)}</span>
            {day !== 'hoy' && <span className="text-micro text-muted">{day}</span>}
          </>
        )}
      </span>

      <span className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-body text-text">{task.title}</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-aux text-muted">
          {presence ? (
            <>
              <Printer size={12} aria-hidden="true" />
              <span>
                Arrancar <span className="measured">{formatDuration(presence.setupMin)}</span>
              </span>
              <span>
                la máquina trabaja hasta <span className="measured">{formatTime(presence.endISO)}</span>
              </span>
              <span>
                retirar <span className="measured">{formatDuration(presence.teardownMin)}</span>
              </span>
            </>
          ) : (
            <span className="measured">{formatDuration(task.durationMin)}</span>
          )}
          {place && <span>{place.name}</span>}
        </span>
        {leave && !running && (
          <span
            className={cn(
              'mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line pt-2 text-aux',
              leaveSoon ? 'text-warn' : 'text-text',
            )}
          >
            <ModeIcon mode={leave.mode} />
            <span>
              Sal {day === 'hoy' ? '' : `${day} `}a las <span className="measured">{formatTime(leave.atISO)}</span>
            </span>
            <span>
              <span className="measured">{formatDuration(leave.minutes)}</span> en {MODE_LABEL[leave.mode]}
            </span>
            <span className="text-micro text-muted">{sourceLabel(leave.source)}</span>
          </span>
        )}
      </span>
    </Link>
  )
}
