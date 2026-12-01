import type {
  TravelModeId,
  TravelRequest,
  TravelResponse,
} from '../../../supabase/functions/_shared/contracts.ts'
import type { Place, TransportMode, TransportModeId } from '../types'
import { MODE_LABEL, bestMode, isModeAvailable, travelKey, travelMinutes } from '../travel'
import { CLOUD_ENABLED } from '../cloud/mode'
import { callFunction } from '../cloud/functions'
import { rowId } from '../cloud/ids'

/**
 * Caché de traslados del cliente (docs/03-arquitectura.md §7.4, docs/06 §3).
 *
 * En modo nube se llena con la función `travel` (Google Routes con caché en el servidor o
 * reglas si falta la llave). Vive en memoria con un vencimiento corto: el planeador la lee
 * sin red (`getTravelLookup`) y, si no hay dato, usa las reglas de `travel.ts`.
 */

/** Minutos que se confía en un dato de Google antes de volver a pedirlo. */
export const TRAVEL_CACHE_TTL_MS = 30 * 60 * 1000

interface Entry {
  minutes: number
  distanceM: number
  source: 'google' | 'reglas' | 'cache'
  expiresAt: number
}

const entries = new Map<string, Entry>()

/** Lee una entrada vigente (o undefined). */
export function readTravel(fromId: string, toId: string, mode: TransportModeId, now = Date.now()) {
  const entry = entries.get(travelKey(fromId, toId, mode))
  if (!entry) return undefined
  if (entry.expiresAt <= now) {
    entries.delete(travelKey(fromId, toId, mode))
    return undefined
  }
  return entry
}

export function writeTravel(
  fromId: string,
  toId: string,
  mode: TransportModeId,
  value: Omit<Entry, 'expiresAt'>,
  now = Date.now(),
): void {
  entries.set(travelKey(fromId, toId, mode), { ...value, expiresAt: now + TRAVEL_CACHE_TTL_MS })
}

export function clearTravelCache(): void {
  entries.clear()
}

/** Lo que usa el planeador: `${from}|${to}|${modo}` → minutos (solo entradas vigentes). */
export function getTravelLookup(now = Date.now()): Map<string, number> {
  const lookup = new Map<string, number>()
  for (const [key, entry] of entries) {
    if (entry.expiresAt > now) lookup.set(key, entry.minutes)
    else entries.delete(key)
  }
  return lookup
}

/** Medios que la persona puede usar ahora (coche en el taller no cuenta). */
export function usableModes(transport: TransportMode[], date = new Date()): TransportModeId[] {
  return transport.filter((item) => isModeAvailable(item, date)).map((item) => item.mode)
}

export interface PairSummary {
  fromId: string
  toId: string
  fromName: string
  toName: string
  /** Minutos por medio. */
  byMode: Partial<Record<TransportModeId, number>>
  source: 'google' | 'reglas'
}

export interface DistancesResult {
  pairs: PairSummary[]
  source: 'google' | 'reglas'
  /** "De Casa a Gimnasio: 18 min en coche, 35 en transporte público". */
  lines: string[]
  message?: string
}

function summaryLine(pair: PairSummary): string {
  const parts = Object.entries(pair.byMode).map(
    ([mode, minutes], index) =>
      `${minutes} ${index === 0 ? 'min ' : ''}${mode === 'pie' ? 'a pie' : `en ${MODE_LABEL[mode as TransportModeId]}`}`,
  )
  return `De ${pair.fromName} a ${pair.toName}: ${parts.join(', ')}`
}

/**
 * "Calcular traslados entre mis lugares" (onboarding de lugares, docs/06 §2–§3).
 * Modo nube: pide a `travel` todos los pares (ida y vuelta) en los medios disponibles y
 * guarda el resultado en la caché. Modo local o si falla: reglas (línea recta y velocidad
 * del medio, o el traslado por defecto si no hay coordenadas).
 */
