import { Bike, Bus, Car, Footprints, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui'
import { cn } from '@/lib/cn'
import { modeText, toPlace } from '@/lib/trips'
import type { Place, TransportModeId } from '@/lib/types'

/** Una moto no tiene ícono propio en lucide: el de coche sirve. */
const OPTIONS: Array<{ mode: TransportModeId; label: string; Icon: LucideIcon }> = [
  { mode: 'coche', label: 'Coche', Icon: Car },
  { mode: 'moto', label: 'Moto', Icon: Car },
  { mode: 'transporte', label: 'Transporte', Icon: Bus },
  { mode: 'pie', label: 'Caminando', Icon: Footprints },
  { mode: 'bici', label: 'Bici', Icon: Bike },
]

/** Frase grabada que hace la pregunta (una por tipo de lugar; si no, la general). */
export function tripLineId(place: Place): string {
  return place.kind === 'escuela' || place.kind === 'trabajo' || place.kind === 'gimnasio' ? `viaje-${place.kind}` : 'viaje-otro'
}

export type TripState =
  | { step: 'pregunta'; place: Place; listening: boolean }
  | { step: 'calculando'; place: Place; mode: TransportModeId }
  | { step: 'listo'; place: Place; mode: TransportModeId; minutes: number | null; source: 'google' | 'reglas' }

interface Props {
  trip: TripState
  /** Antes de mostrar la tarea: la pregunta sola, grande (cómoda en el teléfono). */
  prominent?: boolean
  onSkip?: () => void
  onChoose: (mode: TransportModeId) => void
  /** Ajusta los minutos guardados (±5). */
  onAdjust: (delta: number) => void
}

/**
 * "¿En qué vas a ir a la escuela?" (docs/06 §1b): la primera vez que una tarea va a un lugar sin
 * medio elegido. Con la respuesta se calcula una vez cuánto tardas desde casa y se guarda.
 */
export function TripQuestion({ trip, onChoose, onAdjust, prominent = false, onSkip }: Props) {
  if (trip.step === 'pregunta' && prominent) {
    return (
      <div className="flex flex-col gap-4 py-2">
        <div className="flex flex-col gap-1">
          <p className="text-title font-medium text-text">¿En qué vas a ir {toPlace(trip.place)}?</p>
          <p className="text-aux text-muted">
            {trip.listening ? 'Te escucho…' : 'Lo calculo una vez con Maps y acomodo la tarea con el tiempo de camino.'}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="En qué vas a ir">
          {OPTIONS.map(({ mode, label, Icon }) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChoose(mode)}
              className="flex min-h-[56px] items-center gap-2 rounded-button border border-line bg-surface px-3 text-body text-text transition-colors duration-150 ease-out hover:border-accent active:border-accent"
            >
              <Icon size={18} aria-hidden={true} />
              {label}
            </button>
          ))}
        </div>
        {onSkip && (
          <button type="button" onClick={onSkip} className="self-start text-aux text-muted underline underline-offset-4 hover:text-text">
            Saltar por ahora
          </button>
        )}
      </div>
    )
  }
  if (trip.step === 'pregunta') {
    return (
      <div className="flex flex-col gap-2 rounded-card border border-accent/40 bg-surface p-3">
        <p className="text-aux text-text">¿En qué vas a ir {toPlace(trip.place)}?</p>
        {trip.listening && <p className="text-aux text-muted">Te escucho…</p>}
        <div className="flex flex-wrap gap-2" role="group" aria-label="En qué vas a ir">
          {OPTIONS.map(({ mode, label, Icon }) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChoose(mode)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-aux text-text transition-colors duration-150 ease-out hover:border-accent"
            >
              <Icon size={14} aria-hidden={true} />
              {label}
            </button>
          ))}
        </div>
      </div>
    )
  }
  if (trip.step === 'calculando') {
    return (
      <p role="status" className="rounded-card border border-line bg-surface p-3 text-aux text-muted">
        Calculando cuánto tardas {modeText(trip.mode)} desde tu casa…
      </p>
    )
  }
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-card border border-line bg-surface p-3">
      <p className={cn('text-aux text-text', trip.minutes !== null && 'min-w-0 flex-1')}>
        {trip.minutes === null
          ? `Listo: vas ${toPlace(trip.place)} ${modeText(trip.mode)}.`
          : `Vas ${toPlace(trip.place)} ${modeText(trip.mode)}: ${trip.minutes} min desde tu casa${trip.source === 'google' ? ' (lo calculó Maps)' : ' (estimado)'}. Te aviso cuándo salir.`}
      </p>
      {trip.minutes !== null && (
        <div className="flex items-center gap-1" role="group" aria-label="Ajustar minutos">
          <Button size="sm" variant="ghost" onClick={() => onAdjust(-5)} aria-label="5 minutos menos">
            −5
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onAdjust(5)} aria-label="5 minutos más">
            +5
          </Button>
        </div>
      )}
    </div>
  )
}
