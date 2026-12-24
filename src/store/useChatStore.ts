import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Change } from '@/lib/chat/changes'

/**
 * La conversación con Aura (docs/20): un solo chat con todo lo que le pides, por escrito o por
 * voz y desde cualquier pantalla, y lo que ella hizo o preguntó. Vive en el dispositivo (los
 * últimos 200 mensajes); se borra al cerrar sesión o desde Ajustes → Lo que Aura sabe de ti.
 */

export interface ChatMessage {
  id: string
  who: 'tu' | 'aura'
  text: string
  /** Milisegundos. */
  at: number
  /** Lo que cambió en la agenda con este mensaje: se ve como tarjeta. */
  changes?: Change[]
  /** "Ver": dónde se ve lo que contestó. */
  link?: string
  /** El deshacer que le toca; solo sirve mientras sea lo último que se hizo (actions.ts). */
  undoId?: string
  /** Lo que Aura escribió por su cuenta (src/lib/chat/proactive.ts): no se repite. */
  key?: string
  /** Tarea de la que pregunta un seguimiento ("¿Hiciste…?"). */
  askTaskId?: string
  /** Visita no planeada que se puede confirmar aquí (docs/06 §7b). */
  visitId?: string
  /** Seguimiento ya contestado. */
  answered?: boolean
  /** Lo que se puede pedir de un toque mientras sea lo último dicho. */
  suggest?: string[]
  /** Se deshizo: la tarjeta queda tachada. */
  undone?: boolean
}

interface ChatState {
  messages: ChatMessage[]
  /** Qué está haciendo Aura ahora ("Revisando tu agenda…"); null: nada. No se guarda. */
  working: string | null
  /** Cuándo se vio el chat por última vez, para marcar lo nuevo. */
  seenAt: number
  /** La cuenta de esta plática: si entra otra persona, empieza vacía. */
  owner: string | null
  claim: (userId: string) => void
  add: (message: Omit<ChatMessage, 'id' | 'at'> & { at?: number }) => string
  patch: (id: string, patch: Partial<ChatMessage>) => void
  setWorking: (working: string | null) => void
  markSeen: () => void
  clear: () => void
}

const MAX = 200
let counter = 0

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
      owner: null,
      claim: (userId) => {
        const { owner } = get()
        if (owner === userId) return
        set({ owner: userId, ...(owner ? { messages: [], working: null } : {}) })
      },
      messages: [],
      working: null,
      seenAt: 0,
      add: (message) => {
        counter += 1
        const at = message.at ?? Date.now()
        const id = `msg-${at.toString(36)}-${counter}`
        set((state) => ({ messages: [...state.messages, { ...message, id, at }].slice(-MAX) }))
        return id
      },
      patch: (id, patch) =>
        set((state) => ({ messages: state.messages.map((item) => (item.id === id ? { ...item, ...patch } : item)) })),
      setWorking: (working) => set({ working }),
      markSeen: () => set({ seenAt: Date.now() }),
      clear: () => set({ messages: [], working: null }),
    }),
    {
      name: 'aoraa-chat',
      version: 1,
      partialize: (state) => ({ messages: state.messages, seenAt: state.seenAt, owner: state.owner }),
    },
  ),
)

/** Los últimos turnos para el modelo: "Tú: …" / "Aura: …", recortados. */
export function chatHistory(messages: ChatMessage[], limit = 14, maxChars = 320): Array<{ who: 'tu' | 'aura'; text: string }> {
  const since = Date.now() - 36 * 3_600_000
  return messages
    .filter((message) => message.at >= since)
    .slice(-limit)
    .map((message) => ({ who: message.who, text: message.text.slice(0, maxChars) }))
}
