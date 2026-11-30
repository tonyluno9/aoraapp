import { useEffect, useState } from 'react'
import { CornerDownLeft, Mic, MicOff } from 'lucide-react'
import { useUIStore } from '@/store/useUIStore'
import { useVoiceStore } from '@/store/useVoiceStore'
import { speechSupported } from '@/lib/speech'
import { ListeningRing } from '@/components/brand/ListeningRing'
import { VOICE_COPY, isLive, useAssistantPress } from '@/components/voice/Assistant'
import { QuotaMeter } from '@/components/ui/QuotaMeter'
import { cn } from '@/lib/cn'

function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

/**
 * Lo primero de Inicio (docs/09 §4.3 y §4.4): el aro que escucha y, justo debajo, la caja para
 * escribir. El aro es el asistente: se llena con la voz y toma el pedido tras «Aura» (o al
 * tocarlo); la caja abre la hoja con el texto y lo acomoda.
 */
export function CaptureHero({ className }: { className?: string }) {
  const startCapture = useUIStore((state) => state.startCapture)
  const online = useOnline()
  const canDictate = speechSupported()
  const [text, setText] = useState('')

  const status = useVoiceStore((state) => state.status)
  const transcript = useVoiceStore((state) => state.transcript)
  const press = useAssistantPress()
  const copy = VOICE_COPY[status]
  const awake = status === 'atento'

  const title = awake ? transcript || 'Dime…' : !online && canDictate ? 'Sin conexión' : copy.title
  const hint = awake
    ? copy.hint
    : !online
      ? 'Entiendo lo básico sin internet: escribe abajo'
      : canDictate
        ? copy.hint
        : 'Tu navegador no dicta: escribe abajo o prueba la demostración'

  const submit = () => {
    const value = text.trim()
    startCapture(value ? { mode: 'texto', text: value, autorun: true } : { mode: 'texto' })
    setText('')
  }

  return (
    <section
      aria-labelledby="capture-hero-title"
      className={cn(
        'flex flex-col items-center justify-center gap-4 bg-surface px-5 py-6 nav:px-6 nav:py-8',
        className,
      )}
    >
      <h3 id="capture-hero-title" className="sr-only">
        Capturar
      </h3>

      {/* El aro es el logo y es el micrófono: se llena con tu voz (docs/09 §4.4). */}
      <button
        type="button"
        onClick={press}
        aria-describedby="capture-hero-hint"
        aria-label={copy.action}
        className="group relative my-2 flex h-[152px] w-[152px] items-center justify-center rounded-full transition-transform duration-150 ease-out active:scale-[0.97]"
      >
        <ListeningRing size={152} live={isLive(status)} awake={awake} />
        <span
          className={cn(
            'absolute inset-0 flex items-center justify-center transition-colors duration-150 ease-out',
            awake ? 'text-accent' : 'text-muted group-hover:text-text',
          )}
        >
          {canDictate ? <Mic size={28} aria-hidden="true" /> : <MicOff size={26} aria-hidden="true" />}
        </span>
      </button>

      <div id="capture-hero-hint" className="flex min-h-[48px] max-w-sm flex-col items-center gap-0.5 text-center" aria-live="polite">
        <p className={cn('text-body', awake && transcript ? 'text-text' : 'font-medium text-text')}>{title}</p>
        <p className="text-aux text-muted">{hint}</p>
      </div>

      <form
        className="relative w-full max-w-md"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <label htmlFor="capture-hero-input" className="sr-only">
          O escríbelo aquí
        </label>
        <input
          id="capture-hero-input"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="O escríbelo aquí…"
          autoComplete="off"
          enterKeyHint="send"
          className="h-12 w-full rounded-button border border-lineStrong bg-elevated pl-4 pr-14 text-body text-text placeholder:text-muted transition-colors duration-150 ease-out hover:border-muted focus:border-accent"
        />
        <button
          type="submit"
          aria-label={text.trim() ? 'Acomodar lo que escribiste' : 'Abrir la captura'}
          className="absolute right-1 top-1 flex h-10 w-10 items-center justify-center rounded-[10px] text-muted transition-colors duration-150 ease-out hover:bg-surface hover:text-text"
        >
          <CornerDownLeft size={16} aria-hidden="true" />
        </button>
      </form>

      <QuotaMeter compact className="w-full max-w-md justify-center" />
    </section>
  )
}
