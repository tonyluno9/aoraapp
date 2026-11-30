/**
 * Cuánto se oye la voz de AORA ahora mismo (0 a 1) y si está hablando. Igual que el volumen
 * del micrófono (level.ts), va por fuera de React: el aro se suscribe y mueve el trazo en cada
 * cuadro sin volver a pintar la pantalla.
 */

type Listener<T> = (value: T) => void

const levelListeners = new Set<Listener<number>>()
const speakingListeners = new Set<Listener<boolean>>()
let level = 0
let speaking = false

export function publishSpeechLevel(value: number): void {
  level = value
  levelListeners.forEach((listener) => listener(value))
}

export function subscribeSpeechLevel(listener: Listener<number>): () => void {
  levelListeners.add(listener)
  listener(level)
  return () => {
    levelListeners.delete(listener)
  }
}

export function setSpeaking(value: boolean): void {
  if (speaking === value) return
  speaking = value
  if (!value) publishSpeechLevel(0)
  speakingListeners.forEach((listener) => listener(value))
}

export function subscribeSpeaking(listener: Listener<boolean>): () => void {
  speakingListeners.add(listener)
  listener(speaking)
  return () => {
    speakingListeners.delete(listener)
  }
}

export function isSpeaking(): boolean {
  return speaking
}

/**
 * Sigue el volumen de un audio que está sonando. Con Web Audio usa el volumen real; si el
 * navegador no lo deja (sin toque previo), una onda suave para que el aro igual "hable".
 * Devuelve la función para dejar de seguirlo.
 */
export function followAudio(analyser: AnalyserNode | null): () => void {
  let frame = 0
  let smooth = 0
  const data = analyser ? new Uint8Array(analyser.fftSize) : null
  const started = performance.now()
  const tick = () => {
    let target: number
    if (analyser && data) {
      analyser.getByteTimeDomainData(data)
      let sum = 0
      for (const sample of data) {
        const centered = (sample - 128) / 128
        sum += centered * centered
      }
      // La voz grabada ronda 0.02–0.15 de RMS: se estira a 0–1.
      target = Math.min(1, Math.sqrt(sum / data.length) * 6)
    } else {
      const t = (performance.now() - started) / 1000
      target = 0.35 + 0.25 * Math.sin(t * 9) * Math.sin(t * 2.3 + 1)
    }
    // Sube rápido y baja despacio, como el del micrófono.
    smooth = target > smooth ? smooth + (target - smooth) * 0.6 : smooth + (target - smooth) * 0.15
    publishSpeechLevel(smooth)
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  return () => {
    cancelAnimationFrame(frame)
    publishSpeechLevel(0)
  }
}
