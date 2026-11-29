/**
 * Llaves de ai_cache (docs/04 §4.2 paso 6, §5.1 y §5.2).
 */
import type { AIAction, AIModel } from '../contracts.ts'
import { contextHashInput } from './agenda.ts'
import { SCHEMA_VERSION } from './budgets.ts'
import { sha256Hex } from './crypto.ts'
import { foldText, normalizeText } from './text.ts'

/** sha256 del contexto (agenda con la hora redondeada a 30 min). */
export function contextHash(agenda: string): Promise<string> {
  return sha256Hex(contextHashInput(agenda))
}

const CONNECTORS = new Set(['de', 'del', 'para', 'a', 'al', 'con', 'y', 'la', 'el', 'los', 'las'])

/**
 * Título normalizado para la caché global de estimate: sin nombres propios (palabras con
 * mayúscula que no inician oración) ni conectores colgando. "Imprimir encargo de Juan" →
 * "imprimir encargo".
 */
export function normalizeTitleForEstimate(title: string): string {
  const words = normalizeText(title).split(' ')
  const kept: string[] = []
  words.forEach((word, index) => {
    const startsSentence = index === 0 || /[.!?]$/.test(words[index - 1] ?? '')
    if (!startsSentence && /^\p{Lu}/u.test(word)) return
    kept.push(word)
  })
  while (kept.length > 1 && CONNECTORS.has(foldText(kept[kept.length - 1]))) kept.pop()
  return foldText(kept.join(' ')).replace(/[^\p{L}\d ]/gu, '').replace(/\s+/g, ' ').trim()
}

export interface CacheKeyInput {
  action: AIAction
  model: AIModel
  text: string
  agenda: string
  /** Para estimate. */
  title?: string
  category?: string
  /** Datos de payload que cambian la respuesta (números, movibles, huecos). */
  payloadDigest?: string
}

/** Llave sha256 de la respuesta en caché. */
export async function aiCacheKey(input: CacheKeyInput): Promise<string> {
  if (input.action === 'estimate') {
    const title = normalizeTitleForEstimate(input.title ?? input.text)
    return sha256Hex(['estimate', input.model, title, input.category ?? 'personal', SCHEMA_VERSION].join('|'))
  }
  const ctx = await contextHash(input.agenda)
  const parts = [input.action, input.model, foldText(input.text), ctx]
  if (input.payloadDigest) parts.push(input.payloadDigest)
  parts.push(SCHEMA_VERSION)
  return sha256Hex(parts.join('|'))
}
