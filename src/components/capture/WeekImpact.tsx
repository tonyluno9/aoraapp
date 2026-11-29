import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import type { Availability, Task } from '@/lib/types'
import { computeDayCapacity, type CapacityOptions } from '@/lib/capacity'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { DAY_INITIAL, DAY_NAME, addDays, dayKey, startOfDay } from '@/lib/dates'
import { cn } from '@/lib/cn'

interface WeekImpactProps {
  /** Tareas de ahora (visibles). */
  tasks: Task[]
  /** Lo que se va a guardar, ya con día y hora. */
  added: Task[]
  availability: Availability
  options: CapacityOptions
  onNavigate?: () => void
}

/**
 * "Así queda tu semana" (docs/09 §5.2): siete días con el porcentaje de antes y el de
 * después. Si un día pasa de 100%, va en ámbar con "Ver cómo aliviarlo".
 */
export function WeekImpact({ tasks, added, availability, options, onNavigate }: WeekImpactProps) {
  const rows = useMemo(() => {
    const today = startOfDay(new Date())
    const after = [...tasks, ...added]
    return Array.from({ length: 7 }, (_, index) => {
      const day = addDays(today, index)
      return {
        day,
        before: computeDayCapacity(day, tasks, availability, options),
        after: computeDayCapacity(day, after, availability, options),
      }
    })
  }, [tasks, added, availability, options])

  const firstOver = rows.find((row) => row.after.overloaded && row.after.percent !== row.before.percent)

  return (
    <section aria-labelledby="impact-title" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-3">
      <h3 id="impact-title" className="text-aux font-medium text-text">
        Así queda tu semana
      </h3>
      <ol className="grid grid-cols-7 gap-1">
        {rows.map(({ day, before, after }) => {
          const changed = before.percent !== after.percent
          return (
            <li
              key={dayKey(day)}
              className={cn('flex flex-col items-center gap-1 rounded-button py-1', changed && 'bg-elevated')}
              aria-label={`${DAY_NAME[day.getDay()]}: ${
                changed ? `de ${before.percent} a ${after.percent} por ciento` : `${after.percent} por ciento, sin cambio`
              }${after.overloaded ? ', sobrecargado' : ''}`}
            >
              <span className="text-micro text-muted" aria-hidden="true">
                {DAY_INITIAL[day.getDay()]}
              </span>
              <CapacityRing value={after.percent} overloaded={after.overloaded} size="sm" decorative />
              <span
                aria-hidden="true"
                className={cn(
                  'flex flex-col items-center text-micro leading-tight tabular-nums',
                  after.overloaded ? 'text-warn' : changed ? 'text-text' : 'text-muted',
                )}
              >
                {changed && <span className="text-muted line-through decoration-muted/60">{before.percent}</span>}
                <span>{after.percent}</span>
              </span>
            </li>
          )
        })}
      </ol>
      {firstOver && (
        <Link
          to={`/sobrecarga?dia=${dayKey(firstOver.day)}`}
          onClick={onNavigate}
          className="w-fit text-aux text-warn underline-offset-4 hover:underline"
        >
          El {DAY_NAME[firstOver.day.getDay()]} pasa de 100%: ver cómo aliviarlo
        </Link>
      )}
    </section>
  )
}
