import { useEffect, useLayoutEffect, useRef } from 'react'
import { ChatHeader } from '@/components/chat/ChatHeader'
import { ChatThread } from '@/components/chat/ChatThread'
import { ChatComposer } from '@/components/chat/ChatComposer'
import { ProposalsCard } from '@/components/aura/ProposalsCard'
import { useAppStore } from '@/store/useAppStore'
import { useChatStore } from '@/store/useChatStore'
import { useVoiceStore } from '@/store/useVoiceStore'
import { greeting } from '@/lib/dates'

/** Con qué empezar: pedidos de verdad que enseñan de qué es capaz. */
const STARTERS = [
  'Todas las tardes trabajo de 6 a 9',
  'Quiero hacer ejercicio 3 veces por semana',
  'Tengo examen el viernes, ayúdame a estudiar',
  '¿Qué tengo hoy?',
]

/**
 * La pantalla principal (docs/20): una sola plática con Aura. Le pides con tus palabras y ella
 * arma tareas, horario y metas; lo que cambió sale como tarjeta, con Deshacer y Ver.
 */
export function ChatScreen() {
  const messages = useChatStore((state) => state.messages)
  const working = useChatStore((state) => state.working)
  const markSeen = useChatStore((state) => state.markSeen)
  const thinking = useVoiceStore((state) => state.thinking)
  const choices = useVoiceStore((state) => state.choices)
  const handOff = useVoiceStore((state) => state.handOff)
  const name = useAppStore((state) => state.user.name.split(' ')[0])
  const first = useRef(true)
  // Lo que Aura propone espera a que termine la plática: no se mete entre lo que le pides.
  const lastAsk = messages.reduce((at, message) => (message.who === 'tu' ? message.at : at), 0)
  const talking = Boolean(choices) || thinking || Date.now() - lastAsk < 5 * 60_000

  useEffect(() => markSeen(), [messages, markSeen])

  // Siempre a la vista lo último. Al entrar, sin animación y después de que la app sube el scroll.
  useLayoutEffect(() => {
    if (!useChatStore.getState().messages.length) return
    const instant = first.current
    const timer = window.setTimeout(() => {
      first.current = false
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
    }, 30)
    return () => window.clearTimeout(timer)
  }, [messages, working, thinking, choices])

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-3.75rem-4.5rem-env(safe-area-inset-bottom))] w-full max-w-3xl flex-col px-4 pt-4 nav:min-h-[calc(100dvh-3.75rem)] nav:px-8 nav:pt-6">
      <ChatHeader />
      <div className="flex flex-1 flex-col justify-end gap-6 py-6">
        {messages.length === 0 && (
          <div className="my-auto flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <h2 className="text-title font-medium tracking-[-0.03em] text-text">
                {greeting(new Date())}
                {name ? `, ${name}` : ''}
              </h2>
              <p className="max-w-md text-body text-muted">Cuéntame qué tienes y lo acomodo: tareas, horario, metas. Escribe o toca el aro para hablar.</p>
            </div>
            <ul className="flex flex-col divide-y divide-line border-y border-line">
              {STARTERS.map((text) => (
                <li key={text}>
                  <button
                    type="button"
                    onClick={() => handOff(text, true)}
                    className="min-h-[48px] w-full py-2.5 text-left text-body text-text transition-colors duration-150 ease-out hover:text-accent"
                  >
                    {text}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <ChatThread />
        {!talking && <ProposalsCard limit={2} />}
      </div>
      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 -mx-4 bg-ink px-4 pb-3 pt-2 nav:bottom-0 nav:-mx-8 nav:px-8 nav:pb-6">
        <ChatComposer />
      </div>
    </div>
  )
}
