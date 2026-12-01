import { useAppStore } from '@/store/useAppStore'
import { getUserId } from './cloud/supabase'
import { MODE_LABEL } from './travel'
import { estimateTrip } from './travel/cache'
import type { Place, PlaceKind, TransportModeId } from './types'

/**
 * Lugares que se relacionan solos y traslados que se calculan una vez (docs/06 §1b): la primera
 * vez que algo va a un lugar sin medio elegido, Aura pregunta "¿en qué vas a ir?", calcula con
 * Maps cuánto tardas desde casa y lo guarda en el lugar. Desde ahí, el motor aparta el viaje y
 * los avisos dicen a qué hora salir.
 */

export const TRIP_OPTIONS: Array<{ label: string; mode: TransportModeId }> = [
  { label: 'Coche', mode: 'coche' },
  { label: 'Moto', mode: 'moto' },
  { label: 'Transporte', mode: 'transporte' },
  { label: 'Caminando', mode: 'pie' },
  { label: 'Bici', mode: 'bici' },
]

const ACTIVITY_PLACE: Array<[PlaceKind, RegExp]> = [
  ['gimnasio', /\b(?:gimnasio|gym|gimnacio|pesas|entrenar|entrenamiento|crossfit|box)\b/],
  ['escuela', /\b(?:escuela|universidad|uni|facultad|facu|prepa|clases?|colegio)\b/],
  ['trabajo', /\b(?:trabajo|oficina|chamba|turno)\b/],
]

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

/** El lugar guardado de una actividad: "Ir al gimnasio" → tu Gimnasio (por nombre, apodo o tipo). */
export function placeForActivity(text: string, places: Place[]): Place | undefined {
  const folded = fold(text)
  const byName = places.find((place) =>
    [place.name, ...(place.aliases ?? [])].some((name) => {
      const clean = fold(name).trim()
      return clean.length > 2 && new RegExp(`\\b${clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(folded)
    }),
  )
  if (byName) return byName.kind === 'casa' ? undefined : byName
  for (const [kind, pattern] of ACTIVITY_PLACE) {
    if (!pattern.test(folded)) continue
    const matches = places.filter((place) => place.kind === kind)
    if (matches.length === 1) return matches[0]
  }
  return undefined
}

/** ¿Hay que preguntar en qué va? (un lugar que no es casa y sin medio elegido). */
export function needsTripMode(place: Place | undefined): place is Place {
  return Boolean(place && place.kind !== 'casa' && !place.mode)
}

const TO_PLACE: Partial<Record<PlaceKind, string>> = { escuela: 'a la escuela', trabajo: 'al trabajo', gimnasio: 'al gimnasio' }

/** "a la escuela", "al trabajo" o "a «Casa de mi abuela»". */
export function toPlace(place: Place): string {
  return TO_PLACE[place.kind] ?? `a «${place.name}»`
}

/** "caminando", "en coche", "en transporte público". */
export function modeText(mode: TransportModeId): string {
  return mode === 'pie' ? 'caminando' : `en ${MODE_LABEL[mode]}`
}

export interface TripResult {
  /** Minutos desde casa (null si no tienes casa guardada). */
  minutes: number | null
  source: 'google' | 'reglas'
}

/** Guarda en qué vas a ese lugar y, si hay casa, cuánto tardas desde ahí (una consulta a Maps). */
export async function saveTripMode(placeId: string, mode: TransportModeId): Promise<TripResult> {
  const store = useAppStore.getState()
  store.updatePlace(placeId, { mode })
  const place = store.places.find((item) => item.id === placeId)
  const home = store.places.find((item) => item.kind === 'casa')
  if (!place || !home) return { minutes: null, source: 'reglas' }
  const estimate = await estimateTrip(home, { ...place, mode }, mode, {
    userId: await getUserId(),
    defaultBufferMin: store.profile.travelBufferMin,
  })
  useAppStore.getState().updatePlace(placeId, { mode, travelMin: estimate.minutes })
  return estimate
}

/** "Listo: vas al gimnasio caminando, 12 min desde tu casa. Te aviso cuándo salir." */
export function tripSavedLine(place: Place, mode: TransportModeId, result: TripResult): string {
  if (result.minutes === null) return `Listo, vas ${toPlace(place)} ${modeText(mode)}.`
  return `Listo, vas ${toPlace(place)} ${modeText(mode)}: ${result.minutes} min desde tu casa${result.source === 'google' ? ' según Maps' : ''}. Te aviso cuándo salir.`
}
