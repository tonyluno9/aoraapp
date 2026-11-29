import { cn } from '@/lib/cn'

interface AppIconProps {
  size?: number
  className?: string
}

/** Azul del logo; el mismo de marca/logo-aora.svg. */
export const LOGO_BLUE = '#2563EB'

/** Anillo completo (la mitad vacía). */
const TRACK = 'M256 44a212 212 0 1 1 0 424a212 212 0 1 1 0-424ZM256 116a140 140 0 1 0 0 280a140 140 0 1 0 0-280Z'
/** Mitad llena, con puntas redondas. */
const ARC = 'M256 44A212 212 0 0 1 256 468A36 36 0 0 1 256 396A140 140 0 0 0 256 116A36 36 0 0 1 256 44Z'

/** Logo de AORA: el círculo lleno a la mitad, en azul. */
export function AppIcon({ size = 32, className }: AppIconProps) {
  return (
    <svg
      className={cn('shrink-0', className)}
      width={size}
      height={size}
      viewBox="0 0 512 512"
      aria-hidden="true"
    >
      {/* La mitad vacía es el mismo azul, tenue: se ve bien en modo claro y oscuro. */}
      <path fill={LOGO_BLUE} fillOpacity={0.22} fillRule="evenodd" d={TRACK} />
      <path fill={LOGO_BLUE} d={ARC} />
    </svg>
  )
}
