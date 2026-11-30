import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Volume2, VolumeX, X } from 'lucide-react'
import { Button } from '@/components/ui'
import { useAppStore } from '@/store/useAppStore'
import { useUIStore, type TourDemo } from '@/store/useUIStore'
import { preloadLines, speakLine, stopSpeaking } from '@/lib/voice/speak'
import { cn } from '@/lib/cn'

/**
 * El tutorial guiado (docs/09 §4.6): un reflector que ilumina cada parte de la app, con el
 * texto que entra palabra por palabra y la voz de AORA. Se avanza tocando lo iluminado o con
 * "Siguiente". Sale solo la primera vez en Inicio y se repite desde Ajustes → Tutorial. Al final
 * ofrece la personalización profunda.
 */

interface Step {
  /** Frase grabada (src/lib/voice/frases.json) con el mismo texto. */
  line: string
  /** Elementos con `data-tour` a iluminar; se usa el primero que se vea. Vacío: al centro. */
  targets: string[]
  title: string
  text: string
  /** Lo que hace la parte iluminada mientras se explica (src/lib/tourDemo.ts). */
  demo?: TourDemo
}

const STEPS: Step[] = [
  {
    line: 'tour-inicio',
    targets: ['semana-panel'],
    title: 'Este es tu inicio',
    text: 'Aquí ves cómo va tu semana: cuánto llevas y lo que viene.',
    demo: 'pulso',
  },
  {
    line: 'tour-aro',
    targets: ['semana-panel'],
    title: 'El aro te avisa',
    text: 'Si pasa de 100%, tu semana está saturada: se pone naranja y te propongo qué mover.',
    demo: 'saturada',
  },
  {
    line: 'tour-aura',
    targets: ['aura', 'aura-pill'],
    title: 'Esta es Aura',
    text: 'Tócala para hablarle. Si la dejas activada, te escucha mientras la app está abierta: di «Aura» y lo que necesitas.',
    demo: 'escucha',
  },
  {
    line: 'tour-escribir',
    targets: ['escribir'],
    title: 'También puedes escribir',
    text: 'Escribe lo que tienes y lo acomodo igual.',
    demo: 'escribe',
  },
  {
    line: 'tour-sigue',
    targets: ['lo-que-sigue'],
    title: 'Lo que sigue',
    text: 'Aquí aparece tu próxima tarea, y a qué hora salir si te tienes que mover.',
  },
  {
    line: 'tour-calendario',
    targets: ['nav-semana'],
    title: 'Tu calendario',
    text: 'Toca Calendario para ver tu día, tu semana o tu mes. O pídeselo a Aura: «Aura, muéstrame mi semana».',
  },
  {
    line: 'tour-pendientes',
    targets: ['nav-pendientes'],
    title: 'Pendientes',
    text: 'Lo que no cupo queda aquí, y con un toque lo acomodo.',
  },
  {
    line: 'tour-tu',
    targets: ['nav-ajustes'],
    title: 'Tú',
    text: 'Tu horario, tu sueño, tus lugares, los colores y la voz de Aura.',
  },
  {
    line: 'tour-fin',
    targets: [],
    title: '¿Personalizamos más a fondo?',
    text: 'Tu edad, dónde vives, tus lugares y tus horas de más energía. Así acomodo todavía mejor.',
  },
]

const PAD = 8
const EASE = [0.16, 1, 0.3, 1] as const

interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** El primer elemento visible con alguno de esos `data-tour`. */
function findTarget(targets: string[]): HTMLElement | null {
  for (const name of targets) {
    for (const element of Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`))) {
      const rect = element.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) return element
    }
  }
  return null
}

function boxOf(element: HTMLElement | null): Box | null {
  if (!element) return null
  const rect = element.getBoundingClientRect()
  return { x: rect.left - PAD, y: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }
}

export function Tour() {
  const open = useUIStore((state) => state.tourOpen)
  const setTour = useUIStore((state) => state.setTour)
  const setDeepSetup = useUIStore((state) => state.setDeepSetup)
  const setTourDemo = useUIStore((state) => state.setTourDemo)
  const setTourDone = useAppStore((state) => state.setTourDone)
  const voiceReplies = useAppStore((state) => state.voiceReplies)
  const reduceMotion = useReducedMotion()
  const [index, setIndex] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [muted, setMuted] = useState(!voiceReplies)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const step = STEPS[index]
  const last = index === STEPS.length - 1

  const close = useCallback(
    (thenDeepSetup = false) => {
      stopSpeaking()
      setTour(false)
      setTourDone(true)
      setIndex(0)
      if (thenDeepSetup) setDeepSetup(true)
    },
    [setDeepSetup, setTour, setTourDone],
  )

  const go = useCallback((next: number) => setIndex(Math.max(0, Math.min(STEPS.length - 1, next))), [])

  useEffect(() => {
    if (open) preloadLines(STEPS.map((item) => item.line))
  }, [open])

  // Dónde está lo que se ilumina: al cambiar de paso, al girar o al desplazarse.
  useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight })
      setBox(boxOf(findTarget(step.targets)))
    }
    const target = findTarget(step.targets)
    target?.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' })
    measure()
    const settle = window.setTimeout(measure, 450)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.clearTimeout(settle)
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [open, step, reduceMotion])

  // La parte iluminada demuestra lo que se explica; empieza cuando el reflector ya llegó.
  useEffect(() => {
    if (!open) return
    setTourDemo(null)
    if (!step.demo) return
    const timer = window.setTimeout(() => setTourDemo(step.demo ?? null), 450)
    return () => window.clearTimeout(timer)
  }, [open, step, setTourDemo])

  // AORA lo dice con su voz.
  useEffect(() => {
    if (!open || muted) return
    const timer = window.setTimeout(() => speakLine(step.line), 250)
    return () => window.clearTimeout(timer)
  }, [open, step, muted])

  // Teclado: flechas para avanzar o regresar; Esc para salir.
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
      else if (event.key === 'ArrowRight' && !last) go(index + 1)
      else if (event.key === 'ArrowLeft') go(index - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, index, last, close, go])

  useEffect(() => {
    if (open) cardRef.current?.focus({ preventScroll: true })
  }, [open, index])

  if (!open || typeof document === 'undefined') return null

  // La tarjeta va abajo de lo iluminado si cabe; si no, arriba. Sin nada que iluminar, al centro.
  const cardBelow = box ? box.y + box.height + 16 + 220 < viewport.height : false
  const cardTop = box ? (cardBelow ? box.y + box.height + 16 : Math.max(16, box.y - 16 - 220)) : null
  const words = step.text.split(' ')
  const spring = reduceMotion ? { duration: 0 } : { type: 'spring' as const, stiffness: 170, damping: 24 }

  return createPortal(
    <div className="fixed inset-0 z-[80]" role="presentation">
      {/* Oscurece todo menos lo iluminado (una máscara: el hueco se mueve de paso a paso). */}
      <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <mask id="tour-hueco">
            <rect width="100%" height="100%" fill="white" />
            {box && (
              <motion.rect
                initial={false}
                animate={{ x: box.x, y: box.y, width: box.width, height: box.height }}
                transition={spring}
                rx={18}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect width="100%" height="100%" style={{ fill: 'rgb(var(--scrim) / 0.74)' }} mask="url(#tour-hueco)" />
        {box && (
          <motion.rect
            initial={false}
            animate={{ x: box.x, y: box.y, width: box.width, height: box.height }}
            transition={spring}
            rx={18}
            fill="none"
            strokeWidth={2}
            style={{ stroke: 'rgb(var(--accent))' }}
          />
        )}
      </svg>

      {/* Tocar lo iluminado avanza (sin abrir lo de abajo). */}
      {box && !last && (
        <button
          type="button"
          aria-label="Siguiente"
          onClick={() => go(index + 1)}
          className="absolute cursor-pointer rounded-[18px] focus-visible:ring-offset-0"
          style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
        >
          {!reduceMotion && (
            <motion.span
              aria-hidden="true"
              className="absolute inset-0 rounded-[18px] border-2 border-accent"
              initial={{ opacity: 0.7, scale: 1 }}
              animate={{ opacity: 0, scale: 1.06 }}
              transition={{ duration: 1.4, repeat: 2, ease: 'easeOut' }}
            />
          )}
        </button>
      )}

      {/* El contenedor pone la tarjeta en su lugar; la tarjeta solo se anima (no se pisan los transform). */}
      <div
        className={cn('pointer-events-none absolute inset-x-0 flex justify-center px-4', cardTop === null && 'inset-y-0 items-center')}
        style={cardTop !== null ? { top: cardTop } : undefined}
      >
      <AnimatePresence mode="wait">
        <motion.div
          key={step.line}
          ref={cardRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="tour-titulo"
          aria-describedby="tour-texto"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
          transition={{ duration: 0.25, ease: EASE }}
          className="pointer-events-auto flex w-full max-w-[420px] flex-col gap-4 rounded-card border border-line bg-elevated p-5 shadow-modal focus:outline-none"
        >
          <div className="flex items-start justify-between gap-3">
            <h2 id="tour-titulo" className="pt-1.5 text-subtitle font-medium tracking-[-0.01em] text-text">
              {step.title}
            </h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  if (!muted) stopSpeaking()
                  setMuted(!muted)
                }}
                aria-label={muted ? 'Activar la voz' : 'Silenciar la voz'}
                className="flex h-10 w-10 items-center justify-center rounded-full text-muted transition-colors duration-150 ease-out hover:bg-surface hover:text-text"
              >
                {muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
              </button>
              <button
                type="button"
                onClick={() => close()}
                aria-label="Salir del tutorial"
                className="flex h-10 w-10 items-center justify-center rounded-full text-muted transition-colors duration-150 ease-out hover:bg-surface hover:text-text"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* El texto entra palabra por palabra. */}
          <p id="tour-texto" className="text-body text-text">
            {words.map((word, position) => (
              <motion.span
                key={`${step.line}-${position}`}
                initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 + position * 0.035, duration: 0.25, ease: EASE }}
                className="inline-block"
              >
                {word}&nbsp;
              </motion.span>
            ))}
          </p>

          {last ? (
            <div className="flex flex-col gap-2">
              <Button variant="primary" fullWidth onClick={() => close(true)}>
                Sí, personalizar
              </Button>
              <Button variant="ghost" fullWidth onClick={() => close()}>
                Ahora no
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <Button variant="ghost" size="sm" onClick={() => go(index - 1)} disabled={index === 0}>
                Atrás
              </Button>
              <span className="measured text-micro text-muted" aria-label={`Paso ${index + 1} de ${STEPS.length}`}>
                {index + 1}/{STEPS.length}
              </span>
              <Button variant="primary" size="sm" onClick={() => go(index + 1)}>
                Siguiente
              </Button>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
      </div>
    </div>,
    document.body,
  )
}
