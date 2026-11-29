import { create } from 'zustand'

/** Cómo abrir la hoja de captura: dictando de una vez o con texto ya escrito. */
export interface CaptureRequest {
  mode: 'voz' | 'texto'
  text?: string
  /** Interpretar el texto en cuanto abre la hoja (lo escribió en Inicio y dio Enter). */
  autorun?: boolean
  at: number
}

/** "Llegaste a la escuela. ¿Ya hiciste…?" (docs/09 §10). */
export interface ArrivalPrompt {
  id: string
  taskId: string
  taskTitle: string
  placeId: string
  placeName: string
}

interface UIState {
  captureOpen: boolean
  captureRequest: CaptureRequest | null
  paletteOpen: boolean
  /** Petición para el asistente de la semana (desde la paleta de comandos). */
  assistantRequest: { text: string; at: number } | null
  arrivalPrompts: ArrivalPrompt[]
  openCapture: () => void
  /** Abre la captura en modo voz o con texto. */
  startCapture: (request: Omit<CaptureRequest, 'at'>) => void
  clearCaptureRequest: () => void
  closeCapture: () => void
  setPalette: (open: boolean) => void
  togglePalette: () => void
  askAssistant: (text: string) => void
  clearAssistantRequest: () => void
  pushArrival: (prompt: Omit<ArrivalPrompt, 'id'>) => void
  dismissArrival: (id: string) => void
}

export const useUIStore = create<UIState>((set) => ({
  captureOpen: false,
  captureRequest: null,
  paletteOpen: false,
  assistantRequest: null,
  arrivalPrompts: [],
  openCapture: () => set({ captureOpen: true }),
  startCapture: (request) => set({ captureOpen: true, captureRequest: { ...request, at: Date.now() } }),
  clearCaptureRequest: () => set({ captureRequest: null }),
  closeCapture: () => set({ captureOpen: false, captureRequest: null }),
  setPalette: (open) => set({ paletteOpen: open }),
  togglePalette: () => set((state) => ({ paletteOpen: !state.paletteOpen })),
  askAssistant: (text) => set({ assistantRequest: { text, at: Date.now() } }),
  clearAssistantRequest: () => set({ assistantRequest: null }),
  pushArrival: (prompt) =>
    set((state) =>
      state.arrivalPrompts.some((item) => item.taskId === prompt.taskId)
        ? state
        : { arrivalPrompts: [...state.arrivalPrompts, { ...prompt, id: `${prompt.taskId}-${Date.now()}` }] },
    ),
  dismissArrival: (id) => set((state) => ({ arrivalPrompts: state.arrivalPrompts.filter((item) => item.id !== id) })),
}))
