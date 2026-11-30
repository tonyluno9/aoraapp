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
  /** `done[0]` sigue el pedido que ya estaba abierto (lo dicho antes del primer «Aura»). */
  continued: boolean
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
    if (!awake || from >= total) return { done: [], tail: awake ? '' : null, consumed: from, total, woke: false, continued: false }
    return { done: [], tail: clean(original.slice(from)), consumed: from, total, woke: false, continued: false }
  }

  const done: string[] = []
  let continued = false
  // Lo que venía antes del primer «Aura», si ya estaba atenta, también es un pedido.
  if (awake) {
    const before = clean(trimTrail(original.slice(from, starts[0] - 1)))
    if (before) {
      done.push(before)
      continued = true
    }
  }
  for (let i = 0; i < starts.length - 1; i += 1) {
    const part = clean(trimTrail(original.slice(starts[i], starts[i + 1] - 1)))
    if (part) done.push(part)
  }
  const last = starts[starts.length - 1]
  return { done, tail: clean(original.slice(last)), consumed: last, total, woke: true, continued }
}

/**
 * Cuándo actuar con lo que va oyendo (docs/09 §4.4). Una orden corta ("modo día") se hace al
 * cerrar la frase. Las tareas y lo que va a Haiku esperan `patientMs` de silencio: al dictar se
 * hacen pausas para pensar, el navegador cierra la frase en cada una, y lo que se diga después se
 * pega al mismo pedido. Un «Aura» nuevo cierra lo que estaba esperando.
 */
export class RequestGate {
  private held: string | null = null
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly options: {
      act: (text: string) => void
      isQuick: (text: string) => boolean
      settleMs: number
      patientMs: number
    },
  ) {}

  /**
   * Lo nuevo de un tramo ya partido con `splitWakes`. `onTail` llega con el pedido en curso antes
   * de actuar (para despertar y mostrarlo); `onRun`, justo antes de actuar con él.
   */
  feed(split: WakeSplit, final: boolean, hooks: { onTail: (request: string) => void; onRun: () => void }): void {
    clearTimeout(this.timer)
    const parts = [...split.done]
    if (this.held !== null && (split.woke || parts.length > 0)) {
      if (split.continued && parts.length > 0) parts[0] = `${this.held} ${parts[0]}`
      else parts.unshift(this.held)
      this.held = null
    }
    for (const part of parts) this.options.act(part)
    if (split.tail === null) return
    const request = this.held !== null && split.tail ? `${this.held} ${split.tail}` : (this.held ?? split.tail)
    hooks.onTail(request)
    if (!request) return
    const run = () => {
      this.held = null
      hooks.onRun()
      this.options.act(request)
    }
    if (this.options.isQuick(request)) {
      if (final) run()
      else this.timer = setTimeout(run, this.options.settleMs)
      return
    }
    if (final) this.held = request
    this.timer = setTimeout(run, this.options.patientMs)
  }

  cancel(): void {
    clearTimeout(this.timer)
    this.held = null
  }
}
