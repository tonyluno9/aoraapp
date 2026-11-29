import type {
  DayConstraint,
  Place,
  Profile,
  ProfileUpdate,
  Resource,
  TransportMode,
} from './types'
import { dayKey, formatRelativeDay, formatDuration, minutesToClock, toDate } from './dates'
import { MODE_LABEL } from './travel'
import { uid } from './id'

export const DEFAULT_PROFILE: Profile = {
  timezone: 'America/Mexico_City',
  sleepTargetMin: 8 * 60,
  bedtimeMin: 23 * 60,
  wakeMin: 7 * 60,
  preferredWindows: {},
  breakMin: 10,
  travelBufferMin: 15,
  autoCompleteOnArrival: 'preguntar',
}

/**
 * Tramo de sueño protegido: termina a la hora de despertar y dura lo que sea mayor entre
 * (despertar − hora de dormir) y la meta de sueño. "Quiero dormir 8 horas" con "me levanto
 * a las 6" protege de 22:00 a 6:00 aunque la hora de dormir guardada sea las 23:00.
 * `startMin` puede ser mayor que `endMin`: el tramo cruza la medianoche.
 */
export function sleepWindow(profile: Profile): { startMin: number; endMin: number; durationMin: number } {
  const day = 24 * 60
  const wake = ((profile.wakeMin % day) + day) % day
  const bed = ((profile.bedtimeMin % day) + day) % day
  const fromBed = (wake - bed + day) % day
  const durationMin = Math.min(day - 60, Math.max(profile.sleepTargetMin, fromBed))
  return { startMin: (wake - durationMin + day) % day, endMin: wake, durationMin }
}

/** Lo que el planeador y el perfil necesitan del estado guardado. */
export interface ProfileSlice {
  profile: Profile
  places: Place[]
  transport: TransportMode[]
  resources: Resource[]
  dayConstraints: DayConstraint[]
}

function sameName(a: string, b: string): boolean {
  const clean = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .trim()
  return clean(a) === clean(b)
}

/** Agrega o reemplaza la restricción del día, conservando lo que no cambia. */
function upsertDayConstraint(list: DayConstraint[], next: DayConstraint): DayConstraint[] {
  const current = list.find((item) => item.date === next.date)
  if (!current) return [...list, next]
  return list.map((item) => (item.date === next.date ? { ...item, ...next } : item))
}

/**
 * Aplica lo que se entendió de una frase ("el coche está en el mecánico", "hoy no puedo
 * después de las 8"…) a una copia del estado. Pura: no toca el store.
 * Las restricciones de días ya pasados se limpian de paso.
 */
export function applyProfileUpdatesToState(
  slice: ProfileSlice,
  updates: ProfileUpdate[],
  now: Date = new Date(),
): ProfileSlice {
  const today = dayKey(now)
  let { profile, places, transport, resources, dayConstraints } = slice
  dayConstraints = dayConstraints.filter((item) => item.date >= today)

  for (const update of updates) {
    switch (update.kind) {
      case 'transporte': {
        const patch: TransportMode = {
          mode: update.mode,
          available: update.available,
          until: update.available ? undefined : update.until,
          note: update.note,
        }
        transport = transport.some((item) => item.mode === update.mode)
          ? transport.map((item) => (item.mode === update.mode ? { ...item, ...patch } : item))
          : [...transport, patch]
        break
      }
      case 'disponibilidad-dia': {
        const next: DayConstraint = { date: update.date }
        if (update.endMin !== undefined) next.endMin = update.endMin
        if (update.startMin !== undefined) next.startMin = update.startMin
        dayConstraints = upsertDayConstraint(dayConstraints, next)
        break
      }
      case 'sueno':
        profile = { ...profile, sleepTargetMin: update.sleepTargetMin }
        break
      case 'despertar':
        profile = { ...profile, wakeMin: update.wakeMin }
        break
      case 'edad':
        profile = { ...profile, age: update.age }
        break
      case 'limite-recurso': {
        const existing = resources.find((item) => sameName(item.name, update.resourceName))
        const limit = { date: update.date, untilMin: update.untilMin }
        if (existing) {
          resources = resources.map((item) =>
            item.id === existing.id
              ? {
                  ...item,
                  limits: [...(item.limits ?? []).filter((entry) => entry.date !== update.date), limit],
                }
              : item,
          )
        } else {
          resources = [...resources, { id: uid('resource'), name: update.resourceName, limits: [limit] }]
        }
        break
      }
      case 'lugar': {
        if (update.known) break
        if (places.some((item) => sameName(item.name, update.name))) break
        places = [...places, { id: uid('place'), name: update.name, kind: update.placeKind, radiusM: 150 }]
        break
      }
    }
  }

  return { profile, places, transport, resources, dayConstraints }
}

/** Frase corta para confirmar lo entendido: "el coche no está disponible hasta el viernes". */
export function describeProfileUpdate(update: ProfileUpdate, now: Date = new Date()): string {
  switch (update.kind) {
    case 'transporte': {
      const label = MODE_LABEL[update.mode]
      const subject = update.mode === 'pie' ? 'caminar' : `el ${label}`
      if (update.available) return `${subject} vuelve a estar disponible`
      return update.until
        ? `${subject} no está disponible hasta ${formatRelativeDay(toDate(update.until), now)}`
        : `${subject} no está disponible por ahora`
    }
    case 'disponibilidad-dia': {
      const day = formatRelativeDay(toDate(`${update.date}T12:00:00`), now)
      const parts: string[] = []
      if (update.startMin !== undefined) parts.push(`antes de las ${minutesToClock(update.startMin)}`)
      if (update.endMin !== undefined) parts.push(`después de las ${minutesToClock(update.endMin)}`)
      return `${day} no puedes ${parts.join(' ni ')}`
    }
    case 'sueno':
      return `quieres dormir ${formatDuration(update.sleepTargetMin)}`
    case 'despertar':
      return `te levantas a las ${minutesToClock(update.wakeMin)}`
    case 'edad':
      return `tienes ${update.age} años`
    case 'limite-recurso':
      return `${update.resourceName} solo está disponible hasta las ${minutesToClock(update.untilMin)} ${formatRelativeDay(
        toDate(`${update.date}T12:00:00`),
        now,
      )}`
    case 'lugar':
      return update.known ? `vas a ${update.name}` : `guardaré "${update.name}" como un lugar nuevo`
  }
}
