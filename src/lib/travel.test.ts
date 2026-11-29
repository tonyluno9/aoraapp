import { describe, expect, it } from 'vitest'
import type { Place, TransportMode } from './types'
import { bestMode, haversineKm, isModeAvailable, travelBetween, travelKey, travelMinutes } from './travel'

const CASA: Place = { id: 'casa', name: 'Casa', kind: 'casa', radiusM: 100, lat: 19.4326, lng: -99.1332 }
const GYM: Place = { id: 'gym', name: 'Gimnasio', kind: 'gimnasio', radiusM: 100, lat: 19.44, lng: -99.15 }
const ESCUELA: Place = { id: 'escuela', name: 'Escuela', kind: 'escuela', radiusM: 100 }

// Lunes 23 y viernes 27 de noviembre de 2026.
const MONDAY = new Date(2026, 10, 23, 8, 0)
const FRIDAY = new Date(2026, 10, 27, 8, 0)

describe('bestMode', () => {
  it('prefiere coche, luego moto, transporte, bici y a pie', () => {
    const all: TransportMode[] = [
      { mode: 'pie', available: true },
      { mode: 'bici', available: true },
      { mode: 'transporte', available: true },
      { mode: 'coche', available: true },
    ]
    expect(bestMode(all, MONDAY)).toBe('coche')
    expect(bestMode(all.filter((item) => item.mode !== 'coche'), MONDAY)).toBe('transporte')
    expect(bestMode([{ mode: 'bici', available: true }, { mode: 'pie', available: true }], MONDAY)).toBe('bici')
  })

  it('el coche en el taller hasta el viernes vuelve ese día', () => {
    const transport: TransportMode[] = [
      { mode: 'coche', available: false, until: new Date(2026, 10, 27).toISOString() },
      { mode: 'transporte', available: true },
    ]
    expect(bestMode(transport, MONDAY)).toBe('transporte')
    expect(bestMode(transport, FRIDAY)).toBe('coche')
    expect(isModeAvailable(transport[0], new Date(2026, 10, 26, 23, 0))).toBe(false)
  })

  it('sin ningún medio disponible, se camina', () => {
    expect(bestMode([{ mode: 'coche', available: false }], MONDAY)).toBe('pie')
    expect(bestMode([], MONDAY)).toBe('pie')
  })
})

describe('travelMinutes', () => {
  it('mismo lugar o sin lugar: 0', () => {
    expect(travelMinutes(CASA, CASA, 'coche')).toBe(0)
    expect(travelMinutes(undefined, CASA, 'coche')).toBe(0)
    expect(travelMinutes(CASA, undefined, 'pie')).toBe(0)
  })

  it('con coordenadas usa la distancia, la velocidad del medio y el tiempo fijo', () => {
    const km = haversineKm({ lat: CASA.lat!, lng: CASA.lng! }, { lat: GYM.lat!, lng: GYM.lng! })
    expect(km).toBeGreaterThan(1.8)
    expect(km).toBeLessThan(2.1)
    // ~1.9 km: coche 3.9 + 8 = 11.9 → 15; transporte 6.5 + 10 → 20; a pie 26 → 30.
    expect(travelMinutes(CASA, GYM, 'coche')).toBe(15)
    expect(travelMinutes(CASA, GYM, 'transporte')).toBe(20)
    expect(travelMinutes(CASA, GYM, 'pie')).toBe(30)
  })

  it('sin coordenadas usa el traslado por defecto (15 o el del perfil)', () => {
    expect(travelMinutes(CASA, ESCUELA, 'coche')).toBe(15)
    expect(travelMinutes(CASA, ESCUELA, 'coche', undefined, 20)).toBe(20)
  })

  it('la caché manda sobre el cálculo, en los dos sentidos', () => {
    const lookup = { [travelKey('casa', 'gym', 'coche')]: 22 }
    expect(travelMinutes(CASA, GYM, 'coche', lookup)).toBe(22)
    expect(travelMinutes(GYM, CASA, 'coche', lookup)).toBe(22)
    expect(travelMinutes(CASA, GYM, 'coche', new Map([[travelKey('casa', 'gym', 'coche'), 33]]))).toBe(33)
  })

  it('entre lugares distintos nunca deja menos de 10 minutos', () => {
    const lookup = { [travelKey('casa', 'gym', 'coche')]: 3 }
    expect(travelMinutes(CASA, GYM, 'coche', lookup)).toBe(10)
    const near: Place = { ...GYM, id: 'tienda', lat: 19.4327, lng: -99.1333 }
    expect(travelMinutes(CASA, near, 'pie')).toBe(10)
    expect(travelMinutes(CASA, ESCUELA, 'pie', undefined, 5)).toBe(10)
  })

  it('travelBetween elige el medio del día y trata un id desconocido como lugar sin mapa', () => {
    const transport: TransportMode[] = [
      { mode: 'coche', available: false, until: new Date(2026, 10, 27).toISOString() },
      { mode: 'transporte', available: true },
    ]
    expect(travelBetween('casa', 'gym', MONDAY, { places: [CASA, GYM], transport })).toEqual({
      minutes: 20,
      mode: 'transporte',
    })
    expect(travelBetween('casa', 'gym', FRIDAY, { places: [CASA, GYM], transport })?.mode).toBe('coche')
    expect(travelBetween('a', 'b', MONDAY)?.minutes).toBe(15)
    expect(travelBetween('a', 'a', MONDAY)).toBeNull()
    expect(travelBetween(undefined, 'a', MONDAY)).toBeNull()
  })
})
