import type { Availability, Place, Task } from '../types'
import { dayKey, minutesOfDay, toDate } from '../dates'
import { inferCategory } from './visitCategory'
import { distanceM, usableFix, type PositionFix } from './arrival'

/**
 * Visitas que no estaban planeadas (docs/06 §7b). Puro: junta posiciones cercanas en una
 * "estancia" y, si dura lo suficiente y nada en la agenda la explica, es una visita que se dibuja
 * en gris hasta que la persona la confirma. Solo se guarda el punto de la estancia, no el recorrido.
 */

export interface Stay {
  lat: number
  lng: number
  startAt: number
  lastAt: number
  samples: number
}

export interface Visit {
  id: string
  /** Lugar guardado; null si es uno que la app no conoce. */
  placeId: string | null
  lat: number
  lng: number
  startAt: number
  endAt: number
  status: 'pendiente' | 'confirmada' | 'descartada'
  /** La tarea que se creó al confirmarla. */
  taskId?: string
}

/** Menos que esto es pasar por ahí, un semáforo o recoger algo. */
export const MIN_VISIT_MS = 10 * 60_000
/** Dos lecturas en el mismo punto con la app cerrada en medio: hasta aquí se cree que seguías ahí. */
export const MAX_GAP_MS = 2 * 3_600_000
export const STAY_RADIUS_M = 150
/** Con menos precisión no se distingue un local de otro. */
const MAX_VISIT_ACCURACY_M = 120

/** Suma una posición a la estancia; empieza otra si te moviste o pasó mucho tiempo. */
export function extendStay(stay: Stay | null, fix: PositionFix, now: number = fix.timestamp): Stay | null {
  if (!usableFix(fix, now) || fix.accuracy > MAX_VISIT_ACCURACY_M) return stay
  const fresh: Stay = { lat: fix.lat, lng: fix.lng, startAt: fix.timestamp, lastAt: fix.timestamp, samples: 1 }
  if (!stay || fix.timestamp - stay.lastAt > MAX_GAP_MS) return fresh
  if (fix.timestamp <= stay.lastAt) return stay
  if (distanceM(stay, fix) > STAY_RADIUS_M) return fresh
  // Dentro del radio pero a paso de coche: todavía va pasando.
  if (stay.samples === 1 && (fix.speed ?? 0) > 3) return fresh
  return { ...stay, lastAt: fix.timestamp, samples: stay.samples + 1 }
}

export function placeOfStay(stay: Stay, places: Place[]): Place | null {
  let best: { place: Place; distance: number } | null = null
  for (const place of places) {
    if (place.lat === undefined || place.lng === undefined) continue
    const distance = distanceM(stay, { lat: place.lat, lng: place.lng })
    if (distance <= Math.max(place.radiusM, 100) && (!best || distance < best.distance)) best = { place, distance }
  }
  return best?.place ?? null
}

const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** ¿Algo de la agenda explica que estuvieras ahí a esa hora? */
export function wasPlanned(stay: Stay, place: Place | null, tasks: Task[], availability: Availability, places: Place[]): boolean {
  const located = (id?: string) => places.some((item) => item.id === id && item.lat !== undefined)
  const category = place ? inferCategory(place.kind) : 'personal'
  // Con otro lugar ubicado no lo explica. Sin lugar, en uno conocido hace falta que se parezca
  // («Clases» en la escuela, «Gimnasio» en el gimnasio); en uno desconocido basta con que exista.
  const fits = (placeId: string | undefined, label: string, sameKind: boolean) => {
    if (place && placeId === place.id) return true
    if (located(placeId)) return false
    return !place || sameKind || fold(label).includes(fold(place.name))
  }
  const slack = 45 * 60_000
  const byTask = tasks.some((task) => {
    if (!task.scheduledAt || !fits(task.placeId, task.title, category !== 'personal' && task.category === category)) return false
    const start = toDate(task.scheduledAt).getTime()
    return stay.startAt < start + task.durationMin * 60_000 + slack && stay.lastAt > start - slack
  })
  if (byTask) return true
  const day = new Date(stay.startAt)
  const from = minutesOfDay(day)
  const to = from + (stay.lastAt - stay.startAt) / 60_000
  return availability.fixedBlocks.some((block) => block.days.includes(day.getDay()) && fits(block.placeId, block.label, category === 'escuela' || category === 'trabajo') && from < block.endMin + 45 && to > block.startMin - 45)
}

/** Qué hacer con la estancia: nada, o la visita (nueva o la misma, más larga). */
export function visitFrom(
  stay: Stay,
  visits: Visit[],
  ctx: { places: Place[]; tasks: Task[]; availability: Availability; mutedPlaceIds: string[] },
): Visit | null {
  const known = visits.find((visit) => visit.startAt === stay.startAt)
  if (known) return known.endAt === stay.lastAt ? null : { ...known, endAt: stay.lastAt }
  if (stay.samples < 2 || stay.lastAt - stay.startAt < MIN_VISIT_MS) return null
  const place = placeOfStay(stay, ctx.places)
  if (place?.kind === 'casa' || (place && ctx.mutedPlaceIds.includes(place.id))) return null
  // Sin saber dónde es tu casa, estar en casa parecería una visita a un lugar desconocido.
  if (!place && !ctx.places.some((item) => item.kind === 'casa' && item.lat !== undefined)) return null
  if (wasPlanned(stay, place, ctx.tasks, ctx.availability, ctx.places)) return null
  return { id: `visita-${stay.startAt}`, placeId: place?.id ?? null, lat: stay.lat, lng: stay.lng, startAt: stay.startAt, endAt: stay.lastAt, status: 'pendiente' }
}

/** Minutos que duró, redondeados a 5. */
export const visitMinutes = (visit: Visit) => Math.max(10, Math.round((visit.endAt - visit.startAt) / 300_000) * 5)

/** Dónde se dibuja ese día (sin pasar de la medianoche). */
export function visitSpan(visit: Visit): { day: string; startMin: number; endMin: number } {
  const start = new Date(visit.startAt)
  const startMin = minutesOfDay(start)
  return { day: dayKey(start), startMin, endMin: Math.min(1440, startMin + visitMinutes(visit)) }
}

/** Pista para un lugar sin nombre: "a 1.2 km de Casa". */
export function whereHint(visit: Visit, places: Place[]): string | null {
  const near = places
    .filter((place) => place.lat !== undefined && place.lng !== undefined)
    .map((place) => ({ name: place.name, distance: distanceM(visit, { lat: place.lat as number, lng: place.lng as number }) }))
    .sort((a, b) => a.distance - b.distance)[0]
  if (!near) return null
  return `a ${near.distance < 1000 ? `${Math.round(near.distance / 50) * 50} m` : `${(near.distance / 1000).toFixed(1)} km`} de ${near.name}`
}
