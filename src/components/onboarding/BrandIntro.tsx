import { useEffect, useId, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { ListeningRing } from '@/components/brand/ListeningRing'

const EASE = [0.16, 1, 0.3, 1] as const

/**
 * La entrada de la bienvenida: el aro del logo se dibuja, la mitad se llena con el degradado del
 * estilo y "AORA" sube letra por letra. Una sola vez, sin bucles; con menos movimiento, quieto.
 * Con `talking`, al terminar la entrada el aro se queda como el de la voz: mientras AORA habla,
 * se llena y se vacía con su voz (docs/15-voz.md §5); callada, es el logo.
 */
export function BrandIntro({ size = 132, talking }: { size?: number; talking?: boolean }) {
  const reduceMotion = useReducedMotion()
  const gradientId = `intro-${useId().replace(/:/g, '')}`
  const still = Boolean(reduceMotion)
  // El aro que habla toma el lugar del dibujado cuando la entrada ya terminó (se ven iguales).
  const [introDone, setIntroDone] = useState(still)
  useEffect(() => {
    if (talking === undefined || introDone) return
    const timer = window.setTimeout(() => setIntroDone(true), 1500)
    return () => window.clearTimeout(timer)
  }, [talking, introDone])
  const voiceRing = talking !== undefined && introDone

  return (
    <div className="flex flex-col items-center gap-5" aria-hidden="true">
      {voiceRing ? (
        <ListeningRing size={size} live={talking} source="voz" />
      ) : (
      <svg width={size} height={size} viewBox="0 0 512 512" className="overflow-visible">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: 'rgb(var(--accent))' }} />
            <stop offset="100%" style={{ stopColor: 'rgb(var(--accent-2))' }} />
          </linearGradient>
        </defs>
        {/* La pista se traza completa. */}
        <motion.circle
          cx={256}
          cy={256}
          r={176}
          fill="none"
          strokeWidth={72}
          style={{ stroke: 'rgb(var(--accent) / 0.22)' }}
          transform="rotate(-90 256 256)"
          initial={still ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.9, ease: EASE }}
        />
        {/* Y la mitad se llena: el logo. */}
        <motion.circle
          cx={256}
          cy={256}
          r={176}
          fill="none"
          strokeWidth={72}
          strokeLinecap="round"
          stroke={`url(#${gradientId})`}
          transform="rotate(-90 256 256)"
          initial={still ? false : { pathLength: 0 }}
          animate={{ pathLength: 0.5 }}
          transition={{ delay: 0.55, type: 'spring', stiffness: 70, damping: 14 }}
        />
      </svg>
      )}
      <span className="flex gap-[0.22em] text-subtitle font-medium text-text">
        {'AORA'.split('').map((letter, index) => (
          <motion.span
            key={index}
            initial={still ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.9 + index * 0.07, duration: 0.4, ease: EASE }}
          >
            {letter}
          </motion.span>
        ))}
      </span>
    </div>
  )
}
