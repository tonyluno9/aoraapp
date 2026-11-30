import { Link } from 'react-router-dom'
import { TriangleAlert } from 'lucide-react'
import type { DayCapacity } from '@/lib/capacity'
import type { WeekSummary } from '@/lib/weekInsights'
import { CapacityRing } from './CapacityRing'
import { DAY_INITIAL, DAY_NAME, dayKey, toDate } from '@/lib/dates'
import { cn } from '@/lib/cn'

interface WeekPulseProps {
  days: DayCapacity[]
  summary: WeekSummary
  today: Date
  className?: string
}

/**
 * El tablero de la semana (docs/09 §4.1): el anillo de los siete días, la frase que importa
 * y siete anillos chicos, uno por día. Tocar un día abre su detalle.
 *
 * El porcentaje de la semana va grande, en la letra de lo medido, dentro del anillo. Los siete
 * días son una tira partida por líneas finas, no siete tarjetas.
 */
export function WeekPulse({ days, summary, today, className }: WeekPulseProps) {
  const [main, ...rest] = summary.lines
  const todayKey = dayKey(today)
  const percent = Math.round(summary.percent)

  return (
    <section aria-labelledby="week-pulse-title" className={cn('flex flex-col bg-surface', className)}>
      <div className="flex items-start justify-between gap-3 px-5 pt-5">
        <div className="flex flex-col gap-0.5">
          <h3 id="week-pulse-title" className="text-body font-medium text-text">
            Tu semana
          </h3>
          <p className="text-aux text-muted">Hoy y los próximos 6 días</p>
        </div>
        <Link
          to="/semana"
          className="flex min-h-[40px] items-center rounded-button px-2 text-aux text-muted underline decoration-lineStrong underline-offset-4 transition-colors duration-150 ease-out hover:text-accent hover:decoration-accent"
        >
          Ver semana
        </Link>
      </div>

      <div className="flex flex-1 items-center gap-5 px-5 py-6 nav:gap-7">
        <CapacityRing value={summary.percent} overloaded={summary.overloaded} size="lg" label="Carga de la semana">
          <span
            className={cn(
              'measured flex items-baseline text-[36px] leading-none tracking-[-0.04em]',
              summary.overloaded ? 'text-warn' : 'text-text',
            )}
          >
            {percent}
            <span className="text-subtitle text-muted">%</span>
          </span>
        </CapacityRing>
        <div className="flex min-w-0 flex-1 flex-col gap-2" aria-live="polite">
          <InsightText line={main} primary />
          {rest.slice(0, 2).map((line) => (
            <InsightText key={line.kind} line={line} />
          ))}
          {summary.saturated && (
            <span className="mt-1 inline-flex w-fit items-center gap-1.5 rounded-[4px] border border-warn/40 bg-warnDim px-2 py-0.5 text-micro text-text">
              <TriangleAlert size={12} className="text-warn" aria-hidden="true" />
              Semana sobresaturada
            </span>
          )}
        </div>
      </div>

      <ol className="grid grid-cols-7 gap-px border-t border-line bg-line" aria-label="Carga de cada día">
        {days.map((day) => {
          const date = toDate(`${day.dateISO}T12:00:00`)
          const isToday = day.dateISO === todayKey
          return (
            <li key={day.dateISO} className="flex">
              <Link
                to={`/dia/${day.dateISO}`}
                aria-label={`${DAY_NAME[date.getDay()]} ${date.getDate()}${isToday ? ', hoy' : ''}: ${day.percent} por ciento${
                  day.overloaded ? ', sobrecargado' : ''
                }`}
                className={cn(
                  'flex min-h-[84px] flex-1 flex-col items-center justify-center gap-1.5 py-2 transition-colors duration-150 ease-out hover:bg-elevated focus-visible:ring-inset focus-visible:ring-offset-0',
                  isToday ? 'bg-elevated' : 'bg-surface',
                )}
              >
                <span className={cn('text-micro', isToday ? 'font-medium text-accent' : 'text-muted')}>
                  {DAY_INITIAL[date.getDay()]}
                </span>
                <CapacityRing value={day.percent} overloaded={day.overloaded} size="sm" decorative />
                <span className={cn('measured text-micro', day.overloaded ? 'text-warn' : 'text-muted')}>
                  {day.percent}
                  {day.overloaded && <span aria-hidden="true">!</span>}
                </span>
              </Link>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function InsightText({ line, primary = false }: { line: WeekSummary['lines'][number]; primary?: boolean }) {
  const content = (
    <span className="flex items-start gap-1.5">
      {line.tone === 'warn' && primary && (
        <TriangleAlert size={16} className="mt-[6px] shrink-0 text-warn" aria-hidden="true" />
      )}
      <span>{line.text}</span>
    </span>
  )
  const className = primary ? 'text-subtitle font-medium tracking-[-0.01em] text-text' : 'text-aux text-muted'
  if (!line.href) return <p className={className}>{content}</p>
  return (
    <Link
      to={line.href}
      className={cn(className, 'w-fit rounded-sm underline-offset-4 transition-colors duration-150 ease-out hover:underline')}
    >
      {content}
    </Link>
  )
}
