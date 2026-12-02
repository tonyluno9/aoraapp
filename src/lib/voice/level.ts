/**
 * Cuánto se oye ahora mismo (0 a 1), para el aro que se llena con la voz. Va por fuera de
 * React: el aro se suscribe y mueve el trazo en cada cuadro sin volver a pintar la pantalla.
 */

import { attachRecorder } from './recorder'

type Listener = (level: number) => void

const listeners = new Set<Listener>()
let current = 0

export function publishLevel(level: number): void {
  current = level
  listeners.forEach((listener) => listener(level))
}

export function subscribeLevel(listener: Listener): () => void {
  listeners.add(listener)
  listener(current)
  return () => {
    listeners.delete(listener)
  }
}

/** Abre el micrófono y publica el volumen, suavizado: sube rápido y baja despacio. */
export async function startMicLevel(): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  })
  const AudioContextClass =
    window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const context = new AudioContextClass()
  if (context.state === 'suspended') await context.resume().catch(() => undefined)
  const source = context.createMediaStreamSource(stream)
  const analyser = context.createAnalyser()
  analyser.fftSize = 1024
  source.connect(analyser)
  // Los últimos segundos, para que Whisper transcriba el pedido (recorder.ts).
  const detachRecorder = attachRecorder(context, source)
  const samples = new Float32Array(analyser.fftSize)

  let smooth = 0
  let frame = 0
  const tick = () => {
    analyser.getFloatTimeDomainData(samples)
    let sum = 0
    for (let index = 0; index < samples.length; index += 1) sum += samples[index] * samples[index]
    const rms = Math.sqrt(sum / samples.length)
    // De -55 dB (cuarto en silencio) a -12 dB (voz fuerte, cerca).
    const db = 20 * Math.log10(Math.max(rms, 1e-6))
    const target = Math.min(1, Math.max(0, (db + 55) / 43))
    smooth += (target - smooth) * (target > smooth ? 0.45 : 0.08)
    publishLevel(smooth)
    frame = window.requestAnimationFrame(tick)
  }
  frame = window.requestAnimationFrame(tick)

  return () => {
    window.cancelAnimationFrame(frame)
    detachRecorder()
    source.disconnect()
    stream.getTracks().forEach((track) => track.stop())
    void context.close().catch(() => undefined)
    publishLevel(0)
  }
}
