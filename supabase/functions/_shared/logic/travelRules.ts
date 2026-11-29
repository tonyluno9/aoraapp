/**
 * Traslados: reglas sin Google Maps (mismas velocidades que src/lib/travel.ts), traducción de
 * medios (contrato ↔ base ↔ Routes API) y armado/lectura de computeRouteMatrix (docs/05 §8.2).
 */
import type { TravelModeId } from '../contracts.ts'

export type DbTravelMode = 'coche' | 'moto' | 'transporte_publico' | 'bici' | 'a_pie'
export type GoogleTravelMode = 'DRIVE' | 'TWO_WHEELER' | 'TRANSIT' | 'BICYCLE' | 'WALK'

export const TRAVEL_MODES: TravelModeId[] = ['coche', 'moto', 'transporte', 'bici', 'pie']

const TO_DB: Record<TravelModeId, DbTravelMode> = {
  coche: 'coche',
  moto: 'moto',
  transporte: 'transporte_publico',
  bici: 'bici',
  pie: 'a_pie',
}

const TO_GOOGLE: Record<TravelModeId, GoogleTravelMode> = {
  coche: 'DRIVE',
  moto: 'TWO_WHEELER',
  transporte: 'TRANSIT',
  bici: 'BICYCLE',
  pie: 'WALK',
}

export function toDbMode(mode: TravelModeId): DbTravelMode {
  return TO_DB[mode]
}

export function fromDbMode(mode: string): TravelModeId | null {
  const entry = (Object.entries(TO_DB) as Array<[TravelModeId, DbTravelMode]>).find(([, db]) => db === mode)
  return entry ? entry[0] : null
}

export function toGoogleMode(mode: TravelModeId): GoogleTravelMode {
  return TO_GOOGLE[mode]
}

export function isTravelMode(value: unknown): value is TravelModeId {
  return typeof value === 'string' && (TRAVEL_MODES as string[]).includes(value)
}

// ── Reglas (src/lib/travel.ts) ──────────────────────────────────────────────

/** Velocidad promedio en ciudad, km/h. */
export const MODE_SPEED_KMH: Record<TravelModeId, number> = { coche: 30, moto: 32, transporte: 18, bici: 14, pie: 4.5 }
/** Minutos fijos por viaje: estacionarse, esperar el camión, amarrar la bici. */
export const MODE_OVERHEAD_MIN: Record<TravelModeId, number> = { coche: 8, moto: 8, transporte: 10, bici: 3, pie: 0 }
/** Traslado por defecto entre lugares distintos sin coordenadas. */
export const DEFAULT_TRAVEL_BUFFER_MIN = 15
/** Nunca menos que esto entre dos lugares distintos. */
export const MIN_TRAVEL_MIN = 10

export interface PointLike {
  id: string
  lat?: number | null
  lng?: number | null
}

/** Distancia en línea recta, km. */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const radius = 6371
  const toRad = (value: number) => (value * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)))
}

function hasCoords(point: PointLike): point is PointLike & { lat: number; lng: number } {
  return typeof point.lat === 'number' && typeof point.lng === 'number'
}

/**
 * Traslado por regla: mismo lugar → 0; con coordenadas → distancia a la velocidad del medio más
 * su tiempo fijo, redondeado arriba a 5 min; sin coordenadas → el traslado por defecto. Entre
 * lugares distintos nunca menos de 10 min.
 */
export function ruleTravel(
  from: PointLike,
  to: PointLike,
  mode: TravelModeId,
  defaultMin = DEFAULT_TRAVEL_BUFFER_MIN,
): { duration_min: number; distance_m: number } {
  if (from.id === to.id) return { duration_min: 0, distance_m: 0 }
  if (hasCoords(from) && hasCoords(to)) {
    const km = haversineKm(from, to)
    const minutes = Math.ceil(((km / MODE_SPEED_KMH[mode]) * 60 + MODE_OVERHEAD_MIN[mode]) / 5) * 5
    return { duration_min: Math.max(MIN_TRAVEL_MIN, Math.round(minutes)), distance_m: Math.round(km * 1000) }
  }
  return { duration_min: Math.max(MIN_TRAVEL_MIN, defaultMin), distance_m: 0 }
}

// ── Routes API: computeRouteMatrix ──────────────────────────────────────────

export const ROUTE_MATRIX_URL = 'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix'
export const ROUTE_MATRIX_FIELD_MASK = 'originIndex,destinationIndex,duration,distanceMeters,status,condition'

/** Elementos máximos por solicitud: 625, o 100 con TRANSIT o con tráfico. */
export function maxElements(mode: TravelModeId, trafficAware: boolean): number {
  return mode === 'transporte' || trafficAware ? 100 : 625
}

