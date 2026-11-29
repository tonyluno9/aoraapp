import { useEffect, useRef, useState } from 'react'
import { Wand2 } from 'lucide-react'
import { Button, Input } from '@/components/ui'
import { runAssistant, type AssistantOutcome } from '@/lib/ai/router'
import { currentRouterDeps } from '@/lib/ai/deps'
import { AssistantResult } from './AssistantResult'
import { QuotaNote } from './AIBadge'

const EXAMPLES = ['Pon todo lo de la escuela en la mañana', 'Deja libre el viernes', '¿Me cabe el cine el jueves?']

interface AssistantBoxProps {
  /** Texto con el que arranca (por ejemplo, desde la paleta de comandos). */
  initialText?: string
  autoFocus?: boolean
}

/**
 * "Pídele un cambio a tu semana…": primero las reglas (sin IA) y, si no alcanzan, las
 * acciones `replan` / `ask`. El resultado se muestra y solo se guarda al tocar "Aplicar".
 */
export function AssistantBox({ initialText = '', autoFocus = false }: AssistantBoxProps) {
  const [text, setText] = useState(initialText)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<AssistantOutcome | null>(null)
  const controller = useRef<AbortController | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const submit = async (value: string) => {
    const phrase = value.trim()
    if (!phrase || busy) return
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    setBusy(true)
    setOutcome(null)
    try {
      const result = await runAssistant(phrase, currentRouterDeps(abort.signal))
      if (!abort.signal.aborted) setOutcome(result)
    } finally {
      if (controller.current === abort) setBusy(false)
    }
  }

  useEffect(() => {
    if (initialText.trim()) {
      setText(initialText)
      void submit(initialText)
    }
    if (autoFocus) inputRef.current?.focus()
    // Solo al montar o si cambia el texto inicial.
  }, [initialText])

  useEffect(() => () => controller.current?.abort(), [])

  return (
    <section aria-label="Pídele un cambio a tu semana" className="flex flex-col gap-3">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void submit(text)
        }}
      >
        <Input
          ref={inputRef}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Pídele un cambio a tu semana…"
          aria-label="Pídele un cambio a tu semana"
          maxLength={600}
        />
        <Button type="submit" variant="primary" loading={busy} disabled={text.trim().length === 0}>
          <Wand2 size={14} aria-hidden="true" />
          Pedir
        </Button>
        {busy && (
          <Button
            variant="ghost"
            onClick={() => {
              controller.current?.abort()
              setBusy(false)
            }}
          >
            Cancelar
          </Button>
        )}
      </form>
      {!outcome && !busy && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              className="rounded-full border border-line px-3 py-1 text-micro text-muted transition-colors duration-150 ease-out hover:text-text"
              onClick={() => {
                setText(example)
                void submit(example)
              }}
            >
              {example}
            </button>
          ))}
        </div>
      )}
      {busy && (
        <p role="status" className="text-aux text-muted">
          Revisando tu semana…
        </p>
      )}
      {outcome && (
        <AssistantResult
          outcome={outcome}
          onDone={() => {
            setOutcome(null)
            setText('')
          }}
        />
      )}
      <QuotaNote action="replan" />
    </section>
  )
}
