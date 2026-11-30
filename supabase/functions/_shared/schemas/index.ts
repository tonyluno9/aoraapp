/** Esquema zod por acción. Se compilan una vez por proceso (no por petición). */
import type { AIAction } from '../contracts.ts'
import { InterpretOutput, InterpretWire, normalizeInterpret } from './interpret.ts'
import { AnalyzeDayOutput, AskOutput, AuraOutput, EstimateOutput, ProfileUpdateOutput, ReplanOutput } from './others.ts'

export { WeeklyReviewOutput, type WeeklyReviewContent } from './others.ts'
export { InterpretOutput, AnalyzeDayOutput, AskOutput, AuraOutput, EstimateOutput, ProfileUpdateOutput, ReplanOutput }

/**
 * Esquema que se manda a Claude por acción. `interpret` usa una variante con menos campos
 * nullable (límite de la API: 16 uniones por esquema); `normalizeOutput` la lleva al contrato.
 */
export const OUTPUT_SCHEMAS = {
  interpret: InterpretWire,
  estimate: EstimateOutput,
  analyze_day: AnalyzeDayOutput,
  replan: ReplanOutput,
  ask: AskOutput,
  profile_update: ProfileUpdateOutput,
  aura: AuraOutput,
} satisfies Record<AIAction, unknown>

/** Lleva la salida ya validada del modelo a la forma del contrato (`AIResultByAction`). */
export function normalizeOutput(action: AIAction, parsed: unknown): unknown {
  if (parsed === null || parsed === undefined) return null
  if (action === 'interpret') return normalizeInterpret(parsed as Parameters<typeof normalizeInterpret>[0])
  return parsed
}
