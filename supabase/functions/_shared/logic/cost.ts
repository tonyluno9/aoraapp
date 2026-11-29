/**
 * Precios y costo por llamada (docs/00 y docs/04 §9). Se calcula en el servidor con el uso real
 * que devuelve la API (`response.usage`).
 */
import type { AIModel } from '../contracts.ts'
import { ACTION_BUDGETS, type BudgetedAction } from './budgets.ts'

export interface ModelPrice {
  /** US$ por millón de tokens de entrada (prompts de hasta 100K tokens). */
  inputPerMTok: number
  /** US$ por millón de tokens de salida (incluye thinking). */
  outputPerMTok: number
}

export const PRICES: Record<AIModel, ModelPrice> = {
  'claude-haiku-5-5': { inputPerMTok: 0.1, outputPerMTok: 0.5 },
  'claude-sonnet-5-5': { inputPerMTok: 2, outputPerMTok: 10 },
}

/** Lectura de caché de prompt: fracción del precio de entrada (confirmar en la página de precios). */
export const CACHE_READ_FACTOR = 0.1
/** Escritura de caché de prompt efímera (5 min). */
export const CACHE_WRITE_FACTOR = 1.25
/** Message Batches: 50 % de descuento. */
export const BATCH_FACTOR = 0.5

export interface UsageLike {
  input_tokens?: number | null
  output_tokens?: number | null
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
}

/** Precio de un modelo; uno desconocido (p. ej. el que atendió un fallback) se cobra como Sonnet. */
export function priceFor(model: string): ModelPrice {
  return (PRICES as Record<string, ModelPrice>)[model] ?? PRICES['claude-sonnet-5-5']
}

/** Redondeo a 8 decimales (numeric(12,8) en ai_usage). */
export function roundUsd(value: number): number {
  return Math.round(value * 1e8) / 1e8
}

/** Costo en dólares de una respuesta. `input_tokens` no incluye las lecturas/escrituras de caché. */
export function costUsd(model: string, usage: UsageLike, options: { batch?: boolean } = {}): number {
  const price = priceFor(model)
  const input = Math.max(0, usage.input_tokens ?? 0)
  const output = Math.max(0, usage.output_tokens ?? 0)
  const cacheRead = Math.max(0, usage.cache_read_input_tokens ?? 0)
  const cacheWrite = Math.max(0, usage.cache_creation_input_tokens ?? 0)
  const inputCost =
    (input + cacheRead * CACHE_READ_FACTOR + cacheWrite * CACHE_WRITE_FACTOR) * (price.inputPerMTok / 1_000_000)
  const outputCost = output * (price.outputPerMTok / 1_000_000)
  const total = (inputCost + outputCost) * (options.batch ? BATCH_FACTOR : 1)
  return roundUsd(total)
}

/** Costo máximo posible de una llamada (para revisar el tope antes de llamar). */
export function maxCallCost(action: BudgetedAction, model: AIModel): number {
  const budget = ACTION_BUDGETS[action]
  return costUsd(model, { input_tokens: budget.maxInputTokens, output_tokens: Math.ceil(budget.maxTokens * 1.5) })
}

/** Suma de dos usos (intento + reintento + escalamiento). */
export function addUsage(a: UsageLike, b: UsageLike): Required<{ [K in keyof UsageLike]: number }> {
  return {
    input_tokens: (a.input_tokens ?? 0) + (b.input_tokens ?? 0),
    output_tokens: (a.output_tokens ?? 0) + (b.output_tokens ?? 0),
    cache_read_input_tokens: (a.cache_read_input_tokens ?? 0) + (b.cache_read_input_tokens ?? 0),
    cache_creation_input_tokens: (a.cache_creation_input_tokens ?? 0) + (b.cache_creation_input_tokens ?? 0),
  }
}
