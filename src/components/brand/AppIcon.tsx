import { useId } from 'react'
import { cn } from '@/lib/cn'

interface AppIconProps {
  size?: number
  className?: string
}

/** Anillo completo (la mitad vacía). */
const TRACK = 'M256 44a212 212 0 1 1 0 424a212 212 0 1 1 0-424ZM256 116a140 140 0 1 0 0 280a140 140 0 1 0 0-280Z'
/** Mitad llena, con puntas redondas. */
const ARC = 'M256 44A212 212 0 0 1 256 468A36 36 0 0 1 256 396A140 140 0 0 0 256 116A36 36 0 0 1 256 44Z'

/**
 * Logo de AORA: el círculo lleno a la mitad. Toma el color del estilo elegido (azul en
 * Classic, rosa en Sakura…); el logo de marca fijo, en azul, está en marca/logo-aora.svg.
 */
export function AppIcon({ size = 32, className }: AppIconProps) {
  const gradientId = `logo-${useId().replace(/:/g, '')}`
  return (
    <svg
      className={cn('shrink-0', className)}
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
      {/* La mitad vacía es el mismo color, tenue: se ve bien en modo claro y oscuro. */}
      <path style={{ fill: 'rgb(var(--accent) / 0.22)' }} fillRule="evenodd" d={TRACK} />
      <path fill={`url(#${gradientId})`} d={ARC} />
    </svg>
  )
}
