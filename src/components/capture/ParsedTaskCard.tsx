import { Bell, MapPin, Printer, Repeat, Sparkles, TriangleAlert, Wrench } from 'lucide-react'
import type { Attendance, Category, Place, Priority, RecurrenceRule, Resource } from '@/lib/types'
import { CATEGORIES } from '@/lib/types'
import type { ReviewField } from '@/lib/ai/confidence'
import { cn } from '@/lib/cn'
import { useState } from 'react'
import { Card, Chip } from '@/components/ui'
import {
  atMinutes,
  dayKey,
  formatDuration,
  formatLongDate,
  formatTime,
  minutesOfDay,
  startOfDay,
  toDate,
  addDays,
} from '@/lib/dates'
import { isUnattended } from '@/lib/scheduler'
import { describeRule } from '@/lib/recurrenceLabel'
import { MachineSummary, TaskExtrasFields } from '@/components/task/TaskExtrasFields'

export interface CaptureDraft {
  id: string
  title: string
  category: Category
  priority: Priority
  durationMin: number
  /** Siempre con día y hora una vez que el motor propuso lugar. */
  scheduledAt: string | null
  deadline: string | null
  explanation: string
  conflict?: string
  placeId?: string
  attendance?: Attendance
  setupMin?: number
  teardownMin?: number
  resourceId?: string
  recurrenceRule?: RecurrenceRule
}

interface ParsedTaskCardProps {
  draft: CaptureDraft & { notes?: string; reminderMin?: number }
  /** Aviso si la hora elegida choca con el horario, un bloque fijo u otra tarea. */
  warning?: string | null
  /** Campos dudosos (se marcan en ámbar). */
  review?: ReviewField[]
  places?: Place[]
  resources?: Resource[]
  /** Se marca un instante con borde de acento (corrección de palabra). */
  highlight?: boolean
  onChange: (patch: Partial<CaptureDraft> & { notes?: string }) => void
}

const DURATIONS = [15, 30, 45, 60, 90, 120, 150, 180, 240]

const REVIEW_LABEL: Record<ReviewField, string> = {
  title: 'el título',
  duration: 'la duración',
  when: 'el día y la hora',
  category: 'la categoría',
}

function reviewText(fields: ReviewField[]): string {
  const labels = fields.map((field) => REVIEW_LABEL[field])
  if (labels.length <= 1) return labels.join('')
  return `${labels.slice(0, -1).join(', ')} y ${labels[labels.length - 1]}`
}

/**
 * Un dato que se ve como texto y se edita tocándolo (sin botón de "Ajustar"): el título, el día,
 * la hora, la duración, la categoría y la descripción.
 */
const INLINE =
  'min-w-0 cursor-pointer rounded-md border border-dashed border-transparent bg-transparent px-1 -mx-1 py-0.5 outline-none [field-sizing:content] transition-colors duration-150 ease-out hover:border-lineStrong focus:cursor-text focus:border-solid focus:border-accent focus:bg-elevated'

