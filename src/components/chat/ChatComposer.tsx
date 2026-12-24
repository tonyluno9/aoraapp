import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { ListeningRing } from '@/components/brand/ListeningRing'
import { VOICE_COPY, isLive } from '@/components/voice/Assistant'
import { useVoiceStore } from '@/store/useVoiceStore'
import { useTourDemo, useTypewriter } from '@/lib/tourDemo'
import { AI_MAX_TEXT_CHARS } from '../../../supabase/functions/_shared/contracts.ts'
import { cn } from '@/lib/cn'

/** Escribir o hablar: el aro es el micrófono; con texto escrito aparece Enviar. */
export function ChatComposer() {
  const [text, setText] = useState('')
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const status = useVoiceStore((state) => state.status)
  const transcript = useVoiceStore((state) => state.transcript)
  const wake = useVoiceStore((state) => state.wake)
  const handOff = useVoiceStore((state) => state.handOff)
  // El tutorial (docs/09 §4.6): Aura escucha un pedido de ejemplo o se escribe una tarea.
  const demo = useTourDemo()
  const listeningDemo = demo === 'escucha'
  const heard = useTypewriter('Aura, recuérdame comprar leche mañana', listeningDemo, { delayMs: 400, perCharMs: 60 })
  const typed = useTypewriter('Dentista el martes a las 10', demo === 'escribe', { delayMs: 450, perCharMs: 70 })
  const awake = status === 'atento' || listeningDemo
  const value = typed || text

  // Crece con lo que escribes, hasta unas seis líneas.
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.style.height = 'auto'
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`
  }, [value])

  const send = () => {
    const message = text.trim()
    if (!message) return
    handOff(message, true)
    setText('')
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
      className="flex flex-col gap-2"
    >
      {(awake || status === 'bloqueado') && (
        <p className="px-1 text-aux text-muted" aria-live="polite">
          {awake ? (listeningDemo ? heard : transcript) || 'Te escucho…' : VOICE_COPY.bloqueado.hint}
        </p>
      )}
      <div className="flex items-end gap-2">
        <div
          data-tour="escribir"
          className={cn(
            'flex min-h-[52px] min-w-0 flex-1 items-end rounded-[26px] border bg-elevated transition-colors duration-150 ease-out focus-within:border-accent',
            typed ? 'border-accent' : 'border-lineStrong',
          )}
        >
          <label htmlFor="chat-texto" className="sr-only">
            Mensaje para Aura
          </label>
          <textarea
            ref={inputRef}
            id="chat-texto"
            rows={1}
            value={value}
            maxLength={AI_MAX_TEXT_CHARS}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              send()
            }}
            placeholder="Pídeme lo que necesites"
            enterKeyHint="send"
            className="min-w-0 flex-1 resize-none bg-transparent px-4 py-3 text-body text-text placeholder:text-muted focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          {text.trim() && (
            <button
              type="submit"
              aria-label="Enviar"
              className="m-1 flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-accent text-ink transition-transform duration-150 ease-out active:scale-95"
            >
              <ArrowUp size={20} aria-hidden="true" />
            </button>
          )}
        </div>
        <button
          type="button"
          data-tour="aura"
          onClick={() => (status === 'sin-soporte' ? inputRef.current?.focus() : wake())}
          aria-label={status === 'sin-soporte' ? 'Escribir' : VOICE_COPY[status].action}
          className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full border border-lineStrong bg-surface transition-transform duration-150 ease-out active:scale-95"
        >
          <ListeningRing size={34} live={isLive(status)} awake={awake} demo={listeningDemo} />
        </button>
      </div>
    </form>
  )
}
