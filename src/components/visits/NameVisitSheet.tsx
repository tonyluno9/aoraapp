import { useEffect, useState } from 'react'
import { Button, Input, Sheet, Toggle, useToast } from '@/components/ui'
import { Segmented } from '@/components/ui/Segmented'
import { useAppStore } from '@/store/useAppStore'
import { useVisitStore } from '@/store/useVisitStore'
import { visitMinutes, whereHint } from '@/lib/location/visits'
import { formatDuration, formatRelativeDay, formatTime } from '@/lib/dates'
import type { PlaceKind } from '@/lib/types'

const KINDS: Array<{ value: PlaceKind; label: string }> = [
  { value: 'otro', label: 'Otro' },
  { value: 'tienda', label: 'Tienda' },
  { value: 'trabajo', label: 'Trabajo' },
  { value: 'escuela', label: 'Escuela' },
]

/** "¿Dónde estabas?": el nombre de un lugar que la app no conoce, y si lo recuerda. */
export function NameVisitSheet() {
  const naming = useVisitStore((state) => state.naming)
  const visit = useVisitStore((state) => state.visits.find((item) => item.id === state.naming))
  const setNaming = useVisitStore((state) => state.setNaming)
  const confirm = useVisitStore((state) => state.confirm)
  const places = useAppStore((state) => state.places)
  const toast = useToast()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<PlaceKind>('otro')
  const [save, setSave] = useState(true)
  useEffect(() => {
    setName('')
    setKind('otro')
    setSave(true)
  }, [naming])

  const submit = () => {
    const clean = name.trim().slice(0, 60)
    if (!visit || !clean) return
    const undo = confirm(visit.id, { name: clean, kind, save })
    setNaming(null)
    if (undo) toast({ message: `Registré «${clean}»`, actionLabel: 'Deshacer', onAction: undo })
  }
  const start = visit ? new Date(visit.startAt) : null
  const hint = visit ? whereHint(visit, places) : null

  return (
    <Sheet open={Boolean(visit)} onClose={() => setNaming(null)} title="¿Dónde estabas?">
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        {visit && start && (
          <p className="text-aux text-muted first-letter:uppercase">
            {formatRelativeDay(start)} a las {formatTime(start)}, {formatDuration(visitMinutes(visit))}
            {hint ? `, ${hint}` : ''}.
          </p>
        )}
        <Input value={name} onChange={(event) => setName(event.target.value)} aria-label="Nombre del lugar" placeholder="Café, casa de Luis, dentista…" maxLength={60} />
        <Segmented label="Tipo de lugar" value={kind} options={KINDS} onChange={setKind} />
        <div className="flex items-center justify-between gap-4">
          <span className="flex flex-col">
            <span className="text-body text-text">Recordar este lugar</span>
            <span className="text-aux text-muted">La próxima vez lo reconozco por su nombre.</span>
          </span>
          <Toggle checked={save} onChange={setSave} label="Recordar este lugar" />
        </div>
        <Button type="submit" variant="primary" disabled={!name.trim()} fullWidth>
          Registrar visita
        </Button>
      </form>
    </Sheet>
  )
}
