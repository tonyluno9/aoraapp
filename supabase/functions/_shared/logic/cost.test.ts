import { describe, expect, it } from 'vitest'
import { addUsage, costUsd, maxCallCost } from './cost.ts'

describe('costo por llamada (docs/04 §9.1)', () => {
  it('interpret Haiku máximo: 1,500 / 400 → US$0.00035', () => {
    expect(costUsd('claude-haiku-5-5', { input_tokens: 1500, output_tokens: 400 })).toBe(0.00035)
  })
  it('interpret Haiku típico: 900 / 220 → US$0.0002', () => {
    expect(costUsd('claude-haiku-5-5', { input_tokens: 900, output_tokens: 220 })).toBe(0.0002)
  })
  it('replan Sonnet máximo: 4,000 / 1,200 → US$0.02', () => {
    expect(costUsd('claude-sonnet-5-5', { input_tokens: 4000, output_tokens: 1200 })).toBe(0.02)
  })
  it('interpret Sonnet es 20× Haiku', () => {
    expect(costUsd('claude-sonnet-5-5', { input_tokens: 1500, output_tokens: 400 })).toBe(0.007)
  })
  it('weekly_review por Batch cuesta la mitad: 3,000 / 500 → US$0.000275', () => {
    expect(costUsd('claude-haiku-5-5', { input_tokens: 3000, output_tokens: 500 }, { batch: true })).toBe(0.000275)
  })
  it('las lecturas de caché de prompt cuestan una fracción', () => {
    const cached = costUsd('claude-haiku-5-5', { input_tokens: 100, cache_read_input_tokens: 500, output_tokens: 0 })
    const fresh = costUsd('claude-haiku-5-5', { input_tokens: 600, output_tokens: 0 })
    expect(cached).toBeLessThan(fresh)
    expect(cached).toBeCloseTo(0.000015, 8)
  })
  it('un modelo desconocido (fallback) se cobra como Sonnet', () => {
    expect(costUsd('claude-sonnet-5', { input_tokens: 1_000_000, output_tokens: 0 })).toBe(2)
  })
  it('suma usos de varios intentos', () => {
    expect(addUsage({ input_tokens: 10, output_tokens: 5 }, { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 3 })).toEqual({
      input_tokens: 11,
      output_tokens: 7,
      cache_read_input_tokens: 3,
      cache_creation_input_tokens: 0,
    })
  })
  it('el costo máximo previo cubre el reintento con max_tokens × 1.5', () => {
    // interpret: 1,500 tokens de salida × 1.5 por el reintento = 2,250.
    expect(maxCallCost('interpret', 'claude-haiku-5-5')).toBeCloseTo(1500 * 0.1e-6 + 2250 * 0.5e-6, 8)
  })
})
