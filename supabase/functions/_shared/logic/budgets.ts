/**
 * Presupuestos por acción (docs/04 §5): límites duros del servidor.
 */
import type { AIAction } from '../contracts.ts'

export type BudgetedAction = AIAction | 'weekly_review'

export interface ActionBudget {
  /** Entrada máxima estimada (caracteres / 3.2). */
  maxInputTokens: number
  /** Máximo de caracteres de la agenda compacta (se recorta si se pasa). */
  maxContextChars: number
  /** max_tokens de la llamada (incluye thinking adaptativo). */
  maxTokens: number
  /** Vida de la respuesta en ai_cache, en segundos (0 = sin caché). */
  cacheTtlSeconds: number
  /** estimate se guarda sin usuario (caché global). */
  globalCache: boolean
  /** ¿Puede escalar a Sonnet? estimate solo con pasos y tarea > 8 h. */
  escalation: 'yes' | 'no' | 'steps_over_8h'
  /** Tiempo máximo con Haiku, ms. */
  timeoutMs: number
}

export const ACTION_BUDGETS: Record<BudgetedAction, ActionBudget> = {
  // interpret: 640 cortaba el JSON con 4 tareas (probado con la llave real, 2026-11-29); 1,500 cubre 6–8.
  interpret: { maxInputTokens: 1500, maxContextChars: 4000, maxTokens: 1500, cacheTtlSeconds: 24 * 3600, globalCache: false, escalation: 'yes', timeoutMs: 15000 },
  estimate: { maxInputTokens: 600, maxContextChars: 600, maxTokens: 400, cacheTtlSeconds: 30 * 24 * 3600, globalCache: true, escalation: 'steps_over_8h', timeoutMs: 8000 },
  analyze_day: { maxInputTokens: 2500, maxContextChars: 7000, maxTokens: 640, cacheTtlSeconds: 2 * 3600, globalCache: false, escalation: 'no', timeoutMs: 8000 },
  replan: { maxInputTokens: 4000, maxContextChars: 12000, maxTokens: 1800, cacheTtlSeconds: 3600, globalCache: false, escalation: 'yes', timeoutMs: 20000 },
  ask: { maxInputTokens: 2500, maxContextChars: 7000, maxTokens: 512, cacheTtlSeconds: 30 * 60, globalCache: false, escalation: 'no', timeoutMs: 8000 },
  profile_update: { maxInputTokens: 600, maxContextChars: 600, maxTokens: 256, cacheTtlSeconds: 24 * 3600, globalCache: false, escalation: 'no', timeoutMs: 8000 },
  // Aura contesta en una frase: poca salida y rápido; la caché corta (su agenda cambia).
  aura: { maxInputTokens: 2500, maxContextChars: 6000, maxTokens: 400, cacheTtlSeconds: 10 * 60, globalCache: false, escalation: 'no', timeoutMs: 8000 },
  weekly_review: { maxInputTokens: 3000, maxContextChars: 9000, maxTokens: 800, cacheTtlSeconds: 0, globalCache: false, escalation: 'no', timeoutMs: 8000 },
}

/** Tiempo máximo con Sonnet (docs/04 §4.2 paso 7). */
export const SONNET_TIMEOUT_MS = 20_000

/** Versión del esquema de salida; entra en la llave de caché. Súbela al cambiar un schema o prompt. */
export const SCHEMA_VERSION = 'v1'

/** Cuerpo máximo aceptado por la función ai (docs/08 §5). */
export const AI_MAX_BODY_BYTES = 16 * 1024
/** Cuerpo máximo del resto de funciones. */
export const MAX_BODY_BYTES = 32 * 1024

/** Estimación barata de tokens usada para los topes (docs/04 §5). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.2)
}
