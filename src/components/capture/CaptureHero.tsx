import { useEffect, useState } from 'react'
import { CornerDownLeft, Mic, MicOff } from 'lucide-react'
import { useUIStore } from '@/store/useUIStore'
import { speechSupported } from '@/lib/speech'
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
 * Lo primero de Inicio (docs/09 §4.3): el micrófono grande y, justo debajo, la caja para
 * escribir. El micrófono abre la hoja dictando; la caja la abre con el texto y lo acomoda.
 */
export function CaptureHero({ className }: { className?: string }) {
  const startCapture = useUIStore((state) => state.startCapture)
  const online = useOnline()
  const canDictate = speechSupported()
  const [text, setText] = useState('')

  const hint = !online
    ? 'Sin conexión: entiendo lo básico sin internet'
    : canDictate
      ? 'Toca y dime qué tienes'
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
        'flex flex-col items-center gap-4 py-2 nav:justify-center nav:rounded-card nav:border nav:border-line nav:bg-surface nav:px-6 nav:py-8 nav:shadow-card',
        className,
      )}
    >
      <h3 id="capture-hero-title" className="sr-only">
        Capturar
      </h3>

      <div className="relative my-6 flex items-center justify-center">
        {/* Halo: dos pistas como las del anillo de carga, solo de adorno. */}
        <span aria-hidden="true" className="absolute h-[148px] w-[148px] rounded-full border border-line" />
        <span aria-hidden="true" className="absolute h-[124px] w-[124px] rounded-full border border-accent/25" />
        <button
          type="button"
          onClick={() => startCapture({ mode: 'voz' })}
          aria-describedby="capture-hero-hint"
          aria-label="Dictar lo que tienes"
          className={cn(
            'group relative flex h-24 w-24 items-center justify-center rounded-full transition-transform duration-150 ease-out active:scale-95',
            canDictate
              ? 'bg-accent bg-accent-gradient text-ink hover:brightness-110'
              : 'border border-lineStrong bg-elevated text-text hover:bg-surface',
          )}
        >
          {canDictate ? <Mic size={36} aria-hidden="true" /> : <MicOff size={32} aria-hidden="true" />}
        </button>
      </div>

      <p id="capture-hero-hint" className="text-center text-aux text-muted">
        {hint}
        <span className="hidden nav:inline">{canDictate && online ? ' · o presiona Espacio' : ''}</span>
      </p>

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
