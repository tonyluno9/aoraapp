/** System prompts por acción (constantes congeladas para aprovechar la caché de prompt). */
import type { AIAction } from '../contracts.ts'
import { ANALYZE_DAY_SYSTEM } from './analyze_day.ts'
import { ASK_SYSTEM } from './ask.ts'
import { AURA_SYSTEM } from './aura.ts'
import { ESTIMATE_SYSTEM } from './estimate.ts'
import { INTERPRET_SYSTEM } from './interpret.ts'
import { PROFILE_UPDATE_SYSTEM } from './profile_update.ts'
import { REPLAN_SYSTEM } from './replan.ts'

export { WEEKLY_REVIEW_SYSTEM } from './weekly_review.ts'

export const SYSTEM_PROMPTS: Record<AIAction, string> = {
  interpret: INTERPRET_SYSTEM,
  estimate: ESTIMATE_SYSTEM,
  analyze_day: ANALYZE_DAY_SYSTEM,
  replan: REPLAN_SYSTEM,
  ask: ASK_SYSTEM,
  profile_update: PROFILE_UPDATE_SYSTEM,
  aura: AURA_SYSTEM,
}
