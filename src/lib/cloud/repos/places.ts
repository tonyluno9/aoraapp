import type { Place, PlaceKind, Resource, TransportMode, TransportModeId } from '../../types'
import { MODE_PRIORITY } from '../../travel'
import { refId, rowId } from '../ids'
import type { PlaceRow, ResourceRow, TransportRow } from './rows'

const KINDS: PlaceKind[] = ['casa', 'escuela', 'trabajo', 'gimnasio', 'tienda', 'otro']

export function placeToRow(place: Place, userId: string): PlaceRow {
  return {
    id: rowId(userId, place.id),
    user_id: userId,
    name: place.name.slice(0, 80),
    kind: place.kind,
    address: place.address ?? null,
    lat: place.lat ?? null,
    lng: place.lng ?? null,
    radius_m: Math.max(50, Math.min(1000, Math.round(place.radiusM))),
    aliases: (place.aliases ?? []).map((alias) => alias.slice(0, 80)).slice(0, 12),
    travel_mode: place.mode ? MODE_TO_ROW[place.mode] : null,
    travel_min: place.travelMin ? Math.max(1, Math.min(600, Math.round(place.travelMin))) : null,
  }
}

export function placeFromRow(row: PlaceRow): Place {
  const place: Place = {
    id: row.id,
    name: row.name,
    kind: (KINDS as string[]).includes(row.kind) ? (row.kind as PlaceKind) : 'otro',
    radiusM: row.radius_m,
  }
  if (row.address) place.address = row.address
  if (typeof row.lat === 'number') place.lat = row.lat
  if (typeof row.lng === 'number') place.lng = row.lng
  if (row.aliases?.length) place.aliases = row.aliases
  const mode = row.travel_mode ? MODE_FROM_ROW[row.travel_mode as TransportRow['mode']] : undefined
  if (mode) place.mode = mode
  if (typeof row.travel_min === 'number') place.travelMin = row.travel_min
  return place
}

const MODE_TO_ROW: Record<TransportModeId, TransportRow['mode']> = {
  coche: 'coche',
  moto: 'moto',
  transporte: 'transporte_publico',
  bici: 'bici',
  pie: 'a_pie',
}
const MODE_FROM_ROW: Record<TransportRow['mode'], TransportModeId> = {
  coche: 'coche',
  moto: 'moto',
  transporte_publico: 'transporte',
  bici: 'bici',
  a_pie: 'pie',
}

/** Un medio por persona y modo: su id sale del modo. */
export function transportRowId(userId: string, mode: TransportModeId): string {
  return rowId(userId, `transport:${mode}`)
}

export function transportToRow(item: TransportMode, userId: string): TransportRow {
  return {
    id: transportRowId(userId, item.mode),
    user_id: userId,
    mode: MODE_TO_ROW[item.mode],
    enabled: true,
    available: item.available,
    unavailable_until: item.available ? null : (item.until ?? null),
    note: item.note ?? null,
    rank: MODE_PRIORITY.indexOf(item.mode),
  }
}

export function transportFromRow(row: TransportRow): TransportMode | null {
  if (!row.enabled) return null
  const mode = MODE_FROM_ROW[row.mode]
  if (!mode) return null
  const item: TransportMode = { mode, available: row.available }
  if (row.unavailable_until) item.until = row.unavailable_until
  if (row.note) item.note = row.note
  return item
}

export function resourceToRow(resource: Resource, userId: string): ResourceRow {
  const windows = resource.windows?.map((window) => ({
    days: window.days,
    start_min: window.startMin,
    end_min: window.endMin,
  }))
  const limits = resource.limits?.map((limit) => ({ date: limit.date, until_min: limit.untilMin }))
  return {
    id: rowId(userId, resource.id),
    user_id: userId,
    name: resource.name.slice(0, 80),
    kind: 'maquina',
    place_id: refId(userId, resource.placeId),
    concurrency: 1,
    runs_overnight: true,
    available_windows: windows || limits ? { windows, limits } : null,
  }
}

export function resourceFromRow(row: ResourceRow): Resource {
  const resource: Resource = { id: row.id, name: row.name }
  if (row.place_id) resource.placeId = row.place_id
  const windows = row.available_windows?.windows
  if (windows && windows.length > 0) {
    resource.windows = windows.map((window) => ({
      days: window.days,
      startMin: window.start_min,
      endMin: window.end_min,
    }))
  }
  const limits = row.available_windows?.limits
  if (limits && limits.length > 0) {
    resource.limits = limits.map((limit) => ({ date: limit.date, untilMin: limit.until_min }))
  }
  return resource
}
