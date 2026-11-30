import { useAppStore } from '@/store/useAppStore'

/**
 * Sonidos cortos para saber qué pasa sin mirar la pantalla (docs/09 §4.7). Se hacen con Web Audio
 * (sin archivos): notas suaves de 60–150 ms, a volumen bajo, que no se confunden con la voz.
 *
 *  - escucha:  dos notas que suben. Ya abrí el micrófono: habla.
 *  - oido:     un toque corto. Ya te oí; lo estoy entendiendo.
 *  - listo:    dos notas alegres. Hice el cambio.
 *  - guardado: tres notas que suben. Guardé tus tareas.
 *  - duda:     dos notas que bajan. No entendí.
 *
 * Se apagan en Ajustes → Preferencias (`voiceSounds`).
 */

export type Cue = 'escucha' | 'oido' | 'listo' | 'guardado' | 'duda'

interface Note {
  /** Hz. */
  freq: number
  /** Inicio, en segundos desde que suena. */
  at: number
  /** Duración, en segundos. */
  dur: number
  /** Si se desliza a otra frecuencia (Hz). */
  to?: number
  type?: OscillatorType
  gain?: number
}

const C5 = 523.25
const E5 = 659.25
const G5 = 783.99
const B5 = 987.77
const C6 = 1046.5
const A4 = 440
const F4 = 349.23

const CUES: Record<Cue, Note[]> = {
  escucha: [
    { freq: E5, at: 0, dur: 0.09 },
    { freq: B5, at: 0.08, dur: 0.13 },
  ],
  oido: [{ freq: 880, to: 660, at: 0, dur: 0.09, type: 'triangle', gain: 0.7 }],
  listo: [
    { freq: G5, at: 0, dur: 0.1 },
    { freq: C6, at: 0.09, dur: 0.16 },
  ],
  guardado: [
    { freq: C5, at: 0, dur: 0.1 },
    { freq: E5, at: 0.09, dur: 0.1 },
    { freq: G5, at: 0.18, dur: 0.22 },
  ],
  duda: [
    { freq: A4, at: 0, dur: 0.12, type: 'triangle' },
    { freq: F4, at: 0.12, dur: 0.18, type: 'triangle' },
  ],
}

/** Volumen general: se oye, pero por debajo de la voz de AORA. */
const VOLUME = 0.09

let context: AudioContext | null = null

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || !window.AudioContext) return null
  context ??= new window.AudioContext()
  // Sin un toque previo el navegador lo deja en pausa: se intenta despertar (si no, no suena).
  if (context.state === 'suspended') void context.resume().catch(() => undefined)
  return context
}

export function playCue(cue: Cue): void {
  if (!useAppStore.getState().voiceSounds) return
  const ctx = audio()
  if (!ctx) return
  try {
    const start = ctx.currentTime + 0.01
    for (const note of CUES[cue]) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = note.type ?? 'sine'
      osc.frequency.setValueAtTime(note.freq, start + note.at)
      if (note.to) osc.frequency.exponentialRampToValueAtTime(note.to, start + note.at + note.dur)
      // Entra en 10 ms y se apaga suave: sin chasquidos.
      const peak = VOLUME * (note.gain ?? 1)
      gain.gain.setValueAtTime(0.0001, start + note.at)
      gain.gain.exponentialRampToValueAtTime(peak, start + note.at + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.at + note.dur)
      osc.connect(gain).connect(ctx.destination)
      osc.start(start + note.at)
      osc.stop(start + note.at + note.dur + 0.02)
    }
  } catch {
    // Sin audio: no pasa nada.
  }
}
