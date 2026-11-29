import { describe, expect, it } from 'vitest'
import { travelMinutes } from '../../../../src/lib/travel.ts'
import {
  buildRouteMatrixRequest,
  chunkPairs,
  fromDbMode,
  maxElements,
  parseDurationMinutes,
  parseRouteMatrix,
  ruleTravel,
  toDbMode,
  toGoogleMode,
} from './travelRules.ts'

const casa = { id: 'c', lat: 19.5, lng: -99.24 }
const escuela = { id: 'e', lat: 19.53, lng: -99.2 }
const sinCoords = { id: 'x' }

describe('traslado por reglas (mismas velocidades que src/lib/travel.ts)', () => {
  it('mismo lugar → 0', () => {
    expect(ruleTravel(casa, casa, 'coche').duration_min).toBe(0)
  })
  it('sin coordenadas → traslado por defecto (15)', () => {
    expect(ruleTravel(casa, sinCoords, 'coche').duration_min).toBe(15)
    expect(ruleTravel(casa, sinCoords, 'coche', 25).duration_min).toBe(25)
  })
  it('nunca menos de 10 entre lugares distintos', () => {
    expect(ruleTravel(casa, { id: 'cerca', lat: 19.5001, lng: -99.24 }, 'coche').duration_min).toBe(10)
  })
  for (const mode of ['coche', 'moto', 'transporte', 'bici', 'pie'] as const) {
    it(`${mode}: igual que el cliente`, () => {
      const server = ruleTravel(casa, escuela, mode).duration_min
      const client = travelMinutes(
        { id: 'c', name: 'Casa', kind: 'casa', radiusM: 100, lat: casa.lat, lng: casa.lng },
        { id: 'e', name: 'Escuela', kind: 'escuela', radiusM: 250, lat: escuela.lat, lng: escuela.lng },
        mode,
      )
      expect(server).toBe(client)
      expect(server % 5).toBe(0)
    })
  }
  it('devuelve la distancia en metros', () => {
    const { distance_m } = ruleTravel(casa, escuela, 'coche')
    expect(distance_m).toBeGreaterThan(5000)
    expect(distance_m).toBeLessThan(6000)
  })
})

describe('medios: contrato ↔ base ↔ Routes API', () => {
  it('traduce los cinco medios', () => {
    expect(toGoogleMode('coche')).toBe('DRIVE')
    expect(toGoogleMode('moto')).toBe('TWO_WHEELER')
    expect(toGoogleMode('transporte')).toBe('TRANSIT')
    expect(toGoogleMode('bici')).toBe('BICYCLE')
    expect(toGoogleMode('pie')).toBe('WALK')
    expect(toDbMode('transporte')).toBe('transporte_publico')
    expect(toDbMode('pie')).toBe('a_pie')
    expect(fromDbMode('a_pie')).toBe('pie')
    expect(fromDbMode('avion')).toBeNull()
  })
})

describe('computeRouteMatrix', () => {
  it('respeta 625 elementos (100 con transporte o tráfico)', () => {
    expect(maxElements('coche', false)).toBe(625)
    expect(maxElements('transporte', false)).toBe(100)
    expect(maxElements('coche', true)).toBe(100)
  })

  it('agrupa por origen y en bloques del tamaño máximo', () => {
    const points = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, lat: 19 + i / 100, lng: -99 }))
    const pairs = points.flatMap((from) => points.filter((to) => to.id !== from.id).map((to) => ({ from, to })))
    const blocks = chunkPairs(pairs, 3)
    expect(blocks.every((block) => block.origins.length * block.destinations.length <= 3)).toBe(true)
    expect(blocks.reduce((sum, block) => sum + block.wanted.size, 0)).toBe(20)
  })

  it('arma la solicitud con la preferencia correcta', () => {
    const block = chunkPairs([{ from: casa, to: escuela }], 625)[0]
    const drive = buildRouteMatrixRequest(block, 'coche')
    expect(drive.travelMode).toBe('DRIVE')
    expect(drive.routingPreference).toBe('TRAFFIC_UNAWARE')
    expect(drive.origins[0].waypoint.location.latLng).toEqual({ latitude: 19.5, longitude: -99.24 })
    const traffic = buildRouteMatrixRequest(block, 'coche', '2026-11-30T23:00:00Z')
    expect(traffic.routingPreference).toBe('TRAFFIC_AWARE')
    expect(traffic.departureTime).toBe('2026-11-30T23:00:00Z')
    expect(buildRouteMatrixRequest(block, 'pie').routingPreference).toBeUndefined()
  })

  it('lee la respuesta y descarta elementos sin ruta', () => {
    const block = chunkPairs([{ from: casa, to: escuela }], 625)[0]
    const body = JSON.stringify([
      { originIndex: 0, destinationIndex: 0, duration: '1500s', distanceMeters: 6200, condition: 'ROUTE_EXISTS', status: {} },
    ])
    expect(parseRouteMatrix(body, block)).toEqual([{ from: 'c', to: 'e', duration_min: 25, distance_m: 6200 }])
    const none = JSON.stringify([{ originIndex: 0, destinationIndex: 0, condition: 'ROUTE_NOT_FOUND' }])
    expect(parseRouteMatrix(none, block)).toEqual([])
    expect(parseDurationMinutes('61s')).toBe(2)
    expect(parseDurationMinutes(undefined)).toBeNull()
  })
})
