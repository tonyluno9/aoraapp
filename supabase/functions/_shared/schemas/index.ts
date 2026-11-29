/** Esquema zod por acción. Se compilan una vez por proceso (no por petición). */
import type { AIAction } from '../contracts.ts'
import { InterpretOutput } from './interpret.ts'
import { AnalyzeDayOutput, AskOutput, EstimateOutput, ProfileUpdateOutput, ReplanOutput } from './others.ts'

export { WeeklyReviewOutput, type WeeklyReviewContent } from './others.ts'
export { InterpretOutput, AnalyzeDayOutput, AskOutput, EstimateOutput, ProfileUpdateOutput, ReplanOutput }

export const OUTPUT_SCHEMAS = {
  interpret: InterpretOutput,
  estimate: EstimateOutput,
  analyze_day: AnalyzeDayOutput,
  replan: ReplanOutput,
  ask: AskOutput,
  profile_update: ProfileUpdateOutput,
} satisfies Record<AIAction, unknown>
