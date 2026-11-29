import { Link } from 'react-router-dom'
import { Printer } from 'lucide-react'
import type { NextItem } from '@/lib/dayPlan'
import type { Place } from '@/lib/types'
import { MODE_LABEL } from '@/lib/travel'
import { formatDuration, formatRelativeDay, formatTime, toDate } from '@/lib/dates'
import { ModeIcon, sourceLabel } from '@/components/travel/ModeIcon'
import { cn } from '@/lib/cn'

/** Una tarjeta de "Lo que sigue": hora de salida si hay que moverse y la tarea. */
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
      className="group flex flex-col gap-2 rounded-card border border-line bg-surface p-4 shadow-card transition-colors duration-150 ease-out hover:border-lineStrong"
    >
      {leave && !running && (
        <span
          className={cn(
            'flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-dashed border-lineStrong pb-2 text-aux',
            leaveSoon ? 'text-warn' : 'text-text',
          )}
        >
          <ModeIcon mode={leave.mode} />
          <span>
            Sal {day === 'hoy' ? '' : `${day} `}a las <span className="tabular-nums">{formatTime(leave.atISO)}</span> ·{' '}
            {formatDuration(leave.minutes)} en {MODE_LABEL[leave.mode]}
          </span>
          <span className="text-micro text-muted">{sourceLabel(leave.source)}</span>
        </span>
      )}
      <span className="flex items-baseline gap-3">
        <span className={cn('text-aux tabular-nums', running ? 'text-accent' : 'text-muted')}>
          {running ? 'Ahora' : day === 'hoy' ? formatTime(start) : `${day} ${formatTime(start)}`}
        </span>
        <span className="min-w-0 flex-1 truncate text-body text-text">{task.title}</span>
      </span>
      <span className="flex flex-wrap items-center gap-x-2 text-micro text-muted">
        {presence ? (
          <>
            <Printer size={12} aria-hidden="true" />
            Arrancar {formatDuration(presence.setupMin)} · la máquina trabaja hasta{' '}
            {formatTime(presence.endISO)} · retirar {formatDuration(presence.teardownMin)}
          </>
        ) : (
          <>{formatDuration(task.durationMin)}</>
        )}
        {place && <span>· {place.name}</span>}
      </span>
    </Link>
  )
}
