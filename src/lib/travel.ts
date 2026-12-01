import type { Place, TransportMode, TransportModeId } from './types'
import { startOfDay, toDate } from './dates'

/** Orden de preferencia cuando hay varios medios disponibles. */
export const MODE_PRIORITY: TransportModeId[] = ['coche', 'moto', 'transporte', 'bici', 'pie']

export const MODE_LABEL: Record<TransportModeId, string> = {
  coche: 'coche',
  moto: 'moto',
  transporte: 'transporte público',
  bici: 'bici',
  pie: 'a pie',
}

/** Velocidad promedio en ciudad, km/h. */
export const MODE_SPEED_KMH: Record<TransportModeId, number> = {
  coche: 30,
  moto: 32,
  transporte: 18,
  bici: 14,
  pie: 4.5,
}

/** Minutos fijos por viaje: estacionarse, esperar el camión, amarrar la bici. */
export const MODE_OVERHEAD_MIN: Record<TransportModeId, number> = {
  coche: 8,
  moto: 8,
  transporte: 10,
  bici: 3,
  pie: 0,
}

/** Traslado por defecto entre lugares distintos cuando no hay coordenadas ni mapa. */
export const DEFAULT_TRAVEL_BUFFER_MIN = 15
/** Nunca se deja menos que esto entre dos lugares distintos. */
export const MIN_TRAVEL_MIN = 10

/** Medios con los que arranca alguien nuevo. */
export const DEFAULT_TRANSPORT: TransportMode[] = [
  { mode: 'coche', available: true },
  { mode: 'transporte', available: true },
  { mode: 'pie', available: true },
]

/**
 * Caché de traslados calculados (más adelante, con Google Maps):
 * clave `${fromId}|${toId}|${mode}` → minutos.
 */
export type TravelLookup = Record<string, number> | Map<string, number>

export function travelKey(fromId: string, toId: string, mode: TransportModeId): string {
  return `${fromId}|${toId}|${mode}`
}

function readLookup(lookup: TravelLookup, key: string): number | undefined {
  return lookup instanceof Map ? lookup.get(key) : lookup[key]
}

/** ¿Se puede usar este medio ese día? Uno no disponible vuelve el día `until`. */
export function isModeAvailable(transport: TransportMode, date: Date): boolean {
  if (transport.available) return true
  if (!transport.until) return false
  return startOfDay(date).getTime() >= startOfDay(toDate(transport.until)).getTime()
}

/**
 * El mejor medio disponible ese día (coche > moto > transporte > bici > pie).
 * Si no hay ninguno, se camina.
 */
export function bestMode(transport: TransportMode[], date: Date): TransportModeId {
  for (const mode of MODE_PRIORITY) {
    const entry = transport.find((item) => item.mode === mode)
    if (entry && isModeAvailable(entry, date)) return mode
  }
  return 'pie'
}

/** Distancia en línea recta entre dos coordenadas, en km. */
export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const radius = 6371
  const toRad = (value: number) => (value * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)))
}

function ceilTo5(minutes: number): number {
  return Math.ceil(minutes / 5) * 5
}

function hasCoords(place: Place): place is Place & { lat: number; lng: number } {
  return typeof place.lat === 'number' && typeof place.lng === 'number'
}

/**
 * Minutos de traslado entre dos lugares.
 * - Mismo lugar o falta alguno: 0.
 * - Si la caché (`lookup`) tiene el tramo, manda la caché.
 * - Si ambos tienen coordenadas: distancia en línea recta a la velocidad del medio, más
 *   el tiempo fijo del medio, redondeado hacia arriba a 5 minutos.
 * - Si no: el traslado por defecto del perfil.
 * Entre lugares distintos nunca se deja menos de 10 minutos.
 */
export function travelMinutes(
  from: Place | undefined,
  to: Place | undefined,
  mode: TransportModeId,
  lookup?: TravelLookup,
  defaultBufferMin: number = DEFAULT_TRAVEL_BUFFER_MIN,
): number {
  if (!from || !to || from.id === to.id) return 0

  let minutes: number
  const cached = lookup
    ? (readLookup(lookup, travelKey(from.id, to.id, mode)) ??
      readLookup(lookup, travelKey(to.id, from.id, mode)))
    : undefined
  if (typeof cached === 'number') {
    minutes = cached
  } else if (hasCoords(from) && hasCoords(to)) {
    const km = haversineKm(from, to)
    minutes = ceilTo5((km / MODE_SPEED_KMH[mode]) * 60 + MODE_OVERHEAD_MIN[mode])
  } else {
    minutes = defaultBufferMin
  }
  return Math.max(MIN_TRAVEL_MIN, Math.round(minutes))
}

export interface TravelOptions {
  places?: Place[]
  transport?: TransportMode[]
  lookup?: TravelLookup
  bufferMin?: number
}

export interface TravelLeg {
  minutes: number
  mode: TransportModeId
}

/**
 * Traslado entre dos lugares por id, el día indicado. Devuelve null si no hay traslado
 * (alguno sin lugar o el mismo lugar). Un id que no está en `places` se trata como un
 * lugar sin coordenadas: se usa el traslado por defecto.
 */
export function travelBetween(
  fromId: string | undefined,
  toId: string | undefined,
  date: Date,
  options: TravelOptions = {},
): TravelLeg | null {
  if (!fromId || !toId || fromId === toId) return null
  const find = (id: string): Place =>
    options.places?.find((place) => place.id === id) ?? { id, name: id, kind: 'otro', radiusM: 150 }
  const from = find(fromId)
  const to = find(toId)
  const transport = options.transport ?? DEFAULT_TRANSPORT
  const mode = modeFor(from, to, transport, date)
  // De casa a un lugar (o de regreso) con el medio de ese lugar: el tiempo que confirmaste.
  const own = ownTravelMin(from, to, mode)
  const minutes = own ?? travelMinutes(from, to, mode, options.lookup, options.bufferMin)
  return minutes > 0 ? { minutes, mode } : null
}

/**
 * En qué vas: el medio que elegiste para ese lugar (si ese día lo tienes); si no, el mejor
 * disponible. De regreso a casa, el del lugar del que vienes.
 */
export function modeFor(from: Place, to: Place, transport: TransportMode[], date: Date): TransportModeId {
  const chosen = to.kind === 'casa' ? from.mode : to.mode
  if (chosen) {
    const entry = transport.find((item) => item.mode === chosen)
    // Caminar siempre se puede; un medio que no está en tu lista o está en el taller, no.
    if (chosen === 'pie' || (entry && isModeAvailable(entry, date))) return chosen
  }
  return bestMode(transport, date)
}

/** El tiempo de casa a ese lugar que guardaste, si es con el mismo medio. */
export function ownTravelMin(from: Place, to: Place, mode: TransportModeId): number | null {
  const place = from.kind === 'casa' ? to : to.kind === 'casa' ? from : null
  if (!place || place.kind === 'casa' || !place.travelMin || place.mode !== mode) return null
  return Math.max(MIN_TRAVEL_MIN, Math.round(place.travelMin))
}
