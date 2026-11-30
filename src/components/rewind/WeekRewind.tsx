import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, animate, motion, useReducedMotion } from 'framer-motion'
import { Download, RotateCcw, Share2, X } from 'lucide-react'
import { AppIcon } from '@/components/brand/AppIcon'
import { Button, useToast } from '@/components/ui'
import {
  compactDuration,
  dayName,
  focusComparison,
  rangeLabel,
  sleepHeadline,
  type WeekRewind as WeekRewindData,
} from '@/lib/weekRewind'
import { DAY_INITIAL, formatDuration, toDate } from '@/lib/dates'
import { cn } from '@/lib/cn'
import { downloadCard, renderShareCard, shareCard } from './shareCard'

const EASE = [0.16, 1, 0.3, 1] as const

interface WeekRewindProps {
  rewind: WeekRewindData
  onClose: () => void
}

type SlideId = 'inicio' | 'actividades' | 'favorito' | 'mejor-dia' | 'concentracion' | 'sueno' | 'cierre' | 'compartir'

const SLIDES: SlideId[] = ['inicio', 'actividades', 'favorito', 'mejor-dia', 'concentracion', 'sueno', 'cierre', 'compartir']

/**
 * El Rewind de la semana (docs/09 §18): pantallas a pantalla completa que se avanzan tocando,
 * como historias. Cada una dice una cifra dentro del aro de la marca. Al final, la tarjeta
 * para compartir. Toca a la derecha (o flecha derecha) para avanzar, a la izquierda para
 * volver, Esc para salir. Con menos movimiento, las pantallas solo se funden.
 */
export function WeekRewind({ rewind, onClose }: WeekRewindProps) {
  const reduceMotion = useReducedMotion() ?? false
  const [index, setIndex] = useState(0)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const titleId = useId()
  const slide = SLIDES[index]
  const last = index === SLIDES.length - 1

  const next = useCallback(() => setIndex((value) => Math.min(SLIDES.length - 1, value + 1)), [])
  const back = useCallback(() => setIndex((value) => Math.max(0, value - 1)), [])

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialogRef.current?.focus()
    return () => {
      document.body.style.overflow = overflow
      previousFocus?.focus?.()
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      else if (event.key === 'ArrowRight') next()
      else if (event.key === 'ArrowLeft') back()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [next, back, onClose])

  const accentSlide = slide === 'cierre'

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      className={cn(
        'fixed inset-0 z-50 flex justify-center overflow-hidden outline-none transition-colors duration-300 ease-out',
        accentSlide ? 'bg-accent text-ink' : 'bg-ink text-text',
      )}
    >
      <h2 id={titleId} className="sr-only">
        Rewind de tu semana, del {rangeLabel(rewind.start, rewind.end)}
      </h2>
      {accentSlide && <div aria-hidden="true" className="bg-accent-gradient absolute inset-0" />}

      {/* Zonas para tocar, de todo el ancho: izquierda vuelve, derecha avanza (en la última no hay derecha). */}
      <button
        type="button"
        aria-label="Pantalla anterior"
        onClick={back}
        disabled={index === 0}
        className="absolute inset-y-0 left-0 z-10 w-1/3 cursor-default outline-none focus-visible:ring-inset focus-visible:ring-offset-0"
      />
      {!last && (
        <button
          type="button"
          aria-label="Siguiente pantalla"
          onClick={next}
          className="absolute inset-y-0 right-0 z-10 w-2/3 cursor-default outline-none focus-visible:ring-inset focus-visible:ring-offset-0"
        />
      )}

      {/* La columna deja pasar los toques a las zonas; solo sus controles los reciben. */}
      <div className="pointer-events-none relative z-20 flex h-[100dvh] w-full max-w-md flex-col px-5 pb-6 pt-[max(16px,env(safe-area-inset-top))]">
        {/* Avance: un tramo por pantalla. */}
        <div className="flex items-center gap-3">
          <ol className="flex flex-1 gap-1" aria-label={`Pantalla ${index + 1} de ${SLIDES.length}`}>
            {SLIDES.map((id, position) => (
              <li key={id} className={cn('h-1 flex-1 overflow-hidden rounded-full', accentSlide ? 'bg-ink/25' : 'bg-text/15')}>
                <motion.span
                  className={cn('block h-full origin-left rounded-full', accentSlide ? 'bg-ink' : 'bg-text')}
                  initial={false}
                  animate={{ scaleX: position <= index ? 1 : 0 }}
                  transition={{ duration: reduceMotion ? 0 : 0.35, ease: EASE }}
                />
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar el Rewind"
            className={cn(
              'pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors duration-150 ease-out',
              accentSlide ? 'text-ink hover:bg-ink/10' : 'text-muted hover:bg-surface hover:text-text',
            )}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="relative flex flex-1 flex-col" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            <motion.section
              key={slide}
              className={cn('flex flex-1 flex-col justify-center gap-6 py-8', last && 'pointer-events-auto')}
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -24 }}
              transition={{ duration: reduceMotion ? 0.12 : 0.32, ease: EASE }}
            >
              <Slide id={slide} rewind={rewind} reduceMotion={reduceMotion} onRestart={() => setIndex(0)} />
            </motion.section>
          </AnimatePresence>
        </div>

        {index === 0 && (
          <p className="relative text-center text-aux text-muted">Toca la pantalla para avanzar</p>
        )}
      </div>
    </div>,
    document.body,
  )
}