export async function computePlaceDistances(
  places: Place[],
  transport: TransportMode[],
  options: { userId?: string | null; defaultBufferMin?: number; call?: typeof callFunction } = {},
): Promise<DistancesResult> {
  const modes = usableModes(transport)
  const usable: TransportModeId[] = modes.length > 0 ? modes : [bestMode(transport, new Date())]
  const pairs: Array<[Place, Place]> = []
  for (const from of places) {
    for (const to of places) if (from.id !== to.id) pairs.push([from, to])
  }
  if (pairs.length === 0) {
    return { pairs: [], source: 'reglas', lines: [], message: 'Guarda al menos dos lugares para calcular traslados.' }
  }

  const call = options.call ?? callFunction
  const userId = options.userId ?? null
  let source: 'google' | 'reglas' = 'reglas'
  let message: string | undefined

  if ((CLOUD_ENABLED || options.call) && userId) {
    // Las filas del servidor usan UUID; se traduce de ida y de vuelta.
    const toRow = new Map(places.map((place) => [rowId(userId, place.id), place.id]))
    const request: TravelRequest = {
      pairs: pairs.map(([from, to]) => ({
        from_place_id: rowId(userId, from.id),
        to_place_id: rowId(userId, to.id),
      })),
      modes: usable as TravelModeId[],
    }
    const response = await call<TravelResponse>('travel', { body: request, timeoutMs: 20000 })
    if (response.ok) {
      for (const time of response.times) {
        const fromId = toRow.get(time.from) ?? time.from
        const toId = toRow.get(time.to) ?? time.to
        writeTravel(fromId, toId, time.mode, {
          minutes: time.duration_min,
          distanceM: time.distance_m,
          source: time.source,
        })
        if (time.source === 'google') source = 'google'
      }
    } else {
      message = 'No pude calcular con el mapa; usé un estimado.'
    }
  }

  const summaries: PairSummary[] = pairs
    // Basta con un sentido para el resumen: la ida.
    .filter(([from, to]) => places.indexOf(from) < places.indexOf(to))
    .map(([from, to]) => {
      const byMode: PairSummary['byMode'] = {}
      for (const mode of usable) {
        byMode[mode] =
          readTravel(from.id, to.id, mode)?.minutes ??
          travelMinutes(from, to, mode, undefined, options.defaultBufferMin)
      }
      return { fromId: from.id, toId: to.id, fromName: from.name, toName: to.name, byMode, source }
    })

  return { pairs: summaries, source, lines: summaries.map(summaryLine), message }
}

export interface TripEstimate {
  minutes: number
  /** 'google' si lo calculó Maps; 'reglas' si fue un estimado (sin mapa, sin coordenadas o falló). */
  source: 'google' | 'reglas'
}

/**
 * Lo que toma ir de casa a un lugar con un medio (docs/06 §1b): una sola consulta a Maps la
 * primera vez que vas ahí. El resultado se le muestra a la persona para que lo confirme y se
 * guarda como suyo en el lugar (`travelMin`). Sin mapa, un estimado con las reglas.
 */
export async function estimateTrip(
  home: Place,
  place: Place,
  mode: TransportModeId,
  options: { userId?: string | null; defaultBufferMin?: number; call?: typeof callFunction } = {},
): Promise<TripEstimate> {
  const call = options.call ?? callFunction
  const userId = options.userId ?? null
  const hasCoords = (item: Place) => typeof item.lat === 'number' && typeof item.lng === 'number'
  if ((CLOUD_ENABLED || options.call) && userId && hasCoords(home) && hasCoords(place)) {
    const request: TravelRequest = {
      pairs: [{ from_place_id: rowId(userId, home.id), to_place_id: rowId(userId, place.id) }],
      modes: [mode as TravelModeId],
    }
    const response = await call<TravelResponse>('travel', { body: request, timeoutMs: 15000 })
    if (response.ok) {
      const time = response.times.find((item) => item.mode === mode)
      if (time) {
        writeTravel(home.id, place.id, mode, { minutes: time.duration_min, distanceM: time.distance_m, source: time.source })
        return { minutes: Math.max(1, Math.round(time.duration_min)), source: time.source === 'google' ? 'google' : 'reglas' }
      }
    }
  }
  return { minutes: travelMinutes(home, place, mode, undefined, options.defaultBufferMin), source: 'reglas' }
}
