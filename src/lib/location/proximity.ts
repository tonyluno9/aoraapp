import type { LocationReminder, LocationTrigger } from '../types'
import { distanceM, usableFix, type ArrivalEvent, type GeoPlace, type PositionFix } from './arrival'

/**
 * Recordatorios por lugar (docs/06 §8). Puro: con la posición, las últimas posiciones (en
 * memoria, nunca guardadas) y los eventos de llegada, dice qué recordatorios disparar.
 *
 * - cerca:   la posición entra al radio del recordatorio (300 m), 1 muestra con precisión ≤ 150 m.
 * - en:      evento de llegada al lugar (una vez por visita).
 * - en_ruta: con la app abierta, la distancia baja ≥ 300 m en ≥ 3 muestras durante ≥ 2 min
 *            con velocidad > 1 m/s. (Con "sal ahora" también se avisa en el push.)
 * Enfriamiento de 240 min para cerca y en_ruta.
 */

export const NEAR_RADIUS_M = 300
export const NEAR_MAX_ACCURACY_M = 150
export const COOLDOWN_MS = 240 * 60 * 1000
export const ROUTE_MIN_DROP_M = 300
export const ROUTE_MIN_SAMPLES = 3
export const ROUTE_MIN_SPAN_MS = 2 * 60 * 1000
export const ROUTE_MIN_SPEED = 1

export interface FiredReminder {
  reminderId: string
  trigger: LocationTrigger
  placeId: string
  text: string
}

function coolingDown(reminder: LocationReminder, now: number): boolean {
  if (!reminder.lastFiredAt) return false
  return now - new Date(reminder.lastFiredAt).getTime() < COOLDOWN_MS
}

/** ¿Va hacia el lugar? Distancia que baja, varias muestras, tiempo y velocidad. */
export function headingTowards(history: PositionFix[], place: GeoPlace): boolean {
  if (history.length < ROUTE_MIN_SAMPLES) return false
  const recent = history.slice(-5)
  const first = recent[0]
  const last = recent[recent.length - 1]
  const span = last.timestamp - first.timestamp
  if (span < ROUTE_MIN_SPAN_MS) return false
  const distances = recent.map((fix) => distanceM(fix, place))
  // Cada muestra igual o más cerca que la anterior (con 25 m de tolerancia por el GPS).
  for (let index = 1; index < distances.length; index += 1) {
    if (distances[index] > distances[index - 1] + 25) return false
  }
  const drop = distances[0] - distances[distances.length - 1]
  if (drop < ROUTE_MIN_DROP_M) return false
  const speed = last.speed ?? drop / (span / 1000)
  return speed > ROUTE_MIN_SPEED
}

export function evaluateReminders(input: {
  fix: PositionFix
  history: PositionFix[]
  reminders: LocationReminder[]
  places: GeoPlace[]
  arrivals: ArrivalEvent[]
  now?: number
}): FiredReminder[] {
  const now = input.now ?? input.fix.timestamp
  if (!usableFix(input.fix, now)) return []
  const fired: FiredReminder[] = []
  for (const reminder of input.reminders) {
    if (!reminder.active) continue
    const place = input.places.find((item) => item.id === reminder.placeId)
    if (!place) continue
    const fire = () => fired.push({ reminderId: reminder.id, trigger: reminder.trigger, placeId: place.id, text: reminder.text })
    switch (reminder.trigger) {
      case 'cerca': {
        if (coolingDown(reminder, now) || input.fix.accuracy > NEAR_MAX_ACCURACY_M) break
        if (distanceM(input.fix, place) <= (reminder.radiusM ?? NEAR_RADIUS_M)) fire()
        break
      }
      case 'en':
        if (input.arrivals.some((event) => event.type === 'llegada' && event.placeId === place.id)) fire()
        break
      case 'en_ruta': {
        if (coolingDown(reminder, now)) break
        // Si ya está ahí, no es "en ruta".
        if (distanceM(input.fix, place) <= place.radiusM) break
        if (headingTowards([...input.history, input.fix], place)) fire()
        break
      }
    }
  }
  return fired
}

/** ¿Hay algún candidato a menos de 1 km? Entonces conviene alta precisión un rato. */
export function nearAnyCandidate(fix: PositionFix, places: GeoPlace[], meters = 1000): boolean {
  return places.some((place) => distanceM(fix, place) < meters)
}
