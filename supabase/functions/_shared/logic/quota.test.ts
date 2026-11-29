import { describe, expect, it } from 'vitest'
import { bucketFor, periodEnd, periodStart, quotaFailure, quotaMessage, zonedTimeToUtc } from './quota.ts'

describe('bolsas de cuota (docs/04 §8)', () => {
  it('interpret, estimate, ask y profile_update comparten la bolsa frase', () => {
    expect(bucketFor('interpret')).toBe('frase')
    expect(bucketFor('estimate')).toBe('frase')
    expect(bucketFor('ask')).toBe('frase')
    expect(bucketFor('profile_update')).toBe('frase')
  })
  it('replan, analyze_day y escalamiento tienen bolsa propia', () => {
    expect(bucketFor('replan')).toBe('replan')
    expect(bucketFor('analyze_day')).toBe('analyze_day')
    expect(bucketFor('escalamiento')).toBe('escalation')
    expect(bucketFor('travel')).toBe('travel')
  })
})

describe('periodos en America/Mexico_City (UTC−6)', () => {
  // Domingo 29 nov 2026, 23:30 en CDMX = lunes 30 nov 05:30 UTC.
  const late = new Date('2026-11-30T05:30:00Z')

  it('el día empieza a medianoche local (06:00 UTC)', () => {
    expect(periodStart('dia', late).toISOString()).toBe('2026-11-29T06:00:00.000Z')
    expect(periodEnd('dia', late).toISOString()).toBe('2026-11-30T06:00:00.000Z')
  })

  it('la semana empieza el lunes local', () => {
    expect(periodStart('semana', late).toISOString()).toBe('2026-11-23T06:00:00.000Z')
    expect(periodEnd('semana', late).toISOString()).toBe('2026-11-30T06:00:00.000Z')
    const monday = new Date('2026-11-30T06:00:00Z')
    expect(periodStart('semana', monday).toISOString()).toBe('2026-11-30T06:00:00.000Z')
  })

  it('el mes empieza el día 1 local', () => {
    expect(periodStart('mes', late).toISOString()).toBe('2026-11-01T06:00:00.000Z')
    expect(periodEnd('mes', late).toISOString()).toBe('2026-12-01T06:00:00.000Z')
    expect(periodEnd('mes', new Date('2026-12-15T12:00:00Z')).toISOString()).toBe('2027-01-01T06:00:00.000Z')
  })

  it('el minuto se trunca en UTC', () => {
    expect(periodStart('minuto', new Date('2026-11-30T05:30:42.123Z')).toISOString()).toBe('2026-11-30T05:30:00.000Z')
    expect(periodEnd('minuto', new Date('2026-11-30T05:30:42.123Z')).toISOString()).toBe('2026-11-30T05:31:00.000Z')
  })

  it('convierte hora local a UTC también en zonas con horario de verano', () => {
    expect(zonedTimeToUtc(2026, 7, 1, 9, 0, 'America/New_York').toISOString()).toBe('2026-07-01T13:00:00.000Z')
    expect(zonedTimeToUtc(2026, 1, 1, 9, 0, 'America/New_York').toISOString()).toBe('2026-01-01T14:00:00.000Z')
  })
})

describe('mensajes de cuota', () => {
  it('rate_limited y cost_cap tienen su código', () => {
    expect(quotaFailure({ ok: false, reason: 'rate_limited' }).error).toBe('rate_limited')
    expect(quotaFailure({ ok: false, reason: 'cost_cap' }).error).toBe('cost_cap')
    expect(quotaFailure({ ok: false, reason: 'quota_exceeded', bucket: 'frase', period: 'dia' }).status).toBe(429)
  })
  it('dice qué se acabó y cuándo vuelve', () => {
    const message = quotaMessage('frase', 'dia', '2026-11-30T06:00:00.000Z')
    expect(message).toContain('frases con IA de hoy')
    expect(message).toContain('00:00')
  })
})
