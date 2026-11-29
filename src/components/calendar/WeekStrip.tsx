import type { DayCapacity } from '@/lib/capacity'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { DAY_INITIAL, DAY_NAME, isSameDate } from '@/lib/dates'
import { cn } from '@/lib/cn'

interface WeekStripProps {
  days: Date[]
  capacities: DayCapacity[]
  selected: Date
  onSelect: (day: Date) => void
}

/** Tira de siete anillos para la semana en móvil (docs/09 §6.2). Flechas para moverse. */
export function WeekStrip({ days, capacities, selected, onSelect }: WeekStripProps) {
  const today = new Date()
  return (
    <div
      role="tablist"
      aria-label="Días de la semana"
      className="grid grid-cols-7 gap-1"
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        const index = days.findIndex((day) => isSameDate(day, selected))
        const next = days[index + (event.key === 'ArrowRight' ? 1 : -1)]
        if (!next) return
        event.preventDefault()
        onSelect(next)
        window.requestAnimationFrame(() =>
          document.querySelector<HTMLElement>(`[data-strip-day="${next.toDateString()}"]`)?.focus(),
        )
      }}
    >
      {days.map((day, index) => {
        const capacity = capacities[index]
        const active = isSameDate(day, selected)
        const isToday = isSameDate(day, today)
        return (
          <button
            key={day.toISOString()}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            data-strip-day={day.toDateString()}
            onClick={() => onSelect(day)}
            aria-label={`${DAY_NAME[day.getDay()]} ${day.getDate()}: ${capacity.percent} por ciento${
              capacity.overloaded ? ', sobrecargado' : ''
            }`}
            className={cn(
              'flex min-h-[72px] flex-col items-center gap-1 rounded-button border py-1.5 transition-colors duration-150 ease-out',
              active ? 'border-accent bg-accentDim' : 'border-transparent hover:bg-surface',
            )}
          >
            <span className={cn('text-micro', isToday ? 'font-medium text-accent' : active ? 'text-text' : 'text-muted')}>
              {DAY_INITIAL[day.getDay()]} {day.getDate()}
            </span>
            <CapacityRing value={capacity.percent} overloaded={capacity.overloaded} size="sm" decorative />
            <span className={cn('text-micro tabular-nums', capacity.overloaded ? 'text-warn' : active ? 'text-text' : 'text-muted')}>
              {capacity.percent}
              {capacity.overloaded && '!'}
            </span>
          </button>
        )
      })}
    </div>
  )
}
