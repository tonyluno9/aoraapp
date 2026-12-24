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
  /** Le preguntó a Haiku y espera la respuesta: el aro del logo se va llenando. */
  thinking: boolean
  /** Un pedido que le pasa otra parte de la app (la revisión de la captura: "no era eso, …"). */
  handoff: { text: string; at: number; typed: boolean } | null
  /** El último cambio que se puede deshacer (src/lib/voice/actions.ts). */
  undoId: string | null
  setUndoId: (undoId: string | null) => void
  /** El navegador reconoce sin internet. */
  local: boolean
  /** Contador: cada vez que sube, el asistente se pone atento sin esperar «Aura». */
  wakeAt: number
  /** Opciones de una pregunta de Aura ("¿Cambiar la app o anotarlo como tarea?"). */
  choices: string[] | null
  /** La opción que se tocó; el asistente la atiende. */
  chosen: { index: number; at: number } | null
  setChoices: (choices: string[] | null) => void
  choose: (index: number) => void
  setStatus: (status: VoiceStatus) => void
  setTranscript: (transcript: string) => void
  setFeedback: (feedback: string | null, undo?: boolean) => void
  setLocal: (local: boolean) => void
  setThinking: (thinking: boolean) => void
  /** Pásale a Aura un pedido, como si se lo dijeran. `typed`: lo escribió; contesta sin voz. */
  handOff: (text: string, typed?: boolean) => void
  /** Tocar el aro: atento al instante. */
  wake: () => void
}

export const useVoiceStore = create<VoiceState>((set) => ({
  status: 'apagado',
  transcript: '',
  feedback: null,
  feedbackUndo: false,
  thinking: false,
  handoff: null,
  undoId: null,
  setUndoId: (undoId) => set({ undoId }),
  local: false,
  wakeAt: 0,
  setStatus: (status) => set({ status }),
  setTranscript: (transcript) => set({ transcript }),
  setFeedback: (feedback, undo = false) => set({ feedback, feedbackUndo: Boolean(feedback) && undo }),
  setLocal: (local) => set({ local }),
  setThinking: (thinking) => set({ thinking }),
  handOff: (text, typed = false) => set({ handoff: { text, at: Date.now(), typed } }),
  wake: () => set({ wakeAt: Date.now() }),
  choices: null,
  chosen: null,
  setChoices: (choices) => set({ choices }),
  choose: (index) => set({ chosen: { index, at: Date.now() }, choices: null }),
}))