// ---------------------------------------------------------------------------
// Pantallas
// ---------------------------------------------------------------------------

interface SlideProps {
  id: SlideId
  rewind: WeekRewindData
  reduceMotion: boolean
  onRestart: () => void
}

function Slide({ id, rewind, reduceMotion, onRestart }: SlideProps) {
  const { totals } = rewind
  switch (id) {
    case 'inicio':
      return (
        <>
          <Rise delay={0} reduceMotion={reduceMotion}>
            <BigRing value={totals.planned > 0 ? (totals.done / totals.planned) * 100 : 0} reduceMotion={reduceMotion}>
              <AppIcon size={72} />
            </BigRing>
          </Rise>
          <Rise delay={0.15} reduceMotion={reduceMotion}>
            <h3 className="text-[44px] font-medium leading-[1.05] tracking-[-0.03em]">Así fue tu semana</h3>
            <p className="mt-3 text-body text-muted">Del {rangeLabel(rewind.start, rewind.end)}</p>
          </Rise>
        </>
      )

    case 'actividades':
      return (
        <>
          <Label reduceMotion={reduceMotion}>Actividades cumplidas</Label>
          <Rise delay={0.1} reduceMotion={reduceMotion}>
            <BigRing value={totals.planned > 0 ? (totals.done / totals.planned) * 100 : 0} reduceMotion={reduceMotion}>
              <CountUp value={totals.done} reduceMotion={reduceMotion} className="measured text-[112px] leading-none tracking-[-0.05em]" />
            </BigRing>
          </Rise>
          <Detail reduceMotion={reduceMotion}>
            De <span className="measured whitespace-nowrap">{totals.planned}</span> que tenías agendadas.
            {totals.done === totals.planned && ' No se te fue ninguna.'}
          </Detail>
        </>
      )

    case 'favorito': {
      const favorite = rewind.favorite
      if (!favorite) return null
      return (
        <>
          <Label reduceMotion={reduceMotion}>{favorite.kind === 'actividad' ? 'Lo que más hiciste' : 'A lo que más tiempo le diste'}</Label>
          <Rise delay={0.1} reduceMotion={reduceMotion}>
            <p className="min-w-0 text-[56px] font-medium leading-[1.02] tracking-[-0.03em] [overflow-wrap:anywhere]">
              {favorite.label}
            </p>
          </Rise>
          <Rise delay={0.2} reduceMotion={reduceMotion}>
            <MiniBar value={totals.focusMin > 0 ? favorite.minutes / totals.focusMin : 0} reduceMotion={reduceMotion} />
          </Rise>
          <Detail reduceMotion={reduceMotion}>
            {favorite.kind === 'actividad'
              ? `${favorite.count} veces, ${formatDuration(favorite.minutes)} en total.`
              : `${favorite.count} ${favorite.count === 1 ? 'actividad' : 'actividades'}, ${formatDuration(favorite.minutes)} en total.`}{' '}
            {totals.focusMin > 0 && (
              <>
                <span className="measured whitespace-nowrap">{Math.round((favorite.minutes / totals.focusMin) * 100)}%</span> de tu tiempo cumplido.
              </>
            )}
          </Detail>
        </>
      )
    }

    case 'mejor-dia': {
      const best = rewind.bestDay
      if (!best) return null
      const max = Math.max(1, ...rewind.days.map((day) => day.done))
      return (
        <>
          <Label reduceMotion={reduceMotion}>Tu mejor día fue el</Label>
          <Rise delay={0.1} reduceMotion={reduceMotion}>
            <p className="text-[64px] font-medium leading-none tracking-[-0.03em]">{dayName(best.dateISO)}</p>
          </Rise>
          <Rise delay={0.2} reduceMotion={reduceMotion}>
            <ol className="grid h-40 grid-cols-7 items-end gap-2" aria-label="Actividades cumplidas por día">
              {rewind.days.map((day, position) => {
                const isBest = day.dateISO === best.dateISO
                return (
                  <li key={day.dateISO} className="flex h-full flex-col items-center justify-end gap-2">
                    <span className={cn('measured text-aux', isBest ? 'text-text' : 'text-muted')}>{day.done}</span>
                    <span className="flex w-full flex-1 items-end">
                      <motion.span
                        aria-hidden="true"
                        className={cn('block w-full origin-bottom rounded-t-[4px]', isBest ? 'bg-accent-gradient' : 'bg-lineStrong/50')}
                        style={{ height: `${Math.max(4, (day.done / max) * 100)}%` }}
                        initial={reduceMotion ? false : { scaleY: 0 }}
                        animate={{ scaleY: 1 }}
                        transition={{ duration: 0.5, delay: 0.25 + position * 0.05, ease: EASE }}
                      />
                    </span>
                    <span className={cn('text-micro', isBest ? 'font-medium text-accent' : 'text-muted')}>
                      {DAY_INITIAL[toDate(`${day.dateISO}T12:00:00`).getDay()]}
                      <span className="sr-only"> {dayName(day.dateISO)}</span>
                    </span>
                  </li>
                )
              })}
            </ol>
          </Rise>
          <Detail reduceMotion={reduceMotion}>
            <span className="measured whitespace-nowrap">{best.done}</span> {best.done === 1 ? 'actividad' : 'actividades'} y{' '}
            <span className="measured whitespace-nowrap">{formatDuration(best.doneMin)}</span> cumplidos.
          </Detail>
        </>
      )
    }

    case 'concentracion': {
      const comparison = focusComparison(rewind)
      return (
        <>
          <Label reduceMotion={reduceMotion}>Horas de concentración</Label>
          <Rise delay={0.1} reduceMotion={reduceMotion}>
            <BigRing value={totals.plannedMin > 0 ? (totals.focusMin / totals.plannedMin) * 100 : 0} reduceMotion={reduceMotion}>
              <span className="measured text-[60px] leading-none tracking-[-0.04em]">{compactDuration(totals.focusMin)}</span>
            </BigRing>
          </Rise>
          <Detail reduceMotion={reduceMotion}>
            Tiempo que le dedicaste a lo que terminaste, de{' '}
            <span className="measured whitespace-nowrap">{compactDuration(totals.plannedMin)}</span> que tenías planeadas.
            {comparison && <span className="mt-2 block text-text">{comparison}</span>}
          </Detail>
        </>
      )
    }

    case 'sueno': {
      const { sleep } = rewind
      return (
        <>
          <Label reduceMotion={reduceMotion}>Tu sueño</Label>
          <Rise delay={0.1} reduceMotion={reduceMotion}>
            <p className="text-[40px] font-medium leading-[1.08] tracking-[-0.03em]">{sleepHeadline(sleep)}</p>
          </Rise>
          <Rise delay={0.2} reduceMotion={reduceMotion}>
            <ol className="grid grid-cols-7 gap-2" aria-label="Noches de la semana">
              {sleep.nights.map((night, position) => {
                const fill = night.minutes === null ? 0 : Math.min(100, (night.minutes / sleep.targetMin) * 100)
                const date = toDate(`${night.date}T12:00:00`)
                return (
                  <li key={night.date} className="flex flex-col items-center gap-2">
                    <NightRing fill={fill} ok={night.ok} delay={0.25 + position * 0.06} reduceMotion={reduceMotion} />
                    <span className="text-micro text-muted">
                      {DAY_INITIAL[date.getDay()]}
                      <span className="sr-only">
                        {' '}
                        {dayName(night.date)}: {night.minutes === null ? 'sin registro' : formatDuration(night.minutes)}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ol>
          </Rise>
          <Detail reduceMotion={reduceMotion}>
            {sleep.averageMin === null ? (
              'Registra cómo dormiste en Ajustes, en Sueño, y aquí lo verás la próxima semana.'
            ) : (
              <>
                Promedio de <span className="measured whitespace-nowrap">{formatDuration(sleep.averageMin)}</span> con meta de{' '}
                <span className="measured whitespace-nowrap">{formatDuration(sleep.targetMin)}</span>.
              </>
            )}
          </Detail>
        </>
      )
    }

    case 'cierre':
      return (
        <>
          <Rise delay={0} reduceMotion={reduceMotion}>
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-ink">
              <AppIcon size={40} />
            </span>
          </Rise>
          <Rise delay={0.12} reduceMotion={reduceMotion}>
            <p className="text-[40px] font-medium leading-[1.1] tracking-[-0.03em]">{rewind.closing}</p>
          </Rise>
        </>
      )

    case 'compartir':
      return <ShareSlide rewind={rewind} reduceMotion={reduceMotion} onRestart={onRestart} />
  }
}

function ShareSlide({ rewind, reduceMotion, onRestart }: { rewind: WeekRewindData; reduceMotion: boolean; onRestart: () => void }) {
  const toast = useToast()
  const [blob, setBlob] = useState<Blob | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob])

  useEffect(() => {
    let alive = true
    renderShareCard(rewind)
      .then((value) => alive && setBlob(value))
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [rewind])

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url)
  }, [url])

  const share = async () => {
    if (!blob) return
    setBusy(true)
    const outcome = await shareCard(rewind, blob)
    setBusy(false)
    if (outcome === 'descargada') toast({ message: 'Guardamos la imagen en tus descargas.' })
  }

  return (
    <>
      <Rise delay={0} reduceMotion={reduceMotion}>
        <h3 className="text-subtitle font-medium">Presume tu semana</h3>
      </Rise>
      <Rise delay={0.1} reduceMotion={reduceMotion}>
        <div className="mx-auto aspect-[9/16] h-[min(52dvh,440px)] overflow-hidden rounded-card border border-line bg-surface">
          {url ? (
            <img src={url} alt={`Tarjeta de tu semana: ${rewind.totals.done} actividades cumplidas`} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center px-4 text-center text-aux text-muted">
              {failed ? 'No pudimos crear la imagen en este navegador.' : 'Creando tu tarjeta'}
            </div>
          )}
        </div>
      </Rise>
      <Rise delay={0.2} reduceMotion={reduceMotion}>
        <div className="flex flex-col gap-2">
          <Button variant="primary" size="lg" fullWidth disabled={!blob} loading={busy} onClick={() => void share()}>
            <Share2 size={18} aria-hidden="true" />
            Compartir
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button size="md" disabled={!blob} onClick={() => blob && downloadCard(rewind, blob)}>
              <Download size={16} aria-hidden="true" />
              Descargar
            </Button>
            <Button size="md" onClick={onRestart}>
              <RotateCcw size={16} aria-hidden="true" />
              Ver otra vez
            </Button>
          </div>
        </div>
      </Rise>
    </>
  )
}

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------

