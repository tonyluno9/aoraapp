import { create } from 'zustand'

/**
 * Estado del asistente que escucha (docs/09 §4.4). No se guarda: cada vez que abre la app
 * empieza en `apagado` y, si la persona dejó encendido "Escuchar siempre", arranca solo.
 *
 * - `apagado`: no escucha (la persona no lo ha encendido, o lo apagó).
 * - `esperando`: escucha y espera su nombre, «Aura».
 * - `atento`: oyó «Aura» (o tocaron el aro) y está tomando el pedido.
 * - `pausa`: encendido, pero la hoja de captura usa el micrófono o la pestaña no se ve.
 * - `bloqueado`: el navegador no dio permiso del micrófono.
 * - `sin-soporte`: este navegador no reconoce voz (Firefox).
 */
export type VoiceStatus = 'apagado' | 'esperando' | 'atento' | 'pausa' | 'bloqueado' | 'sin-soporte'

interface VoiceState {
  status: VoiceStatus
  /** Lo que va oyendo después de «Aura». */
  transcript: string
  /** Lo que hizo con el último pedido ("Abriendo tu semana"), unos segundos. */
  feedback: string | null
  /** Lo último fue borrar: la pastilla ofrece Deshacer. */
  feedbackUndo: boolean
  /** El navegador reconoce sin internet. */
  local: boolean
  /** Contador: cada vez que sube, el asistente se pone atento sin esperar «Aura». */
  wakeAt: number
  setStatus: (status: VoiceStatus) => void
  setTranscript: (transcript: string) => void
  setFeedback: (feedback: string | null, undo?: boolean) => void
  setLocal: (local: boolean) => void
  /** Tocar el aro: atento al instante. */
  wake: () => void
}

export const useVoiceStore = create<VoiceState>((set) => ({
  status: 'apagado',
  transcript: '',
  feedback: null,
  feedbackUndo: false,
  local: false,
  wakeAt: 0,
  setStatus: (status) => set({ status }),
  setTranscript: (transcript) => set({ transcript }),
  setFeedback: (feedback, undo = false) => set({ feedback, feedbackUndo: Boolean(feedback) && undo }),
  setLocal: (local) => set({ local }),
  wake: () => set({ wakeAt: Date.now() }),
}))
