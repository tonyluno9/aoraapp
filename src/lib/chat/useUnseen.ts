import { useChatStore } from '@/store/useChatStore'

/** ¿Aura escribió algo desde la última vez que se vio el chat? */
export function useUnseen(): boolean {
  return useChatStore((state) => {
    const last = state.messages[state.messages.length - 1]
    return Boolean(last && last.who === 'aura' && last.at > state.seenAt)
  })
}
