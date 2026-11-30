import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { TriangleAlert } from 'lucide-react'
import type { DayCapacity } from '@/lib/capacity'
import type { WeekSummary } from '@/lib/weekInsights'
import { CapacityRing } from './CapacityRing'
import { DAY_INITIAL, DAY_NAME, dayKey, toDate } from '@/lib/dates'
import { cn } from '@/lib/cn'
import { useCountTo, useTourDemo } from '@/lib/tourDemo'

/** Cómo se ve una semana saturada en el tutorial (solo se ve; no toca las tareas). */
const DEMO_PERCENT = 118
const DEMO_DAYS = [92, 118, 104, 126, 88, 74, 61]
const DEMO_LINE: WeekSummary['lines'][number] = {
  kind: 'sobrecarga',
  tone: 'warn',
  text: 'Tu semana está saturada: te propongo qué mover.',
}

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
  const todayKey = dayKey(today)
  const percent = Math.round(summary.percent)
  const reduceMotion = useReducedMotion()

  // El tutorial (docs/09 §4.6): «pulso» vuelve a dibujar el aro; «saturada» lo lleva a 118% y naranja.
  const demo = useTourDemo()
  const redraw = demo === 'pulso'
  const saturating = demo === 'saturada'
  const shown = useCountTo(redraw ? 0 : summary.percent, saturating ? DEMO_PERCENT : summary.percent, redraw || saturating, saturating ? 1600 : 1100)
  const [drawKey, setDrawKey] = useState(0)
  useEffect(() => {
    if (redraw) setDrawKey((key) => key + 1)
  }, [redraw])
  const demoOver = saturating && shown > 100
  const overloaded = summary.overloaded || demoOver
  const ringValue = saturating ? shown : summary.percent
  const lines = demoOver ? [DEMO_LINE] : summary.lines
  const [mainLine, ...restLines] = lines

  return (
    <section data-tour="semana-panel" aria-labelledby="week-pulse-title" className={cn('flex flex-col bg-surface', className)}>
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

      <div className="flex flex-1 flex-wrap items-center gap-5 px-5 py-6 nav:gap-7">
        {/* Al pasarse de 100 en la demostración, el aro da un latido para que se note el cambio. */}
        <motion.div
          animate={demoOver && !reduceMotion ? { scale: [1, 1.05, 1] } : { scale: 1 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        >
          <CapacityRing key={drawKey} value={ringValue} overloaded={overloaded} size="lg" label="Carga de la semana">
            <span
              className={cn(
                'measured flex items-baseline text-[36px] leading-none tracking-[-0.04em] transition-colors duration-200 ease-out',
                overloaded ? 'text-warn' : 'text-text',
              )}
            >
              {demo ? Math.round(shown) : percent}
              <span className="text-subtitle text-muted">%</span>
            </span>
          </CapacityRing>
        </motion.div>
        <div className="flex min-w-[9rem] flex-1 flex-col gap-2" aria-live="polite">
          <InsightText line={mainLine} primary />
          {restLines.slice(0, 2).map((line) => (
            <InsightText key={line.kind} line={line} />
          ))}
          {(summary.saturated || demoOver) && (
            <motion.span
              initial={reduceMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="mt-1 inline-flex w-fit items-center gap-1.5 rounded-[4px] border border-warn/40 bg-warnDim px-2 py-0.5 text-micro text-text"
            >
              <TriangleAlert size={12} className="text-warn" aria-hidden="true" />
              Semana sobresaturada
            </motion.span>
          )}
        </div>
      </div>

      <ol className="grid grid-cols-7 gap-px border-t border-line bg-line" aria-label="Carga de cada día">
        {days.map((real, position) => {
          // En la demostración de saturada, los días también se llenan (y varios se pasan).
          const demoPercent = saturating ? Math.max(real.percent, DEMO_DAYS[position] ?? 0) : null
          const day = demoPercent === null ? real : { ...real, percent: demoPercent, overloaded: real.overloaded || demoPercent > 100 }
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
