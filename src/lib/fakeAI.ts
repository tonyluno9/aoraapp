import { analyzePhrase, type ParseContext, type PhraseAnalysis } from './parser'
import type { RouterDeps } from './ai/router'

export type AIStage = 'escuchando' | 'entendiendo' | 'buscando' | 'revisando' | 'listo'

export const STAGE_LABEL: Record<AIStage, string> = {
  escuchando: 'Escuchando…',
  entendiendo: 'Entendiendo lo que dijiste…',
  buscando: 'Buscando huecos en tu semana…',
  revisando: 'Esta parte la reviso con IA…',
  listo: 'Listo',
}

/** Frase de la demostración por voz. */
export const DEMO_DICTATION =
  'Mañana tengo que entregar el reporte de Cálculo, el viernes voy al dentista a las tres y necesito estudiar para el examen del martes'

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

/**
 * Envuelve al intérprete con los tiempos y estados de una IA.
 * No hay ninguna llamada a un servicio externo: todo se resuelve aquí con el intérprete
 * determinista, que además dice qué tan seguro está (`confidence`, `needsAI`).
 */
export async function interpretWithAI(
  text: string,
  onStage: (stage: AIStage) => void,
  options: { skipListening?: boolean; context?: ParseContext; now?: Date } = {},
): Promise<PhraseAnalysis> {
  const total = 600 + Math.round(Math.random() * 300)
  const slice = Math.round(total / 3)

  if (!options.skipListening) {
    onStage('escuchando')
    await wait(slice)
  }

  onStage('entendiendo')
  await wait(slice)

  onStage('buscando')
  await wait(slice)

  const result = analyzePhrase(text, options.now ?? new Date(), options.context ?? {})
  onStage('listo')
  return result
}

/**
 * Refina con la IA real lo que entendió el intérprete (docs/04-ia.md §2).
 *
 * Si `result.needsAI` es false, no se llama a nadie. Si es true, el enrutador decide la
 * acción (interpret / estimate / profile_update), la manda con la agenda compacta y
 * convierte la respuesta a la misma forma. En modo local, sin sesión, sin cuota o si la IA
 * falla, devuelve `result` tal cual. La hoja de captura usa `routeCapture` directamente
 * porque además necesita la insignia, la aclaración y la cuota.
 */
export async function maybeRefineWithAI(
  result: PhraseAnalysis,
  text: string,
  deps?: RouterDeps,
): Promise<PhraseAnalysis> {
  if (!result.needsAI) return result
  const { routeCapture } = await import('./ai/router')
  let routerDeps = deps
  if (!routerDeps) {
    const { useAppStore, planContextFrom } = await import('@/store/useAppStore')
    const state = useAppStore.getState()
    routerDeps = { state, planContext: planContextFrom(state, new Date()) }
  }
  const outcome = await routeCapture(text, routerDeps)
  if (outcome.blocked || outcome.assistant) return result
  return outcome.usedAI && outcome.badge === 'con_ia' ? outcome.analysis : result
}