function Rise({ children, delay, reduceMotion }: { children: React.ReactNode; delay: number; reduceMotion: boolean }) {
  return (
    <motion.div
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0.12 : 0.45, delay: reduceMotion ? 0 : delay, ease: EASE }}
    >
      {children}
    </motion.div>
  )
}

function Label({ children, reduceMotion }: { children: React.ReactNode; reduceMotion: boolean }) {
  return (
    <Rise delay={0} reduceMotion={reduceMotion}>
      <h3 className="text-body text-muted">{children}</h3>
    </Rise>
  )
}

function Detail({ children, reduceMotion }: { children: React.ReactNode; reduceMotion: boolean }) {
  return (
    <Rise delay={0.3} reduceMotion={reduceMotion}>
      <p className="max-w-sm text-body text-muted">{children}</p>
    </Rise>
  )
}

/** Cuenta de 0 a la cifra; con menos movimiento, la cifra de una vez. */
function CountUp({ value, reduceMotion, className }: { value: number; reduceMotion: boolean; className?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null)
  useEffect(() => {
    const node = ref.current
    if (!node || reduceMotion) return
    const controls = animate(0, value, {
      duration: 0.9,
      delay: 0.15,
      ease: EASE,
      onUpdate: (latest) => {
        node.textContent = String(Math.round(latest))
      },
    })
    return () => controls.stop()
  }, [value, reduceMotion])
  return (
    <span ref={ref} className={className}>
      {value}
    </span>
  )
}

