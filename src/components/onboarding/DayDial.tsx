import { useId } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { minutesToClock } from '@/lib/dates'
import { cn } from '@/lib/cn'

const DAY = 24 * 60

interface Span {
  startMin: number
  endMin: number
}

interface DayDialProps {
  /** Tiempo en el que se pueden acomodar cosas. */
  free: Span
  /** Compromisos fijos (clases, trabajo, turno). */
  blocks: Span[]
  sleep: { bedtimeMin: number; wakeMin: number }
  /** Qué resaltar: lo que se está preguntando en esa pantalla. */
  focus?: 'horario' | 'sueno'
  size?: number
  className?: string
}

/** Minutos libres para acomodar: la ventana menos los bloques y el sueño que caen dentro. */
export function freeMinutes(free: Span, blocks: Span[], sleep: { bedtimeMin: number; wakeMin: number }): number {
  let total = 0
  for (let minute = free.startMin; minute < free.endMin; minute += 5) {
    const inBlock = blocks.some((block) => minute >= block.startMin && minute < block.endMin)
    const inSleep =
      sleep.bedtimeMin > sleep.wakeMin
        ? minute >= sleep.bedtimeMin || minute < sleep.wakeMin
        : minute >= sleep.bedtimeMin && minute < sleep.wakeMin
    if (!inBlock && !inSleep) total += 5
  }
  return total
}

/**
 * Tu día en un reloj de 24 horas (la medianoche arriba): el sueño, los compromisos fijos y el
 * tiempo que AORA puede usar. Es el mismo aro de la marca; cada tramo se mueve al cambiar las
 * respuestas. En el centro, las horas libres en la letra de lo medido.
 */
export function DayDial({ free, blocks, sleep, focus, size = 220, className }: DayDialProps) {
  const reduceMotion = useReducedMotion()
  const gradientId = `dial-${useId().replace(/:/g, '')}`
  const radius = 88
  const stroke = 20
  const freeMin = freeMinutes(free, blocks, sleep)
  const hours = Math.floor(freeMin / 60)
  const minutes = freeMin % 60
  const transition = reduceMotion ? { duration: 0 } : { type: 'spring' as const, stiffness: 140, damping: 22 }

  const arc = (span: Span) => {
    const length = (span.endMin - span.startMin + DAY) % DAY || DAY
    return { strokeDasharray: `${length} ${DAY}`, strokeDashoffset: -span.startMin }
  }

  const sleepSpan = { startMin: sleep.bedtimeMin, endMin: sleep.wakeMin }

  return (
    <div className={cn('relative inline-flex shrink-0 items-center justify-center', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 240 240" aria-hidden="true" className="overflow-visible">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: 'rgb(var(--accent))' }} />
            <stop offset="100%" style={{ stopColor: 'rgb(var(--accent-2))' }} />
          </linearGradient>
        </defs>
        <g transform="rotate(-90 120 120)">
          <circle cx={120} cy={120} r={radius} fill="none" strokeWidth={stroke} className="stroke-line" />
          {/* Tiempo para acomodar cosas. */}
          <motion.circle
            cx={120}
            cy={120}
            r={radius}
            fill="none"
            strokeWidth={stroke}
            pathLength={DAY}
            stroke={`url(#${gradientId})`}
            initial={false}
            animate={{ ...arc(free), opacity: focus === 'sueno' ? 0.45 : 1 }}
            transition={transition}
          />
          {/* Compromisos fijos: encima del tiempo libre. */}
          {blocks.map((block, index) => (
            <motion.circle
              key={index}
              cx={120}
              cy={120}
              r={radius}
              fill="none"
              strokeWidth={stroke}
              pathLength={DAY}
              className="stroke-lineStrong"
              initial={false}
              animate={arc(block)}
              transition={transition}
            />
          ))}
          {/* Sueño protegido. */}
          <motion.circle
            cx={120}
            cy={120}
            r={radius}
            fill="none"
            strokeWidth={stroke}
            pathLength={DAY}
            className="stroke-muted"
            initial={false}
            animate={{ ...arc(sleepSpan), opacity: focus === 'horario' ? 0.35 : 0.9 }}
            transition={transition}
          />
        </g>
        {/* Marcas de 0, 6, 12 y 18 h. */}
        {[0, 6, 12, 18].map((hour) => {
          const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2
          const x = 120 + Math.cos(angle) * 114
          const y = 120 + Math.sin(angle) * 114
          return (
            <text
              key={hour}
              x={x}
              y={y}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-muted"
              style={{ fontFamily: 'var(--font-measured)', fontSize: 10 }}
            >
              {hour}
            </text>
          )
        })}
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="measured flex items-baseline text-[34px] leading-none tracking-[-0.04em] text-text">
          {hours}
          <span className="text-subtitle text-muted">h</span>
          {minutes > 0 && (
            <>
              {minutes}
              <span className="text-subtitle text-muted">m</span>
            </>
          )}
        </span>
        <span className="mt-1 text-micro text-muted">libres al día</span>
      </span>
      <span className="sr-only">
        Duermes de {minutesToClock(sleep.bedtimeMin)} a {minutesToClock(sleep.wakeMin)}; te quedan {hours} horas libres al
        día.
      </span>
    </div>
  )
}

/** La leyenda del reloj: qué es cada tramo. */
export function DayDialLegend() {
  return (
    <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-micro text-muted">
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className="h-2 w-4 rounded-full bg-accent" />
        Para acomodar
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className="h-2 w-4 rounded-full bg-lineStrong" />
        Fijo
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className="h-2 w-4 rounded-full bg-muted" />
        Sueño
      </li>
    </ul>
  )
}
