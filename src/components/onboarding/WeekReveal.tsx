import { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Check, Loader2 } from 'lucide-react'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { Button } from '@/components/ui'
import type { DayCapacity } from '@/lib/capacity'
import { DAY_INITIAL, toDate } from '@/lib/dates'
import { cn } from '@/lib/cn'

const EASE = [0.16, 1, 0.3, 1] as const
const LINE_MS = 650

interface WeekRevealProps {
  /** Lo que la app hace de verdad, en orden ("Protegiendo tu sueño de 23:00 a 7:00"). */
  lines: string[]
  days: DayCapacity[]
  percent: number
  overloaded: boolean
  /** La frase del tablero ("Vas bien: te quedan 41 h libres"). */
  summary: string
  onDone: () => void
  onAdjust: () => void
}

/**
 * "Armando tu semana" y la revelación (investigación §1.4, pantalla 7): las líneas aparecen una
 * por una con su palomita; luego el aro de la semana y los siete del día se llenan en cascada y
 * el aro grande da un pulso. Con menos movimiento, todo aparece de una vez.
 */
export function WeekReveal({ lines, days, percent, overloaded, summary, onDone, onAdjust }: WeekRevealProps) {
  const reduceMotion = useReducedMotion()
  const [done, setDone] = useState(reduceMotion ? lines.length : 0)
  const revealed = done >= lines.length

  useEffect(() => {
    if (revealed) return
    const timer = window.setTimeout(() => setDone((value) => value + 1), LINE_MS)
    return () => window.clearTimeout(timer)
  }, [done, revealed])

  return (
    <div className="flex w-full flex-col items-center gap-8">
      <AnimatePresence mode="wait" initial={false}>
        {!revealed ? (
          <motion.div
            key="armando"
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -12 }}
            transition={{ duration: 0.25, ease: EASE }}
            className="flex w-full flex-col gap-6"
          >
            <h1 className="text-title font-medium tracking-[-0.03em] text-text">Armando tu semana</h1>
            <ol className="flex flex-col gap-3 text-left" aria-live="polite">
              {lines.slice(0, done + 1).map((line, index) => {
                const finished = index < done
                return (
                  <motion.li
                    key={line}
                    initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, ease: EASE }}
                    className="flex items-center gap-3"
                  >
                    <span
                      className={cn(
                        'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 ease-out',
                        finished ? 'border-accent bg-accent text-ink' : 'border-lineStrong text-muted',
                      )}
                    >
                      {finished ? (
                        <motion.span
                          initial={reduceMotion ? false : { scale: 0 }}
                          animate={{ scale: 1 }}
                          transition={{ type: 'spring', stiffness: 500, damping: 22 }}
                        >
                          <Check size={14} aria-hidden="true" />
                        </motion.span>
                      ) : (
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                      )}
                    </span>
                    <span className={cn('text-body', finished ? 'text-text' : 'text-muted')}>{line}</span>
                  </motion.li>
                )
              })}
            </ol>
          </motion.div>
        ) : (
          <motion.div
            key="revelacion"
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3 }}
            className="flex w-full flex-col items-center gap-7"
          >
            <div className="relative flex items-center justify-center">
              {/* Un pulso cuando el aro termina de llenarse: el momento de "tu semana cabe". */}
              {!reduceMotion && (
                <motion.span
                  aria-hidden="true"
                  className={cn('absolute inset-0 rounded-full border-2', overloaded ? 'border-warn' : 'border-accent')}
                  initial={{ scale: 1, opacity: 0 }}
                  animate={{ scale: [1, 1.35], opacity: [0.6, 0] }}
                  transition={{ delay: 1.1, duration: 0.9, ease: 'easeOut' }}
                />
              )}
              <motion.div
                initial={reduceMotion ? false : { scale: 0.92 }}
                animate={reduceMotion ? undefined : { scale: [0.92, 1, 1.04, 1] }}
                transition={{ duration: 1.4, times: [0, 0.4, 0.8, 1], ease: EASE }}
              >
                <CapacityRing value={percent} overloaded={overloaded} size="lg" label="Carga de tu semana">
                  <span
                    className={cn(
                      'measured flex items-baseline text-[36px] leading-none tracking-[-0.04em]',
                      overloaded ? 'text-warn' : 'text-text',
                    )}
                  >
                    {Math.round(percent)}
                    <span className="text-subtitle text-muted">%</span>
                  </span>
                </CapacityRing>
              </motion.div>
            </div>

            <ol className="grid w-full grid-cols-7 gap-1" aria-label="Tu semana, día por día">
              {days.map((day, index) => {
                const date = toDate(`${day.dateISO}T12:00:00`)
                return (
                  <motion.li
                    key={day.dateISO}
                    initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.25 + index * 0.1, duration: 0.35, ease: EASE }}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <span className={cn('text-micro', index === 0 ? 'font-medium text-accent' : 'text-muted')}>
                      {DAY_INITIAL[date.getDay()]}
                    </span>
                    <CapacityRing value={day.percent} overloaded={day.overloaded} size="sm" decorative />
                    <span className={cn('measured text-micro', day.overloaded ? 'text-warn' : 'text-muted')}>
                      {day.percent}
                    </span>
                  </motion.li>
                )
              })}
            </ol>

            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 1, duration: 0.4, ease: EASE }}
              className="flex w-full flex-col items-center gap-6 text-center"
            >
              <div className="flex flex-col gap-2">
                <h1 className="text-title font-medium tracking-[-0.03em] text-text">Tu semana está lista</h1>
                <p className="text-body text-muted">{summary}</p>
              </div>
              <div className="flex w-full flex-col gap-2">
                <Button variant="primary" size="lg" fullWidth onClick={onDone}>
                  Se ve bien
                </Button>
                <Button variant="ghost" fullWidth onClick={onAdjust}>
                  Ajustar mis respuestas
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
