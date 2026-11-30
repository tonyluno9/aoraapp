import type {
  Availability,
  DayConstraint,
  LocationReminder,
  Place,
  Profile,
  ProfileUpdate,
  Resource,
  SleepLog,
  Task,
  TransportMode,
  User,
} from './types'
import { CATEGORY_LABEL } from './types'
import {
  DAY_NAME,
  atMinutes,
  dayKey,
  formatRelativeDay,
  formatDuration,
  minutesToClock,
  toDate,
} from './dates'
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

/** Ningún sueño protegido pasa de esto. */
const MAX_SLEEP_MIN = 14 * 60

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
  // Más de 14 h entre dormir y despertar es un dato mal entendido ("me levanto a las 10" leído
  // como las 22:00 con la hora de dormir a las 23:00 daba 23 h de sueño y bloqueaba el día): se
  // usa la meta de sueño.
  const durationMin = Math.min(day - 60, Math.max(profile.sleepTargetMin, fromBed > MAX_SLEEP_MIN ? 0 : fromBed))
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

/** Compara nombres sin mayúsculas ni acentos. */
export function sameName(a: string, b: string): boolean {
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

/** Lugar de un recordatorio o de un lugar nuevo: el guardado por nombre o el id preasignado. */
function ensurePlace(
  places: Place[],
  name: string,
  kind: Place['kind'],
  placeId?: string,
): { places: Place[]; id: string } {
  if (placeId && places.some((item) => item.id === placeId)) return { places, id: placeId }
  const byName = places.find((item) => sameName(item.name, name))
  if (byName) return { places, id: byName.id }
  const created: Place = { id: placeId ?? uid('place'), name, kind, radiusM: 150 }
  return { places: [...places, created], id: created.id }
}

/**
 * Aplica lo que se entendió de una frase ("el coche está en el mecánico", "hoy no puedo
 * después de las 8"…) a una copia del estado. Pura: no toca el store.
 * Las restricciones de días ya pasados se limpian de paso. Lo que vive fuera de este
 * pedazo del estado (nombre, registros de sueño, recordatorios, bloques) lo aplica
 * `applyExtraUpdates`.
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
      case 'bloqueo-dia':
        if (update.date >= today) {
          dayConstraints = upsertDayConstraint(dayConstraints, { date: update.date, blocked: true })
        }
        break
      case 'sueno':
        profile = { ...profile, sleepTargetMin: update.sleepTargetMin }
        break
      case 'despertar':
        // "Me levanto a las 10" leído como las 22:00 (por la IA o el dictado): despertar de noche
        // casi nunca es lo que se quiso decir; se toma de mañana.
        profile = { ...profile, wakeMin: update.wakeMin >= 18 * 60 ? update.wakeMin - 12 * 60 : update.wakeMin }
        break
      case 'dormir':
        profile = { ...profile, bedtimeMin: update.bedtimeMin }
        break
      case 'edad':
        profile = { ...profile, age: update.age }
        break
      case 'ocupacion':
        profile = { ...profile, occupation: update.occupation }
        break
      case 'ventana-categoria':
        profile = {
          ...profile,
          preferredWindows: {
            ...profile.preferredWindows,
            [update.category]: { startMin: update.startMin, endMin: update.endMin },
          },
        }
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
      case 'ventana-recurso': {
        const window = { days: update.days, startMin: update.startMin, endMin: update.endMin }
        const existing = resources.find((item) => sameName(item.name, update.resourceName))
        resources = existing
          ? resources.map((item) =>
              item.id === existing.id ? { ...item, windows: [...(item.windows ?? []), window] } : item,
            )
          : [...resources, { id: uid('resource'), name: update.resourceName, windows: [window] }]
        break
      }
      case 'recurso': {
        if (resources.some((item) => item.id === update.resourceId || sameName(item.name, update.name))) break
        const created: Resource = { id: update.resourceId, name: update.name }
        if (update.placeId) created.placeId = update.placeId
        resources = [...resources, created]
        break
      }
      case 'lugar': {
        if (update.known) break
        if (places.some((item) => sameName(item.name, update.name))) break
        places = [
          ...places,
          { id: update.placeId ?? uid('place'), name: update.name, kind: update.placeKind, radiusM: 150 },
        ]
        break
      }
      case 'recordatorio-lugar':
        places = ensurePlace(places, update.placeName, update.placeKind, update.placeId).places
        break
      default:
        // nombre, registro-sueno, bloque-ocupado, bloque-fijo: los aplica `applyExtraUpdates`.
        break
    }
  }

  return { profile, places, transport, resources, dayConstraints }
}

/** Lo que tocan las actualizaciones que no caben en `ProfileSlice`. */
export interface ExtraSlice {
  user: User
  sleepLogs: SleepLog[]
  locationReminders: LocationReminder[]
  tasks: Task[]
  availability: Availability
  places: Place[]
}

/**
 * Segunda parte de aplicar una frase: nombre, registro de sueño, recordatorios por lugar,
 * bloques ocupados de un día y bloques fijos. Usa `places` ya actualizado por
 * `applyProfileUpdatesToState` para encontrar el lugar de un recordatorio.
 */
export function applyExtraUpdates(
  slice: ExtraSlice,
  updates: ProfileUpdate[],
): Omit<ExtraSlice, 'places'> {
  let { user, sleepLogs, locationReminders, tasks, availability } = slice
  for (const update of updates) {
    switch (update.kind) {
      case 'nombre':
        user = { ...user, name: update.name }
        break
      case 'registro-sueno':
        sleepLogs = [
          ...sleepLogs.filter((log) => log.date !== update.date),
          { date: update.date, minutes: update.minutes },
        ].sort((a, b) => a.date.localeCompare(b.date))
        break
      case 'recordatorio-lugar': {
        const place =
          slice.places.find((item) => item.id === update.placeId) ??
          slice.places.find((item) => sameName(item.name, update.placeName))
        if (!place) break
        locationReminders = [
          ...locationReminders,
          { id: uid('reminder'), text: update.text, placeId: place.id, trigger: update.trigger, active: true },
        ]
        break
      }
      case 'bloque-ocupado': {
        const day = toDate(`${update.date}T00:00:00`)
        tasks = [
          ...tasks,
          {
            id: uid('task'),
            title: update.label,
            category: 'personal',
            priority: 'media',
            status: 'programada',
            durationMin: Math.max(5, update.endMin - update.startMin),
            scheduledAt: atMinutes(day, update.startMin).toISOString(),
            deadline: null,
            locked: true,
            source: 'manual',
          },
        ]
        break
      }
      case 'bloque-fijo':
        availability = {
          ...availability,
          fixedBlocks: [
            ...availability.fixedBlocks,
            {
              id: uid('block'),
              label: update.label,
              days: update.days,
              startMin: update.startMin,
              endMin: update.endMin,
            },
          ],
        }
        break
      default:
        break
    }
  }
  return { user, sleepLogs, locationReminders, tasks, availability }
}

const TRIGGER_TEXT: Record<'cerca' | 'en' | 'en_ruta', string> = {
  cerca: 'cuando pases cerca de',
  en: 'cuando llegues a',
  en_ruta: 'cuando vayas hacia',
}

function daysText(days: number[]): string {
  if (days.length === 0 || days.length === 7) return 'todos los días'
  return days.map((day) => DAY_NAME[day]).join(', ')
}

/** Frase corta para confirmar lo entendido: "el coche no está disponible hasta el viernes". */
export function describeProfileUpdate(update: ProfileUpdate, now: Date = new Date()): string {
  const relative = (date: string) => formatRelativeDay(toDate(`${date}T12:00:00`), now)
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
      // "Hoy empiezas a las 10:00", "hoy terminas a las 18:00", "hoy solo puedes de 10:00 a 18:00".
      const day = relative(update.date)
      if (update.startMin !== undefined && update.endMin !== undefined) {
        return `${day} solo puedes de ${minutesToClock(update.startMin)} a ${minutesToClock(update.endMin)}`
      }
      if (update.startMin !== undefined) return `${day} empiezas a las ${minutesToClock(update.startMin)}`
      return `${day} terminas a las ${minutesToClock(update.endMin ?? 0)}`
    }
    case 'bloqueo-dia':
      return `${relative(update.date)} no planeo nada`
    case 'sueno':
      return `quieres dormir ${formatDuration(update.sleepTargetMin)}`
    case 'despertar':
      return `te levantas a las ${minutesToClock(update.wakeMin)}`
    case 'dormir':
      return `te duermes a las ${minutesToClock(update.bedtimeMin)}`
    case 'edad':
      return `tienes ${update.age} años`
    case 'nombre':
      return `te llamas ${update.name}`
    case 'ocupacion':
      return `te dedicas a ${update.occupation}`
    case 'registro-sueno':
      return `dormiste ${formatDuration(update.minutes)}`
    case 'ventana-categoria':
      return `lo de ${CATEGORY_LABEL[update.category]} va de preferencia de ${minutesToClock(update.startMin)} a ${minutesToClock(update.endMin)}`
    case 'limite-recurso':
      return `${update.resourceName} solo está disponible hasta las ${minutesToClock(update.untilMin)} ${relative(update.date)}`
    case 'ventana-recurso':
      return `${update.resourceName} se puede usar de ${minutesToClock(update.startMin)} a ${minutesToClock(update.endMin)} (${daysText(update.days)})`
    case 'recurso':
      return `guardaré "${update.name}" como un recurso nuevo`
    case 'bloque-ocupado':
      return `${relative(update.date)} estás ocupado de ${minutesToClock(update.startMin)} a ${minutesToClock(update.endMin)}`
    case 'bloque-fijo':
      return `${update.label}: ${minutesToClock(update.startMin)} a ${minutesToClock(update.endMin)} (${daysText(update.days)})`
    case 'lugar':
      return update.known ? `vas a ${update.name}` : `guardaré "${update.name}" como un lugar nuevo`
    case 'recordatorio-lugar':
      return `te recuerdo "${update.text}" ${TRIGGER_TEXT[update.trigger]} ${update.placeName}`
  }
}
