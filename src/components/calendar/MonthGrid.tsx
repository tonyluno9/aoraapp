import { useMemo } from 'react'
import { endOfMonth, endOfWeek, isSameMonth, startOfMonth } from 'date-fns'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { computeDayCapacity, tasksOfDay } from '@/lib/capacity'
import type { CapacityOptions } from '@/lib/capacity'
import type { Availability, Task } from '@/lib/types'
import { DAY_INITIAL, WEEK_DAY_ORDER, addDays, differenceInCalendarDays, formatLongDate, isSameDate, weekStart } from '@/lib/dates'
import { useIsDesktop } from '@/lib/useMediaQuery'
import { cn } from '@/lib/cn'

const WEEKDAY_LABEL: Record<number, string> = {
  0: 'Dom',
  1: 'Lun',
  2: 'Mar',
  3: 'Mié',
  4: 'Jue',
  5: 'Vie',
  6: 'Sáb',
}

interface MonthGridProps {
  /** Cualquier fecha del mes que se muestra. */
  month: Date
  /** El día que tiene el foco (el de la dirección). */
  selected: Date
  tasks: Task[]
  availability: Availability
  capacityOptions: CapacityOptions
  onOpenDay: (day: Date) => void
  /** Las flechas del teclado mueven el día elegido, aunque salga del mes. */
  onSelect: (day: Date) => void
}

/** El mes en una cuadrícula de lunes a domingo (docs/09 §19): un aro de carga y cuántas tareas por día. */
export function MonthGrid({ month, selected, tasks, availability, capacityOptions, onOpenDay, onSelect }: MonthGridProps) {
  const isDesktop = useIsDesktop()
  const today = new Date()

  const cells = useMemo(() => {
    const first = weekStart(startOfMonth(month))
    const last = endOfWeek(endOfMonth(month), { weekStartsOn: 1 })
    const count = differenceInCalendarDays(last, first) + 1
    return Array.from({ length: count }, (_, index) => {
      const day = addDays(first, index)
      return {
        day,
        inMonth: isSameMonth(day, month),
        capacity: computeDayCapacity(day, tasks, availability, capacityOptions),
        taskCount: tasksOfDay(day, tasks).length,
      }
    })
  }, [month, tasks, availability, capacityOptions])

  const focusDay = (day: Date) =>
    window.requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-month-day="${day.toDateString()}"]`)?.focus(),
    )

  return (
    <div className="flex flex-col gap-2">
      <div aria-hidden="true" className="grid grid-cols-7 gap-1 nav:gap-2">
        {WEEK_DAY_ORDER.map((weekday) => (
          <span key={weekday} className="text-center text-micro text-muted">
            {isDesktop ? WEEKDAY_LABEL[weekday] : DAY_INITIAL[weekday]}
          </span>
        ))}
      </div>
      <div
        role="group"
        aria-label="Días del mes"
        aria-describedby="month-keys-hint"
        className="grid grid-cols-7 gap-1 nav:gap-2"
        onKeyDown={(event) => {
          const step =
            event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowDown' ? 7 : event.key === 'ArrowUp' ? -7 : 0
          if (!step) return
          event.preventDefault()
          const next = addDays(selected, step)
          onSelect(next)
          focusDay(next)
        }}
      >
        {cells.map(({ day, inMonth, capacity, taskCount }) => {
          const isToday = isSameDate(day, today)
          const active = isSameDate(day, selected)
          const empty = taskCount === 0 && capacity.percent === 0
          const countLabel = taskCount === 1 ? '1 tarea' : `${taskCount} tareas`
          return (
            <button
              key={day.toISOString()}
              type="button"
              aria-pressed={active}
              aria-current={isToday ? 'date' : undefined}
              tabIndex={active ? 0 : -1}
              data-month-day={day.toDateString()}
              onClick={() => onOpenDay(day)}
              aria-label={`${formatLongDate(day)}: ${countLabel}, carga ${capacity.percent} por ciento${
                capacity.overloaded ? ', sobrecargado' : ''
              }`}
              className={cn(
                'group flex min-h-[76px] flex-col items-center gap-1 rounded-button border px-1 py-1.5 transition-colors duration-150 ease-out',
                'nav:min-h-[112px] nav:items-stretch nav:gap-2 nav:px-3 nav:py-2.5',
                active ? 'border-accent bg-accentDim' : 'border-line bg-surface hover:border-lineStrong',
                !inMonth && !active && 'border-transparent bg-transparent',
              )}
            >
              <span className="flex items-center justify-between gap-1">
                <span
                  className={cn(
                    'measured flex h-6 min-w-[24px] items-center justify-center rounded-full px-1 text-micro nav:text-aux',
                    isToday ? 'bg-accent text-ink' : inMonth ? 'text-text' : 'text-muted/60',
                  )}
                >
                  {day.getDate()}
                </span>
                {isDesktop && capacity.overloaded && <span className="text-micro text-warn">Sobrecargado</span>}
              </span>

              <span className={cn('flex flex-1 flex-col items-center justify-center gap-1', !inMonth && 'opacity-50')}>
                {isDesktop ? (
                  <CapacityRing
                    value={capacity.percent}
                    overloaded={capacity.overloaded}
                    size="md"
                    showValue={!empty}
                    decorative
                  />
                ) : (
                  <CapacityRing value={capacity.percent} overloaded={capacity.overloaded} size="sm" decorative>
                    {taskCount > 0 && (
                      <span className={cn('measured text-micro', capacity.overloaded ? 'text-warn' : 'text-text')}>
                        {taskCount}
                      </span>
                    )}
                  </CapacityRing>
                )}
                {isDesktop && (
                  // Sin tareas no se escribe nada: el aro vacío ya lo dice y el mes se lee de un vistazo.
                  <span className={cn('text-micro text-text', taskCount === 0 && 'invisible')}>
                    <span className="measured">{taskCount}</span> {taskCount === 1 ? 'tarea' : 'tareas'}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
      <span id="month-keys-hint" className="sr-only">
        Flechas para moverte entre días; Enter abre el día.
      </span>
    </div>
  )
}
