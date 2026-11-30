import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useLocation } from 'react-router-dom'
import { ListeningRing } from '@/components/brand/ListeningRing'
import { useUIStore } from '@/store/useUIStore'
import { useVoiceStore, type VoiceStatus } from '@/store/useVoiceStore'
import { runUndo } from '@/lib/voice/actions'
import { HOME_PATH } from '@/components/layout/navItems'
import { cn } from '@/lib/cn'

/** Qué dice el asistente en cada estado (docs/09 §4.4). Corto, en tú, sin admiraciones. */
export const VOICE_COPY: Record<VoiceStatus, { title: string; hint: string; action: string }> = {
  apagado: { title: 'Toca el aro y te escucho', hint: 'Luego basta con decir «Aura»', action: 'Empezar a escucharte' },
  esperando: { title: 'Di «Aura» y lo que necesitas', hint: 'Te escucho mientras la app está abierta', action: 'Hablar ya, sin decir «Aura»' },
  atento: { title: 'Dime', hint: 'Una tarea, una pregunta o a dónde ir', action: 'Dejar de tomar el pedido' },
  pausa: { title: 'En pausa', hint: 'Vuelvo a escuchar en cuanto regreses', action: 'Hablar ya' },
  bloqueado: {
    title: 'No tengo permiso del micrófono',
    hint: 'Permítelo en el navegador y toca el aro',
    action: 'Intentar otra vez con el micrófono',
  },
  'sin-soporte': { title: 'Este navegador no escucha', hint: 'Escribe lo que tienes', action: 'Abrir la captura' },
}

/** Tocar el aro: en un navegador sin voz abre la captura escrita; si no, despierta al asistente. */
export function useAssistantPress(): () => void {
  const wake = useVoiceStore((state) => state.wake)
  const openCapture = useUIStore((state) => state.openCapture)
  const status = useVoiceStore((state) => state.status)
  return () => (status === 'sin-soporte' ? openCapture() : wake())
}

/** ¿El aro sigue la voz? Solo cuando de verdad está oyendo. */
export function isLive(status: VoiceStatus): boolean {
  return status === 'esperando' || status === 'atento'
}

/** El asistente en la barra lateral: el aro vivo y una línea de estado. Reemplaza "Capturar". */
export function AssistantPill() {
  const status = useVoiceStore((state) => state.status)
  const press = useAssistantPress()
  const copy = VOICE_COPY[status]
  return (
    <button
      type="button"
      onClick={press}
      data-tour="aura-pill"
      aria-label={copy.action}
      className="flex w-full items-center gap-3 rounded-card border border-line bg-elevated px-3 py-2.5 text-left transition-colors duration-150 ease-out hover:border-lineStrong"
    >
      <ListeningRing size={32} live={isLive(status)} awake={status === 'atento'} />
      <span className="flex min-w-0 flex-col">
        <span className="text-aux font-medium text-text">{status === 'atento' ? 'Te escucho' : copy.title}</span>
        <span className="text-micro text-muted">{status === 'esperando' ? 'O tócame para hablar' : copy.hint}</span>
      </span>
    </button>
  )
}

/**
 * Lo que oye y lo que hizo, flotando abajo en cualquier pantalla. En Inicio no repite lo que
 * ya muestra el aro grande.
 */
export function AssistantOverlay() {
  const status = useVoiceStore((state) => state.status)
  const transcript = useVoiceStore((state) => state.transcript)
  const feedback = useVoiceStore((state) => state.feedback)
  const feedbackUndo = useVoiceStore((state) => state.feedbackUndo)
  const setFeedback = useVoiceStore((state) => state.setFeedback)
  const choices = useVoiceStore((state) => state.choices)
  const choose = useVoiceStore((state) => state.choose)
  const location = useLocation()
  const reduceMotion = useReducedMotion()
  const onHome = location.pathname === HOME_PATH
  // Mientras pregunta algo, se ve la pregunta con sus opciones, no lo que va oyendo.
  const listening = status === 'atento' && !onHome && !choices
  const message = listening ? transcript || 'Dime…' : feedback
  const visible = Boolean(message)
  const canUndo = !listening && feedbackUndo && !choices
  const interactive = canUndo || Boolean(choices)

  const undo = () => {
    setFeedback(runUndo() ?? 'No hay nada que deshacer')
    window.setTimeout(() => setFeedback(null), 2600)
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex justify-center px-4 nav:bottom-8 nav:left-60"
    >
      <AnimatePresence>
        {visible && (
          <motion.div
            key="asistente"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className={cn(
              'flex max-w-md flex-col gap-2 rounded-[22px] border border-line bg-elevated py-2 pl-2 shadow-modal',
              interactive ? 'pointer-events-auto pr-2' : 'pr-5',
            )}
          >
            <span className="flex items-center gap-3">
              <ListeningRing size={28} live={listening} awake={listening} />
              {/* Las respuestas pueden ser de dos o tres líneas: se leen completas. */}
              <span className={cn('min-w-0 flex-1 text-aux', listening && !transcript ? 'text-muted' : 'text-text', listening && 'truncate')}>
                {message}
              </span>
              {canUndo && (
                <button
                  type="button"
                  onClick={undo}
                  className="min-h-[36px] shrink-0 rounded-full px-3 text-aux font-medium text-accent transition-colors duration-150 ease-out hover:bg-surface"
                >
                  Deshacer
                </button>
              )}
            </span>
            {choices && (
              <span className="flex flex-wrap gap-2 pl-10">
                {choices.map((label, index) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => choose(index)}
                    className="min-h-[36px] rounded-full border border-lineStrong px-3 text-aux text-text transition-colors duration-150 ease-out hover:border-accent hover:text-accent"
                  >
                    {label}
                  </button>
                ))}
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
