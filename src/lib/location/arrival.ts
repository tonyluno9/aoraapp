/**
 * Detección de llegada (docs/06-ubicacion-y-traslados.md §7.2). Pura: recibe posiciones y
 * devuelve eventos; no guarda nada en disco ni manda nada al servidor.
 *
 *   fuera   → posible  : muestra dentro del radio con buena precisión
 *   posible → fuera    : muestra fuera (radio + 75 m)
 *   posible → adentro  : ≥ permanencia y ≥ 2 muestras dentro, velocidad ≤ 3 m/s → LLEGADA
 *   adentro → fuera    : 2 muestras fuera separadas ≥ 1 min → SALIDA
 */

export interface PositionFix {
  lat: number
  lng: number
  /** Precisión en metros. */
  accuracy: number
  /** Milisegundos desde 1970. */
  timestamp: number
  /** m/s, si el dispositivo lo da. */
  speed?: number | null
}

export interface GeoPlace {
  id: string
  lat: number
  lng: number
  radiusM: number
}

export type ArrivalStatus = 'fuera' | 'posible' | 'adentro'

export interface ArrivalEvent {
  type: 'llegada' | 'salida'
  placeId: string
  at: number
}

interface PlaceState {
  status: ArrivalStatus
  since: number
  insideSamples: number
  firstOutsideAt: number | null
}

export const MAX_ACCURACY_M = 200
export const MAX_FIX_AGE_MS = 2 * 60 * 1000
export const HYSTERESIS_M = 75
export const MAX_DWELL_SPEED = 3
export const EXIT_GAP_MS = 60 * 1000

/** Distancia en metros (haversine). */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const radius = 6371000
  const toRad = (value: number) => (value * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Permanencia: 3 min (5 min en lugares grandes, como un campus). */
export function dwellMs(place: Pick<GeoPlace, 'radiusM'>): number {
  return (place.radiusM >= 250 ? 5 : 3) * 60 * 1000
}

/** ¿La posición sirve? Ni muy imprecisa ni vieja. */
export function usableFix(fix: PositionFix, now: number): boolean {
  return fix.accuracy <= MAX_ACCURACY_M && now - fix.timestamp <= MAX_FIX_AGE_MS
}

export function createArrivalTracker() {
  const states = new Map<string, PlaceState>()

  function get(id: string): PlaceState {
    let state = states.get(id)
    if (!state) {
      state = { status: 'fuera', since: 0, insideSamples: 0, firstOutsideAt: null }
      states.set(id, state)
    }
    return state
  }

  function update(fix: PositionFix, places: GeoPlace[], now: number = fix.timestamp): ArrivalEvent[] {
    if (!usableFix(fix, now)) return []
    const events: ArrivalEvent[] = []
    for (const place of places) {
      const d = distanceM(fix, place)
      const inside = d <= place.radiusM && fix.accuracy <= Math.max(place.radiusM, 100)
      const outside = d > place.radiusM + HYSTERESIS_M
      const state = get(place.id)
      switch (state.status) {
        case 'fuera':
          if (inside) {
            state.status = 'posible'
            state.since = fix.timestamp
            state.insideSamples = 1
          }
          break
        case 'posible':
          if (outside) {
            state.status = 'fuera'
            state.insideSamples = 0
          } else if (inside) {
            state.insideSamples += 1
            const slow = fix.speed === undefined || fix.speed === null || fix.speed <= MAX_DWELL_SPEED
            if (fix.timestamp - state.since >= dwellMs(place) && state.insideSamples >= 2 && slow) {
              state.status = 'adentro'
              state.firstOutsideAt = null
              events.push({ type: 'llegada', placeId: place.id, at: fix.timestamp })
            }
          }
          break
        case 'adentro':
          if (outside) {
            if (state.firstOutsideAt === null) {
              state.firstOutsideAt = fix.timestamp
            } else if (fix.timestamp - state.firstOutsideAt >= EXIT_GAP_MS) {
              state.status = 'fuera'
              state.insideSamples = 0
              state.firstOutsideAt = null
              events.push({ type: 'salida', placeId: place.id, at: fix.timestamp })
            }
          } else if (inside) {
            state.firstOutsideAt = null
          }
          break
      }
    }
    return events
  }

  return {
    update,
    status: (placeId: string): ArrivalStatus => states.get(placeId)?.status ?? 'fuera',
    reset: () => states.clear(),
  }
}

export type ArrivalTracker = ReturnType<typeof createArrivalTracker>
