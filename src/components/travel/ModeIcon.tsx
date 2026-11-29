import { Bike, Bus, Car, Footprints, Gauge } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { TransportModeId } from '@/lib/types'

export const MODE_ICON: Record<TransportModeId, LucideIcon> = {
  coche: Car,
  moto: Gauge,
  transporte: Bus,
  bici: Bike,
  pie: Footprints,
}

export function ModeIcon({ mode, size = 14, className }: { mode: TransportModeId; size?: number; className?: string }) {
  const Icon = MODE_ICON[mode]
  return <Icon size={size} aria-hidden="true" className={className} />
}

/** "Google Maps" es requisito de atribución; "estimado" cuando sale de la regla. */
export function sourceLabel(source: 'maps' | 'estimado'): string {
  return source === 'maps' ? 'Google Maps' : 'estimado'
}