export function ParsedTaskCard({
  draft,
  warning,
  review = [],
  places = [],
  resources = [],
  highlight = false,
  onChange,
}: ParsedTaskCardProps) {
  const [extrasOpen, setExtrasOpen] = useState(false)
  const flagged = (field: ReviewField) => review.includes(field)
  const amber = (field: ReviewField) => (flagged(field) ? 'text-warn' : 'text-inherit')
  const scheduled = draft.scheduledAt ? toDate(draft.scheduledAt) : null
  const dayOptions = Array.from({ length: 14 }, (_, index) => addDays(startOfDay(new Date()), index))
  if (scheduled && !dayOptions.some((day) => dayKey(day) === dayKey(scheduled))) dayOptions.push(startOfDay(scheduled))

  const setDay = (value: string) => {
    if (!value) {
      onChange({ scheduledAt: null })
      return
    }
    const day = toDate(`${value}T00:00:00`)
    const minutes = scheduled ? minutesOfDay(scheduled) : 9 * 60
    onChange({ scheduledAt: atMinutes(day, minutes).toISOString() })
  }

  return (
    <Card
      className={cn(
        'flex animate-fade-in flex-col gap-3 transition-colors duration-300 ease-out',
        review.length > 0 && 'border-warn/50',
        highlight && 'border-accent',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <input
          aria-label="Título"
          value={draft.title}
          onChange={(event) => onChange({ title: event.target.value })}
          className={cn(INLINE, 'flex-1 text-body', flagged('title') ? 'text-warn' : 'text-text')}
        />
        <select
          aria-label="Categoría"
          value={draft.category}
          onChange={(event) => onChange({ category: event.target.value as Category })}
          className={cn(
            'shrink-0 cursor-pointer appearance-none rounded-full border border-line bg-elevated px-2 py-0.5 text-micro text-muted outline-none transition-colors duration-150 ease-out hover:border-lineStrong focus:border-accent',
            flagged('category') && 'border-warn/60 text-warn',
          )}
        >
          {CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>
      </div>

      <p className="flex items-start gap-2 text-aux text-muted">
        <Sparkles size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        {draft.conflict ?? draft.explanation}
      </p>

      {review.length > 0 && (
        <p className="flex items-start gap-2 text-aux text-warn">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          Revisa {reviewText(review)}: no estoy seguro de haberlo entendido. Tócalo para cambiarlo.
        </p>
      )}

      {warning && (
        <p role="status" className="flex items-start gap-2 text-aux text-warn">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          {warning}
        </p>
      )}

      <div className={cn('flex flex-wrap items-center gap-x-1 gap-y-1 text-aux', scheduled ? 'text-text' : 'text-warn')}>
        {!scheduled && <span>Queda en pendientes ·</span>}
        <select
          aria-label="Día"
          value={scheduled ? dayKey(scheduled) : ''}
          onChange={(event) => setDay(event.target.value)}
          className={cn(INLINE, 'appearance-none', amber('when'))}
        >
          <option value="">{scheduled ? 'Sin agendar (a pendientes)' : 'Elegir día'}</option>
          {dayOptions.map((day) => (
            <option key={dayKey(day)} value={dayKey(day)}>
              {formatLongDate(day)}
            </option>
          ))}
        </select>
        {scheduled && (
          <>
            <span aria-hidden="true">·</span>
            <input
              aria-label="Hora"
              type="time"
              step={900}
              value={formatTime(scheduled)}
              onChange={(event) => {
                // Mientras se borra la hora el campo queda vacío: no hay nada que guardar.
                if (!event.target.value) return
                const [hours, minutes] = event.target.value.split(':').map(Number)
                onChange({ scheduledAt: atMinutes(scheduled, hours * 60 + minutes).toISOString() })
              }}
              className={cn(INLINE, '[&::-webkit-calendar-picker-indicator]:opacity-40', amber('when'))}
            />
          </>
        )}
        <span aria-hidden="true">·</span>
        <select
          aria-label="Duración"
          value={String(draft.durationMin)}
          onChange={(event) => onChange({ durationMin: Number(event.target.value) })}
          className={cn(INLINE, 'appearance-none', amber('duration'))}
        >
          {withCurrent(DURATIONS, draft.durationMin).map((value) => (
            <option key={value} value={value}>
              {formatDuration(value)}
            </option>
          ))}
        </select>
      </div>

      {draft.reminderMin !== undefined && (
        <p className="flex items-center gap-2 text-aux text-text">
          <Bell size={14} className="shrink-0 text-accent" aria-hidden="true" />
          {draft.reminderMin === 0 ? 'Recordatorio: te aviso a la hora' : `Recordatorio: te aviso ${formatDuration(draft.reminderMin)} antes`}
        </p>
      )}

      <textarea
        aria-label="Descripción"
        rows={Math.max(1, Math.ceil((draft.notes?.length ?? 0) / 42))}
        value={draft.notes ?? ''}
        placeholder="Toca para agregar una descripción"
        onChange={(event) => onChange({ notes: event.target.value || undefined })}
        className={cn(INLINE, 'w-full resize-none text-aux text-text placeholder:text-muted')}
      />

      <button
        type="button"
        onClick={() => setExtrasOpen((value) => !value)}
        aria-expanded={extrasOpen}
        aria-label="Lugar, máquina o repetición"
        className="-mx-1 rounded-md px-1 text-left outline-none transition-colors duration-150 ease-out focus-visible:ring-2 focus-visible:ring-accent"
      >
        <ExtrasSummary draft={draft} places={places} resources={resources} empty={!extrasOpen} />
      </button>

      {extrasOpen && (
        <TaskExtrasFields
          value={draft}
          places={places}
          resources={resources}
          onChange={(patch) => onChange(patch)}
        />
      )}
    </Card>
  )
}

/** Las duraciones de la lista más la que ya tiene la tarea (p. ej. 20 min o 1 h 15). */
function withCurrent(options: number[], current: number): number[] {
  return options.includes(current) ? options : [...options, current].sort((a, b) => a - b)
}

/** Lugar, máquina, recurso y repetición, en una línea de chips. */
function ExtrasSummary({ draft, places, resources, empty }: { draft: CaptureDraft; places: Place[]; resources: Resource[]; empty: boolean }) {
  const place = places.find((item) => item.id === draft.placeId)
  const resource = resources.find((item) => item.id === draft.resourceId)
  const unattended = isUnattended({
    attendance: draft.attendance,
    durationMin: draft.durationMin,
    setupMin: draft.setupMin,
    teardownMin: draft.teardownMin,
  })
  if (!place && !resource && !unattended && !draft.recurrenceRule) {
    return <span className="text-micro text-muted">{empty ? '+ Lugar, máquina o repetición' : 'Cerrar'}</span>
  }
  return (
    <div className="flex flex-col gap-2">
      {unattended && <MachineSummary value={draft} />}
      <div className="flex flex-wrap gap-1.5">
        {place && (
          <Chip>
            <MapPin size={12} aria-hidden="true" />
            {place.name}
          </Chip>
        )}
        {resource && (
          <Chip>
            {unattended ? <Printer size={12} aria-hidden="true" /> : <Wrench size={12} aria-hidden="true" />}
            {resource.name}
          </Chip>
        )}
        {draft.recurrenceRule && (
          <Chip>
            <Repeat size={12} aria-hidden="true" />
            {describeRule(draft.recurrenceRule)}
          </Chip>
        )}
      </div>
    </div>
  )
}
