import { useEffect, useId, useRef } from 'react'
import { subscribeLevel } from '@/lib/voice/level'
import { subscribeSpeechLevel } from '@/lib/voice/speechLevel'
import { fakeVoiceLevel } from '@/lib/tourDemo'
import { cn } from '@/lib/cn'

interface ListeningRingProps {
  size?: number
  /** Escuchando: el arco sigue el volumen. Si no, es el logo quieto (la mitad llena). */
  live?: boolean
  /** Oyó «ahora»: la pista se enciende para que se note que está tomando el pedido. */
  awake?: boolean
  /** De quién es la voz que lo mueve: el micrófono (por defecto) o AORA hablando. */
  source?: 'mic' | 'voz'
  /** Tutorial: se mueve con una voz inventada, como si escuchara (src/lib/tourDemo.ts). */
  demo?: boolean
  /** Pensando (le preguntó a Haiku): el aro se llena y se vacía en bucle, como cargando. */
  thinking?: boolean
  className?: string
}

/** Las mismas medidas del logo (AppIcon): anillo de radio 176 y 72 de grueso en 512. */
const RADIUS = 176
const STROKE = 72
/** Una vuelta de "pensando": se llena en el 60 % y se vacía en el resto. */
const THINK_MS = 1600

/**
 * El logo de AORA hecho micrófono (docs/09 §4.4): el círculo se llena con la voz. En silencio
 * queda un punto; mientras más fuerte se oye, más se llena. Quieto, es el logo: la mitad llena.
 */
export function ListeningRing({
  size = 32,
  live = false,
  awake = false,
  source = 'mic',
  demo = false,
  thinking = false,
  className,
}: ListeningRingProps) {
  const gradientId = `aro-voz-${useId().replace(/:/g, '')}`
  const arcRef = useRef<SVGCircleElement | null>(null)

  useEffect(() => {
    const arc = arcRef.current
    if (!arc) return
    if (demo) {
      let frame = 0
      const tick = (now: number) => {
        arc.style.strokeDasharray = `${Math.round(fakeVoiceLevel(now) * 1000) / 10} 100`
        frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
      return () => {
        cancelAnimationFrame(frame)
        arc.style.strokeDasharray = '50 100'
      }
    }
    // Pensando: el aro se llena (0 → 100) y luego se vacía hacia adelante, en bucle. Con menos
    // movimiento se queda como el logo.
    if (thinking && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      let frame = 0
      const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
      const tick = (now: number) => {
        const t = (now % THINK_MS) / THINK_MS
        if (t < 0.6) {
          arc.style.strokeDasharray = `${(ease(t / 0.6) * 100).toFixed(1)} 100`
          arc.style.strokeDashoffset = '0'
        } else {
          arc.style.strokeDasharray = '100 100'
          arc.style.strokeDashoffset = `${(-ease((t - 0.6) / 0.4) * 100).toFixed(1)}`
        }
        frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
      return () => {
        cancelAnimationFrame(frame)
        arc.style.strokeDasharray = '50 100'
        arc.style.strokeDashoffset = '0'
      }
    }
    // Quieto: el logo (la mitad llena).
    if (!live || thinking) {
      arc.style.strokeDasharray = '50 100'
      return
    }
    const subscribe = source === 'voz' ? subscribeSpeechLevel : subscribeLevel
    return subscribe((level) => {
      // Un punto en silencio (0) hasta el círculo completo (100) con la voz fuerte.
      const fill = Math.round(Math.min(100, level * 100) * 10) / 10
      arc.style.strokeDasharray = `${fill} 100`
    })
  }, [live, source, demo, thinking])

  return (
    <svg
      className={cn('shrink-0 overflow-visible', className)}
      width={size}
      height={size}
      viewBox="0 0 512 512"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: 'rgb(var(--accent))' }} />
          <stop offset="100%" style={{ stopColor: 'rgb(var(--accent-2))' }} />
        </linearGradient>
      </defs>
      <circle
        cx={256}
        cy={256}
        r={RADIUS}
        fill="none"
        strokeWidth={STROKE}
        style={{ stroke: `rgb(var(--accent) / ${awake ? 0.45 : 0.22})` }}
        className="transition-[stroke] duration-150 ease-out"
      />
      <circle
        ref={arcRef}
        cx={256}
        cy={256}
        r={RADIUS}
        fill="none"
        strokeWidth={STROKE}
        strokeLinecap="round"
        pathLength={100}
        stroke={`url(#${gradientId})`}
        transform="rotate(-90 256 256)"
        style={{ strokeDasharray: '50 100' }}
      />
    </svg>
  )
}