/** El aro de la marca en grande: la pista y el arco con el degradado del estilo. */
function BigRing({ value, children, reduceMotion }: { value: number; children: React.ReactNode; reduceMotion: boolean }) {
  const gradientId = `rewind-${useId().replace(/:/g, '')}`
  const filled = Math.max(0, Math.min(100, value)) / 100
  return (
    <div className="relative mx-auto flex aspect-square w-[min(68vw,280px)] items-center justify-center">
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: 'rgb(var(--accent))' }} />
            <stop offset="100%" style={{ stopColor: 'rgb(var(--accent-2))' }} />
          </linearGradient>
        </defs>
        <circle cx={50} cy={50} r={44} fill="none" strokeWidth={6} className="stroke-line" />
        <motion.circle
          cx={50}
          cy={50}
          r={44}
          fill="none"
          strokeWidth={6}
          strokeLinecap="round"
          stroke={`url(#${gradientId})`}
          transform="rotate(-90 50 50)"
          initial={{ pathLength: reduceMotion ? filled : 0 }}
          animate={{ pathLength: filled }}
          transition={{ duration: reduceMotion ? 0 : 1.1, delay: reduceMotion ? 0 : 0.2, ease: EASE }}
        />
      </svg>
      <span className="relative flex flex-col items-center">{children}</span>
    </div>
  )
}

