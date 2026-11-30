import { foldSpeech } from './commands'

/**
 * Dónde está «Aura» en lo que va oyendo el reconocedor (docs/09 §4.4). El reconocedor junta en
 * un mismo tramo todo lo que se dice sin pausa larga: "Aura, modo día, Aura, muéstrame mi
 * semana" llega como un solo texto que crece. Por eso su nombre cuenta en cualquier parte (es
 * una palabra rara en la plática) y cada «Aura» abre un pedido nuevo. Lo ya atendido de un
 * tramo se salta contando palabras.
 */

const WAKE_WORD = /^(?:aura|aora|ahura)$/

export interface WakeSplit {
  /** Pedidos ya cerrados: después de cada uno vino otro «Aura». */
  done: string[]
  /** Lo que va después del último «Aura» (o todo, si ya estaba atenta). null: nada pendiente. */
  tail: string | null
  /** Palabras del tramo que ya se pueden dar por atendidas (todo lo anterior a `tail`). */
  consumed: number
  /** Total de palabras del tramo. */
  total: number
  /** Se oyó «Aura» en lo nuevo. */
  woke: boolean
}

/**
 * Parte lo nuevo de un tramo (desde la palabra `from`) en pedidos. `awake`: ya había dicho
 * «Aura» antes (o tocó el aro), así que lo nuevo es pedido aunque no traiga el nombre.
 */
export function splitWakes(text: string, from: number, awake: boolean): WakeSplit {
  const original = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  const folded = original.map((word) => foldSpeech(word))
  const total = original.length
  const starts: number[] = []
  for (let index = Math.max(0, from); index < total; index += 1) {
    const word = folded[index]
    // "oye Laura" / "hey Laura": al hablar se pegan las dos palabras.
    const laura = word === 'laura' && (folded[index - 1] === 'oye' || folded[index - 1] === 'hey')
    if (WAKE_WORD.test(word) || laura) starts.push(index + 1)
  }

  const clean = (words: string[]) => words.join(' ').replace(/^[,.\s]+|[,.\s]+$/g, '').trim()
  // Quita muletillas que quedan pegadas antes del nombre ("oye", "hey") al final de un pedido.
  const trimTrail = (words: string[]) => {
    const copy = [...words]
    while (copy.length && /^(?:oye|hey|ok|okey|y)[,.]?$/i.test(foldSpeech(copy[copy.length - 1]))) copy.pop()
    return copy
  }

  if (!starts.length) {
    if (!awake || from >= total) return { done: [], tail: awake ? '' : null, consumed: from, total, woke: false }
    return { done: [], tail: clean(original.slice(from)), consumed: from, total, woke: false }
  }

  const done: string[] = []
  // Lo que venía antes del primer «Aura», si ya estaba atenta, también es un pedido.
  if (awake) {
    const before = clean(trimTrail(original.slice(from, starts[0] - 1)))
    if (before) done.push(before)
  }
  for (let i = 0; i < starts.length - 1; i += 1) {
    const part = clean(trimTrail(original.slice(starts[i], starts[i + 1] - 1)))
    if (part) done.push(part)
  }
  const last = starts[starts.length - 1]
  return { done, tail: clean(original.slice(last)), consumed: last, total, woke: true }
}
