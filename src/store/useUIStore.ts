import { create } from 'zustand'

interface UIState {
  captureOpen: boolean
  paletteOpen: boolean
  /** Petición para el asistente de la semana (desde la paleta de comandos). */
  assistantRequest: { text: string; at: number } | null
  openCapture: () => void
  closeCapture: () => void
  setPalette: (open: boolean) => void
  togglePalette: () => void
  askAssistant: (text: string) => void
  clearAssistantRequest: () => void
}

export const useUIStore = create<UIState>((set) => ({
  captureOpen: false,
  paletteOpen: false,
  assistantRequest: null,
  openCapture: () => set({ captureOpen: true }),
  closeCapture: () => set({ captureOpen: false }),
  setPalette: (open) => set({ paletteOpen: open }),
  togglePalette: () => set((state) => ({ paletteOpen: !state.paletteOpen })),
  askAssistant: (text) => set({ assistantRequest: { text, at: Date.now() } }),
  clearAssistantRequest: () => set({ assistantRequest: null }),
}))
