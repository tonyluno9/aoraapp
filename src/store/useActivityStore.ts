import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/**
 * "Lo que hizo Aura" (docs/17 §3.4), como el registro de Muse: cada cambio que hizo por voz, por
 * su cuenta (metas, repaso nocturno) o con tu aprobación, con su hora. Vive en el dispositivo:
 * máximo 150 entradas de los últimos 30 días.
 */

export type ActivityKind = 'voz' | 'meta' | 'memoria' | 'propuesta' | 'aviso' | 'repaso'

export interface ActivityEntry {
  id: string
  at: string
  kind: ActivityKind
  text: string
}

interface ActivityState {
  entries: ActivityEntry[]
  /** Propuestas que la persona descartó (src/lib/proposals.ts): no vuelven a salir. */
  dismissed: string[]
  log: (kind: ActivityKind, text: string) => void
  dismiss: (id: string) => void
  clear: () => void
}

const MAX = 150
const KEEP_MS = 30 * 86_400_000
let counter = 0

export const useActivityStore = create<ActivityState>()(
  persist(
    (set) => ({
      entries: [],
      dismissed: [],
      dismiss: (id) => set((state) => ({ dismissed: [id, ...state.dismissed.filter((item) => item !== id)].slice(0, 200) })),
      log: (kind, text) => {
        const clean = text.replace(/\s+/g, ' ').trim().slice(0, 300)
        if (!clean) return
        counter += 1
        const now = Date.now()
        set((state) => ({
          entries: [
            { id: `act-${now.toString(36)}-${counter}`, at: new Date(now).toISOString(), kind, text: clean },
            ...state.entries.filter((entry) => now - new Date(entry.at).getTime() < KEEP_MS),
          ].slice(0, MAX),
        }))
      },
      clear: () => set({ entries: [] }),
    }),
    { name: 'aoraa-actividad', version: 1 },
  ),
)

/** Para llamarlo desde fuera de React (motor de metas, avisos, Aura). */
export function logActivity(kind: ActivityKind, text: string): void {
  useActivityStore.getState().log(kind, text)
}