function NightRing({ fill, ok, delay, reduceMotion }: { fill: number; ok: boolean | null; delay: number; reduceMotion: boolean }) {
  return (
    <svg viewBox="0 0 40 40" className="h-10 w-10" aria-hidden="true">
      <circle cx={20} cy={20} r={16} fill="none" strokeWidth={5} className="stroke-line" />
      {ok !== null && (
        <motion.circle
          cx={20}
          cy={20}
          r={16}
          fill="none"
          strokeWidth={5}
          strokeLinecap="round"
          className={ok ? 'stroke-accent' : 'stroke-warn'}
          transform="rotate(-90 20 20)"
          initial={{ pathLength: reduceMotion ? fill / 100 : 0 }}
          animate={{ pathLength: fill / 100 }}
          transition={{ duration: reduceMotion ? 0 : 0.6, delay: reduceMotion ? 0 : delay, ease: EASE }}
        />
      )}
    </svg>
  )
}

/** Qué parte de lo cumplido se fue al favorito: una barra que crece desde la izquierda. */
function MiniBar({ value, reduceMotion }: { value: number; reduceMotion: boolean }) {
  return (
    <span className="block h-3 w-full overflow-hidden rounded-full bg-line" aria-hidden="true">
      <motion.span
        className="bg-accent-gradient block h-full origin-left rounded-full"
        initial={reduceMotion ? false : { scaleX: 0 }}
        animate={{ scaleX: Math.max(0.02, Math.min(1, value)) }}
        transition={{ duration: 0.8, delay: 0.3, ease: EASE }}
      />
    </span>
  )
}

