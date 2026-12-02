import { useEffect, useRef, useState } from 'react'
import { FileUp } from 'lucide-react'
import { Button } from '@/components/ui'
import { cn } from '@/lib/cn'
import { HORARIO_ACCEPT, canImportSchedule, importSchedule, scheduleFromImport } from '@/lib/horarioImport'
import { useAppStore } from '@/store/useAppStore'

/**
 * Subir la foto o el PDF del horario de clases desde Ajustes → Horario (antes solo en la
 * bienvenida). La IA lo lee y agrega sus bloques fijos. El preset de escuela (docs/19) manda
 * aquí con ?importar=1: la tarjeta se resalta para que sea lo primero que veas.
 */
export function ScheduleImport({ highlight = false }: { highlight?: boolean }) {
  const input = useRef<HTMLInputElement | null>(null)
  const card = useRef<HTMLDivElement | null>(null)
  const availability = useAppStore((state) => state.availability)
  const setAvailability = useAppStore((state) => state.setAvailability)
  const addFixedBlock = useAppStore((state) => state.addFixedBlock)
  const [state, setState] = useState<{ busy: boolean; message: string | null; ok: boolean }>({ busy: false, message: null, ok: false })

  useEffect(() => {
    if (highlight) card.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [highlight])

  if (!canImportSchedule()) return null

  const pick = async (file: File | undefined) => {
    if (!file) return
    setState({ busy: true, message: null, ok: false })
    const result = await importSchedule(file)
    if (input.current) input.current.value = ''
    if (!result.ok) {
      setState({ busy: false, message: result.message, ok: false })
      return
    }
    if (!result.legible || !result.blocks.length) {
      setState({ busy: false, message: 'No alcancé a leer un horario ahí. Prueba con una foto más clara.', ok: false })
      return
    }
    const draft = scheduleFromImport(result.blocks, { days: availability.days, startMin: availability.startMin, endMin: availability.endMin, blocks: [] })
    for (const block of draft.blocks) addFixedBlock(block)
    setAvailability({ days: draft.days })
    setState({ busy: false, message: `Agregué ${draft.blocks.length === 1 ? '1 bloque' : `${draft.blocks.length} bloques`} de tu horario. Revísalos abajo.`, ok: true })
  }

  return (
    <div
      ref={card}
      className={cn('flex flex-col gap-3 rounded-card border bg-surface p-4', highlight ? 'border-accent' : 'border-line')}
    >
      <div className="flex flex-col gap-1">
        <p className="text-body text-text">Tu horario de clases o de trabajo</p>
        <p className="text-aux text-muted">Sube una foto o PDF y lo leo por ti: cada clase queda como bloque fijo.</p>
      </div>
      <input
        ref={input}
        type="file"
        accept={HORARIO_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => void pick(event.target.files?.[0])}
      />
      <Button fullWidth loading={state.busy} onClick={() => input.current?.click()}>
        <FileUp size={16} aria-hidden="true" />
        {state.busy ? 'Leyendo tu horario…' : 'Subir foto o PDF de mi horario'}
      </Button>
      {state.message && (
        <p role="status" className={cn('text-aux', state.ok ? 'text-text' : 'text-warn')}>
          {state.message}
        </p>
      )}
    </div>
  )
}
