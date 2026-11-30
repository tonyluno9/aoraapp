import { getConstructor } from '../speech'

/**
 * Escucha continua para el asistente (docs/09 §4.4). Cada frase llega por separado: mientras
 * se habla (`final: false`) y cuando termina, tras una pausa (`final: true`). Si el navegador
 * corta (silencio largo, límite de tiempo), avisa con `onEnd` y quien la usa la vuelve a abrir.
 *
 * Cuando el navegador puede reconocer sin internet (Chrome con el paquete de español), se pide
 * así: el audio no sale del equipo. Si no, el navegador usa su servicio en línea.
 */

interface SegmentAlternative {
  transcript: string
}

interface SegmentResult {
  readonly isFinal: boolean
  readonly length: number
  [index: number]: SegmentAlternative
}

interface SegmentEvent {
  resultIndex: number
  results: { readonly length: number; [index: number]: SegmentResult }
}

interface ContinuousRecognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  processLocally?: boolean
  onresult: ((event: SegmentEvent) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  abort: () => void
}

interface AvailabilityApi {
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>
}

export interface Segment {
  index: number
  text: string
  final: boolean
}

export interface ListenerHandlers {
  onSegment: (segment: Segment) => void
  onEnd: () => void
  /** `not-allowed`, `audio-capture`, `network`… (no llegan `no-speech` ni `aborted`). */
  onError: (code: string) => void
}

export const LANG = 'es-MX'

/** ¿Este navegador reconoce español sin mandar el audio a internet? */
export async function canListenLocally(): Promise<boolean> {
  const Constructor = getConstructor() as unknown as AvailabilityApi | null
  if (!Constructor?.available) return false
  try {
    return (await Constructor.available({ langs: [LANG], processLocally: true })) === 'available'
  } catch {
    return false
  }
}

export function startListener(handlers: ListenerHandlers, local: boolean): { stop: () => void } | null {
  const Constructor = getConstructor() as unknown as (new () => ContinuousRecognition) | null
  if (!Constructor) return null
  const recognition = new Constructor()
  recognition.lang = LANG
  recognition.continuous = true
  recognition.interimResults = true
  if (local && 'processLocally' in recognition) recognition.processLocally = true

  let active = true
  recognition.onresult = (event) => {
    if (!active) return
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index]
      const text = (result[0]?.transcript ?? '').replace(/\s+/g, ' ').trim()
      handlers.onSegment({ index, text, final: result.isFinal })
    }
  }
  recognition.onerror = (event) => {
    if (!active || event.error === 'no-speech' || event.error === 'aborted') return
    handlers.onError(event.error)
  }
  recognition.onend = () => {
    if (!active) return
    active = false
    handlers.onEnd()
  }

  try {
    recognition.start()
  } catch {
    return null
  }

  return {
    stop: () => {
      active = false
      try {
        recognition.abort()
      } catch {
        // Ya estaba detenido.
      }
    },
  }
}
