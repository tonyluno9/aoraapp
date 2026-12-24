import { useMemo } from 'react'
import { MapPin } from 'lucide-react'
import { Button } from '@/components/ui'
import { useAppStore } from '@/store/useAppStore'
import { useVisitStore } from '@/store/useVisitStore'
import { visitMinutes, visitSpan, whereHint } from '@/lib/location/visits'
import { dayKey, formatDuration, formatRelativeDay, formatTime } from '@/lib/dates'
import { useVisitActions } from './useVisitActions'

/** Lo que Aura vio y no estaba en tu agenda: se confirma o se descarta con un toque. */
export function VisitsCard({ day }: { day?: Date }) {
  const visits = useVisitStore((state) => state.visits)
  const places = useAppStore((state) => state.places)
  const { confirm, discard } = useVisitActions()
  const key = day ? dayKey(day) : null
  const pending = useMemo(
    () => visits.filter((visit) => visit.status === 'pendiente' && (!key || visitSpan(visit).day === key)).sort((a, b) => b.startAt - a.startAt),
    [visits, key],
  )
  if (!pending.length) return null
  return (
    <section aria-labelledby="visits-title" className="flex flex-col rounded-card border border-dashed border-lineStrong bg-surface px-4">
      <h3 id="visits-title" className="pt-3 text-aux font-medium text-text">
        ¿Registro estas visitas?
      </h3>
      <ul className="flex flex-col divide-y divide-line">
        {pending.map((visit) => {
          const start = new Date(visit.startAt)
          const hint = visit.placeId ? null : whereHint(visit, places)
          return (
            <li key={visit.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <MapPin size={16} className="shrink-0 text-muted" aria-hidden="true" />
              <div className="flex min-w-[180px] flex-1 flex-col">
                <span className="text-aux text-text">{places.find((place) => place.id === visit.placeId)?.name ?? 'Un lugar sin nombre'}</span>
                <span className="text-micro text-muted first-letter:uppercase">
                  {formatRelativeDay(start)} a las {formatTime(start)}, {formatDuration(visitMinutes(visit))}
                  {hint ? `, ${hint}` : ''}
                </span>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => confirm(visit)}>{visit.placeId ? 'Confirmar' : 'Ponerle nombre'}</Button>
                <Button variant="ghost" onClick={() => discard(visit)}>
                  Descartar
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
