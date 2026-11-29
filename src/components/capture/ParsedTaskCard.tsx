import { MapPin, Printer, Repeat, Sparkles, TriangleAlert, Wrench } from 'lucide-react'
import type { Attendance, Category, Place, Priority, RecurrenceRule, Resource } from '@/lib/types'
import { CATEGORIES } from '@/lib/types'
import type { ReviewField } from '@/lib/ai/confidence'
import { cn } from '@/lib/cn'
import { Card, Chip, Field, Input, Select } from '@/components/ui'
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
  draft: CaptureDraft
  adjusting: boolean
  /** Aviso si la hora elegida choca con el horario, un bloque fijo u otra tarea. */
  warning?: string | null
  /** Campos dudosos (se marcan en ámbar). */
  review?: ReviewField[]
  places?: Place[]
  resources?: Resource[]
  /** Se marca un instante con borde de acento (corrección de palabra). */
  highlight?: boolean
  onChange: (patch: Partial<CaptureDraft>) => void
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

export function ParsedTaskCard({
  draft,
  adjusting,
  warning,
  review = [],
  places = [],
  resources = [],
  highlight = false,
  onChange,
}: ParsedTaskCardProps) {
  const flagged = (field: ReviewField) => review.includes(field)
  const amber = (field: ReviewField) => (flagged(field) ? 'text-warn' : undefined)
  const scheduled = draft.scheduledAt ? toDate(draft.scheduledAt) : null
  const dayOptions = Array.from({ length: 14 }, (_, index) => addDays(startOfDay(new Date()), index))

  return (
    <Card
      className={cn(
        'flex animate-fade-in flex-col gap-3 transition-colors duration-300 ease-out',
        review.length > 0 && 'border-warn/50',
        highlight && 'border-accent',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-body text-text">{draft.title}</p>
        <Chip>{draft.category}</Chip>
      </div>

      <p className="flex items-start gap-2 text-aux text-muted">
        <Sparkles size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        {draft.conflict ?? draft.explanation}
      </p>

      {review.length > 0 && (
        <p className="flex items-start gap-2 text-aux text-warn">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          Revisa {reviewText(review)}: no estoy seguro de haberlo entendido.
        </p>
      )}

      {warning && (
        <p role="status" className="flex items-start gap-2 text-aux text-warn">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          {warning}
        </p>
      )}

      {!adjusting && scheduled && (
        <p className="text-aux text-text">
          {formatLongDate(scheduled)} · {formatTime(scheduled)} ·{' '}
          {formatDuration(draft.durationMin)}
        </p>
      )}

      {!adjusting && <ExtrasSummary draft={draft} places={places} resources={resources} />}

      {!adjusting && !scheduled && (
        <p className="text-aux text-warn">
          Queda en pendientes: {formatDuration(draft.durationMin)}
        </p>
      )}

      {adjusting && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={flagged('when') ? 'Día (revisa)' : 'Día'} className={amber('when')}>
            {(props) => (
              <Select
                {...props}
                value={scheduled ? dayKey(scheduled) : ''}
                onChange={(event) => {
                  if (!event.target.value) return
                  const day = toDate(`${event.target.value}T00:00:00`)
                  const minutes = scheduled ? minutesOfDay(scheduled) : 9 * 60
                  onChange({ scheduledAt: atMinutes(day, minutes).toISOString() })
                }}
              >
                {!scheduled && <option value="">Sin agendar</option>}
                {dayOptions.map((day) => (
                  <option key={dayKey(day)} value={dayKey(day)}>
                    {formatLongDate(day)}
                  </option>
                ))}
              </Select>
            )}
          </Field>

          <Field label={flagged('when') ? 'Hora (revisa)' : 'Hora'} className={amber('when')}>
            {(props) => (
              <Input
                {...props}
                type="time"
                step={900}
                value={scheduled ? formatTime(scheduled) : ''}
                onChange={(event) => {
                  // Mientras se borra la hora el campo queda vacío: no hay nada que guardar.
                  if (!event.target.value) return
                  const [hours, minutes] = event.target.value.split(':').map(Number)
                  const base = scheduled ?? new Date()
                  onChange({
                    scheduledAt: atMinutes(base, hours * 60 + minutes).toISOString(),
                  })
                }}
              />
            )}
          </Field>

          <Field label={flagged('duration') ? 'Duración (revisa)' : 'Duración'} className={amber('duration')}>
            {(props) => (
              <Select
                {...props}
                value={String(draft.durationMin)}
                onChange={(event) => onChange({ durationMin: Number(event.target.value) })}
              >
                {withCurrent(DURATIONS, draft.durationMin).map((value) => (
                  <option key={value} value={value}>
                    {formatDuration(value)}
                  </option>
                ))}
              </Select>
            )}
          </Field>

          <Field label={flagged('title') ? 'Título (revisa)' : 'Título'} className={cn('sm:col-span-2', amber('title'))}>
            {(props) => (
              <Input
                {...props}
                value={draft.title}
                onChange={(event) => onChange({ title: event.target.value })}
              />
            )}
          </Field>

          <Field label={flagged('category') ? 'Categoría (revisa)' : 'Categoría'} className={amber('category')}>
            {(props) => (
              <Select
                {...props}
                value={draft.category}
                onChange={(event) => onChange({ category: event.target.value as Category })}
              >
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <TaskExtrasFields
            className="sm:col-span-3"
            value={draft}
            places={places}
            resources={resources}
            onChange={(patch) => onChange(patch)}
          />
        </div>
      )}
    </Card>
  )
}

/** Las duraciones de la lista más la que ya tiene la tarea (p. ej. 20 min o 1 h 15). */
function withCurrent(options: number[], current: number): number[] {
  return options.includes(current) ? options : [...options, current].sort((a, b) => a - b)
}

/** Lugar, máquina, recurso y repetición, en una línea de chips. */
function ExtrasSummary({ draft, places, resources }: { draft: CaptureDraft; places: Place[]; resources: Resource[] }) {
  const place = places.find((item) => item.id === draft.placeId)
  const resource = resources.find((item) => item.id === draft.resourceId)
  const unattended = isUnattended({
    attendance: draft.attendance,
    durationMin: draft.durationMin,
    setupMin: draft.setupMin,
    teardownMin: draft.teardownMin,
  })
  if (!place && !resource && !unattended && !draft.recurrenceRule) return null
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
