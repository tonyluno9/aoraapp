import { useEffect } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { useChatStore } from '@/store/useChatStore'
import { useVoiceStore } from '@/store/useVoiceStore'
import { planProactive } from './proactive'

/** Al abrir espera a que baje lo de la nube: el resumen del día no debe salir con datos viejos. */
const FIRST_MS = 6000
const EVERY_MS = 5 * 60_000

/** Revisa si Aura tiene algo que decir: al abrir, al volver a la app y cada cinco minutos. */
export function useProactive(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return
    const check = () => {
      if (document.visibilityState !== 'visible') return
      const chat = useChatStore.getState()
      const voice = useVoiceStore.getState()
      // A media plática no se mete.
      if (chat.working || voice.thinking || voice.choices) return
      const last = chat.messages[chat.messages.length - 1]
      if (last && last.who === 'tu' && Date.now() - last.at < 60_000) return
      for (const message of planProactive(useAppStore.getState(), chat.messages, new Date())) chat.add({ who: 'aura', ...message })
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') window.setTimeout(check, 2000)
    }
    const first = window.setTimeout(check, FIRST_MS)
    const timer = window.setInterval(check, EVERY_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [enabled])
}
