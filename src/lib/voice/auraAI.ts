import type { AuraResult } from '../../../supabase/functions/_shared/contracts.ts'
import { callAI, failureMessage } from '../ai/client'
import { buildContext } from '../ai/router'
import { checkQuota, useAIStatus } from '../ai/status'
import { CLOUD_ENABLED } from '../cloud/mode'
import { currentRouterDeps } from '../ai/deps'
import { answerFor } from './answers'
import { conversationLines, expiredLines } from './conversation'
import { memoryLines } from '../memory'
import { learnedSummary } from '../learning'
import { goalLines } from '../goals'

/**
 * Lo que las reglas de Aura no entendieron se lo pregunta a Haiku (acción `aura` de la función
 * `ai`, docs/09 §4.4): decide si es tarea, orden de la app, pregunta de productividad o algo que
 * no le toca, y contesta en una frase. Tiene su propia cuota diaria ('aura'). Nunca lanza.
 */
export type AuraOutcome = { ok: true; result: AuraResult } | { ok: false; message: string; local: boolean }

export async function askAura(text: string, signal?: AbortSignal): Promise<AuraOutcome> {
  if (!CLOUD_ENABLED) return { ok: false, message: '', local: true }
  const now = new Date()
  const quota = checkQuota('aura', useAIStatus.getState(), now)
  if (!quota.ok) {
    return { ok: false, local: false, message: failureMessage({ error: quota.reason, resets_at: quota.resetsAt }) }
  }
  const deps = currentRouterDeps(signal)
  const { context } = buildContext(deps.state, now, 'aura', deps.travelLookup)
  // Un resumen que la app ya sabe: cómo va la semana y qué sigue. Haiku contesta con esto.
  const state = [
    answerFor({ kind: 'answer', topic: 'estado', text: '' }, deps.state, now),
    answerFor({ kind: 'answer', topic: 'siguiente', text: '' }, deps.state, now),
    answerFor({ kind: 'answer', topic: 'sueno', text: '' }, deps.state, now),
  ].join(' ')
  // Lo que sabe de la persona (si lo dejó aprender) y la plática reciente: con tope fijo, para que
  // una conversación larga no sature el contexto (docs/09 §4.4b).
  const profile = deps.state.profile
  // Las metas siempre van (son de la persona, no algo aprendido): así contesta "¿cómo voy?".
  const goals = goalLines(profile.goals, deps.state.tasks, now)
  const memory =
    profile.memoryEnabled === false ? goals : [...memoryLines(profile.memories), ...learnedSummary(profile.learnedDurations), ...goals]
  const history = conversationLines(now.getTime(), text)
  // Lo que pasó antes de la ventana: el resumen que siempre viaja y, si hay, lo que falta resumir.
  const summary = profile.memoryEnabled === false ? '' : (profile.conversationSummary?.text ?? '')
  const toSummarize = profile.memoryEnabled === false ? [] : expiredLines()
  const payload = {
    state,
    ...(memory.length ? { memory } : {}),
    ...(summary ? { summary } : {}),
    ...(toSummarize.length ? { to_summarize: toSummarize } : {}),
    ...(history.length ? { history } : {}),
  }
  const response = await callAI({ action: 'aura', text, context, payload }, { signal, timeoutMs: 9000 })
  const status = useAIStatus.getState()
  if (response.ok) {
    status.recordQuota(response.quota)
    return { ok: true, result: response.result as AuraResult }
  }
  if (response.error === 'quota_exceeded' || response.error === 'cost_cap') status.recordExhausted('aura', response.resets_at)
  return { ok: false, local: response.error === 'local_mode', message: response.message_es }
}
