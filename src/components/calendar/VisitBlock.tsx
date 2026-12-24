import { MapPin } from 'lucide-react'
import type { Visit } from '@/lib/location/visits'
import { visitMinutes } from '@/lib/location/visits'
import { useVisitActions } from '@/components/visits/useVisitActions'
import { formatDuration, formatTime } from '@/lib/dates'

interface VisitBlockProps {
  visit: Visit
  placeName: string | null
  top: number
  height: number
  widthPct: number
  leftPct: number
}

/** Un lugar en el que estuviste sin planearlo: gris y punteado hasta que lo confirmas. */
export function VisitBlock({ visit, placeName, top, height, widthPct, leftPct }: VisitBlockProps) {
  const { confirm } = useVisitActions()
  const when = formatTime(new Date(visit.startAt))
  const name = placeName ?? '¿Dónde estabas?'
  return (
    <button
      type="button"
      onClick={() => confirm(visit)}
      aria-label={`Visita sin confirmar: ${placeName ?? 'lugar sin nombre'}, ${when}, ${formatDuration(visitMinutes(visit))}. ${placeName ? 'Confirmar' : 'Ponerle nombre'}`}
      className="absolute z-10 flex flex-col overflow-hidden rounded-card border border-dashed border-muted bg-line px-2 py-1 text-left text-micro text-text transition-colors duration-150 ease-out hover:border-accent hover:text-text focus-visible:ring-inset focus-visible:ring-offset-0"
      style={{ top, height: Math.max(height, 26), width: `calc(${widthPct}% - 4px)`, left: `calc(${leftPct}% + 2px)` }}
    >
      <span className="flex items-center gap-1 truncate">
        <MapPin size={10} className="shrink-0" aria-hidden="true" />
        <span className="truncate">{name}</span>
      </span>
      {height >= 40 && <span className="truncate">Toca para {placeName ? 'confirmar' : 'nombrarlo'}</span>}
    </button>
  )
}
