import { AnimatePresence, motion } from 'framer-motion'
import { MapPin } from 'lucide-react'
import { Button, useToast } from '@/components/ui'
import { useAppStore } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'

/**
 * "Llegaste a la escuela. ¿Ya hiciste…?" (docs/09 §10). Tarjeta fija arriba de la barra de
 * abajo con "Sí, ya", "Todavía no" y "No preguntar otra vez aquí". Una a la vez.
 */
export function ArrivalPrompt() {
  const toast = useToast()
  const prompts = useUIStore((state) => state.arrivalPrompts)
  const dismiss = useUIStore((state) => state.dismissArrival)
  const muteArrivalPlace = useAppStore((state) => state.muteArrivalPlace)
  const prompt = prompts[0]

  const done = () => {
    if (!prompt) return
    const state = useAppStore.getState()
    const task = state.tasks.find((item) => item.id === prompt.taskId)
    if (task && task.status !== 'completada') state.toggleComplete(task.id)
    dismiss(prompt.id)
    toast({
      message: `Marqué "${prompt.taskTitle}" como hecha`,
      actionLabel: 'Deshacer',
      onAction: () => useAppStore.getState().toggleComplete(prompt.taskId),
    })
  }

  return (
    <AnimatePresence>
      {prompt && (
        <motion.section
          key={prompt.id}
          role="region"
          aria-live="assertive"
          aria-label={`Llegaste a ${prompt.placeName}`}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[55] mx-auto flex max-w-md flex-col gap-3 rounded-modal border border-accent/50 bg-elevated p-4 shadow-modal nav:bottom-6"
        >
          <p className="flex items-start gap-2 text-body text-text">
            <MapPin size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
            <span>
              Llegaste a {prompt.placeName}. ¿Ya hiciste «{prompt.taskTitle}»?
            </span>
          </p>
          <div className="flex gap-2">
            <Button variant="primary" fullWidth onClick={done}>
              Sí, ya
            </Button>
            <Button fullWidth onClick={() => dismiss(prompt.id)}>
              Todavía no
            </Button>
          </div>
          <button
            type="button"
            className="self-center text-aux text-muted underline-offset-4 hover:text-text hover:underline"
            onClick={() => {
              muteArrivalPlace(prompt.placeId)
              for (const item of prompts.filter((entry) => entry.placeId === prompt.placeId)) dismiss(item.id)
              toast({ message: `Ya no te pregunto al llegar a ${prompt.placeName}. Lo cambias en Ajustes → Ubicación.` })
            }}
          >
            No preguntar otra vez aquí
          </button>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