export interface MatrixPair {
  from: PointLike & { lat: number; lng: number }
  to: PointLike & { lat: number; lng: number }
}

export interface MatrixBlock {
  origins: Array<PointLike & { lat: number; lng: number }>
  destinations: Array<PointLike & { lat: number; lng: number }>
  /** Pares pedidos dentro del bloque (origen × destino puede incluir pares no pedidos). */
  wanted: Set<string>
}

/**
 * Agrupa pares en bloques origen × destino que respetan el límite de elementos. Agrupa por
 * origen para que la matriz no pida combinaciones que nadie necesita.
 */
export function chunkPairs(pairs: MatrixPair[], limit: number): MatrixBlock[] {
  const byOrigin = new Map<string, MatrixPair[]>()
  for (const pair of pairs) {
    const list = byOrigin.get(pair.from.id) ?? []
    list.push(pair)
    byOrigin.set(pair.from.id, list)
  }
  const blocks: MatrixBlock[] = []
  for (const list of byOrigin.values()) {
    for (let i = 0; i < list.length; i += limit) {
      const slice = list.slice(i, i + limit)
      blocks.push({
        origins: [slice[0].from],
        destinations: slice.map((pair) => pair.to),
        wanted: new Set(slice.map((pair) => `${pair.from.id}|${pair.to.id}`)),
      })
    }
  }
  return blocks
}

export interface RouteMatrixRequest {
  origins: Array<{ waypoint: { location: { latLng: { latitude: number; longitude: number } } } }>
  destinations: Array<{ waypoint: { location: { latLng: { latitude: number; longitude: number } } } }>
  travelMode: GoogleTravelMode
  routingPreference?: 'TRAFFIC_UNAWARE' | 'TRAFFIC_AWARE'
  departureTime?: string
  languageCode: string
  regionCode: string
}

export function buildRouteMatrixRequest(block: MatrixBlock, mode: TravelModeId, departureAt?: string): RouteMatrixRequest {
  const toWaypoint = (point: { lat: number; lng: number }) => ({
    waypoint: { location: { latLng: { latitude: point.lat, longitude: point.lng } } },
  })
  const request: RouteMatrixRequest = {
    origins: block.origins.map(toWaypoint),
    destinations: block.destinations.map(toWaypoint),
    travelMode: toGoogleMode(mode),
    languageCode: 'es-MX',
    regionCode: 'MX',
  }
  // routingPreference solo aplica a DRIVE y TWO_WHEELER.
  if (mode === 'coche' || mode === 'moto') {
    request.routingPreference = departureAt ? 'TRAFFIC_AWARE' : 'TRAFFIC_UNAWARE'
    if (departureAt) request.departureTime = departureAt
  } else if (mode === 'transporte' && departureAt) {
    request.departureTime = departureAt
  }
  return request
}

export interface RouteMatrixElement {
  originIndex?: number
  destinationIndex?: number
  duration?: string
  distanceMeters?: number
  condition?: string
  status?: { code?: number; message?: string }
}

/** "754s" → minutos redondeados hacia arriba. */
export function parseDurationMinutes(duration: string | undefined): number | null {
  if (!duration) return null
  const match = /^(\d+(?:\.\d+)?)s$/.exec(duration)
  if (!match) return null
  return Math.max(0, Math.ceil(Number(match[1]) / 60))
}

/** Lee la respuesta (arreglo JSON o NDJSON) y devuelve los pares pedidos con ruta. */
export function parseRouteMatrix(
  body: string,
  block: MatrixBlock,
): Array<{ from: string; to: string; duration_min: number; distance_m: number }> {
  let elements: RouteMatrixElement[] = []
  const trimmed = body.trim()
  if (trimmed.startsWith('[')) {
    elements = JSON.parse(trimmed) as RouteMatrixElement[]
  } else {
    elements = trimmed
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as RouteMatrixElement)
  }
  const out: Array<{ from: string; to: string; duration_min: number; distance_m: number }> = []
  for (const element of elements) {
    if (element.status && element.status.code && element.status.code !== 0) continue
    if (element.condition && element.condition !== 'ROUTE_EXISTS') continue
    const origin = block.origins[element.originIndex ?? 0]
    const destination = block.destinations[element.destinationIndex ?? 0]
    if (!origin || !destination) continue
    if (!block.wanted.has(`${origin.id}|${destination.id}`)) continue
    const minutes = parseDurationMinutes(element.duration)
    if (minutes === null) continue
    out.push({ from: origin.id, to: destination.id, duration_min: Math.min(600, minutes), distance_m: element.distanceMeters ?? 0 })
  }
  return out
}
