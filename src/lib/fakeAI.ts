import { analyzePhrase, type ParseContext, type PhraseAnalysis } from './parser'

export type AIStage = 'escuchando' | 'entendiendo' | 'buscando' | 'listo'

export const STAGE_LABEL: Record<AIStage, string> = {
  escuchando: 'Escuchando…',
  entendiendo: 'Entendiendo lo que dijiste…',
  buscando: 'Buscando huecos en tu semana…',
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
  const total = 900 + Math.round(Math.random() * 500)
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
 * Punto de enganche para la IA real. Hoy devuelve lo mismo que recibe.
 *
 * Cuando haya IA: si `result.needsAI` es true (confianza baja o una condición que el
 * intérprete no supo convertir), mandar la frase y el resultado determinista a la IA y
 * devolver un `PhraseAnalysis` corregido con la misma forma. Si `needsAI` es false, no se
 * llama a nadie: así se gasta lo mínimo.
 */
export async function maybeRefineWithAI(
  result: PhraseAnalysis,
  _text: string,
): Promise<PhraseAnalysis> {
  return result
}
