import type { Attendance, Place, RecurrenceRule, Resource } from '@/lib/types'
import { Field, Input, Select } from '@/components/ui'
import { DAY_INITIAL, DAY_NAME, WEEK_DAY_ORDER, formatDuration, formatTime, toDate } from '@/lib/dates'
import { DEFAULT_SETUP_MIN, DEFAULT_TEARDOWN_MIN } from '@/lib/scheduler'
import { ruleWithKind, type RuleKind } from '@/lib/recurrenceLabel'
import { cn } from '@/lib/cn'

/** Campos de lugar, presencia, recurso y repetición: los usan la captura y el editor. */
export interface ExtrasValue {
  placeId?: string
  attendance?: Attendance
  setupMin?: number
  teardownMin?: number
  resourceId?: string
  recurrenceRule?: RecurrenceRule
  durationMin: number
  scheduledAt: string | null
}

const SETUP_OPTIONS = [5, 10, 15, 20, 30, 45, 60]

interface TaskExtrasFieldsProps {
  value: ExtrasValue
  places: Place[]
  resources: Resource[]
  onChange: (patch: Partial<ExtrasValue>) => void
  className?: string
}

export function TaskExtrasFields({ value, places, resources, onChange, className }: TaskExtrasFieldsProps) {
  const unattended = value.attendance === 'desatendida'
  const setup = value.setupMin ?? DEFAULT_SETUP_MIN
  const teardown = value.teardownMin ?? DEFAULT_TEARDOWN_MIN
  const rule = value.recurrenceRule
  const kind: RuleKind = rule ? rule.freq : 'ninguna'

  return (
    <div className={cn('grid gap-3 sm:grid-cols-2', className)}>
      <Field label="Lugar">
        {(props) => (
          <Select {...props} value={value.placeId ?? ''} onChange={(event) => onChange({ placeId: event.target.value || undefined })}>
            <option value="">Sin lugar (no calculo traslado)</option>
            {places.map((place) => (
              <option key={place.id} value={place.id}>
                {place.name}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field label="¿Tienes que estar todo el tiempo?">
        {(props) => (
          <Select
            {...props}
            value={value.attendance ?? 'presente'}
            onChange={(event) => onChange({ attendance: event.target.value as Attendance })}
          >
            <option value="presente">Sí, estoy presente</option>
            <option value="desatendida">No, una máquina trabaja sola</option>
          </Select>
        )}
      </Field>

      {unattended && (
        <>
          <Field label="Arranque" hint="Lo que tardas en dejarla trabajando.">
            {(props) => (
              <Select {...props} value={String(setup)} onChange={(event) => onChange({ setupMin: Number(event.target.value) })}>
                {withCurrent(SETUP_OPTIONS, setup).map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {formatDuration(minutes)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Recoger" hint="Lo que tardas en retirarla o cerrarla.">
            {(props) => (
              <Select
                {...props}
                value={String(teardown)}
                onChange={(event) => onChange({ teardownMin: Number(event.target.value) })}
              >
                {withCurrent(SETUP_OPTIONS, teardown).map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {formatDuration(minutes)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <MachineSummary value={value} className="sm:col-span-2" />
        </>
      )}

      <Field label="Recurso" hint={resources.length === 0 ? 'Agrega impresoras u otras herramientas en Ajustes → Recursos.' : undefined}>
        {(props) => (
          <Select
            {...props}
            value={value.resourceId ?? ''}
            onChange={(event) => onChange({ resourceId: event.target.value || undefined })}
            disabled={resources.length === 0}
          >
            <option value="">Ninguno</option>
            {resources.map((resource) => (
              <option key={resource.id} value={resource.id}>
                {resource.name}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field label="Repetición">
        {(props) => (
          <Select
            {...props}
            value={kind}
            onChange={(event) => onChange({ recurrenceRule: ruleWithKind(event.target.value as RuleKind, rule, value.scheduledAt) })}
          >
            <option value="ninguna">No se repite</option>
            <option value="diaria">Cada día</option>
            <option value="semanal">Algunos días de la semana</option>
            <option value="mensual">Cada mes</option>
          </Select>
        )}
      </Field>

      {rule?.freq === 'semanal' && (
        <fieldset className="flex flex-col gap-2 sm:col-span-2">
          <legend className="mb-2 text-aux text-muted">Qué días</legend>
          <div className="flex flex-wrap gap-1.5">
            {WEEK_DAY_ORDER.map((day) => {
              const on = rule.days?.includes(day) ?? false
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={on}
                  aria-label={DAY_NAME[day]}
                  onClick={() => {
                    const days = on ? (rule.days ?? []).filter((item) => item !== day) : [...(rule.days ?? []), day]
                    if (days.length === 0) return
                    onChange({ recurrenceRule: { ...rule, days } })
                  }}
                  className={cn(
                    'h-10 w-10 rounded-full border text-aux transition-colors duration-150 ease-out',
                    on ? 'border-accent bg-accentDim text-text' : 'border-lineStrong text-muted hover:text-text',
                  )}
                >
                  {DAY_INITIAL[day]}
                </button>
              )
            })}
          </div>
        </fieldset>
      )}

      {rule?.freq === 'mensual' && (
        <Field label="Día del mes">
          {(props) => (
            <Input
              {...props}
              type="number"
              min={1}
              max={31}
              value={rule.dayOfMonth ?? ''}
              onChange={(event) => {
                const day = Math.max(1, Math.min(31, Number(event.target.value) || 1))
                onChange({ recurrenceRule: { ...rule, dayOfMonth: day } })
              }}
            />
          )}
        </Field>
      )}
    </div>
  )
}

/** "Arranque 9:00 · la máquina trabaja 8 h · recoger 17:00". */
export function MachineSummary({ value, className }: { value: ExtrasValue; className?: string }) {
  const setup = value.setupMin ?? DEFAULT_SETUP_MIN
  const teardown = value.teardownMin ?? DEFAULT_TEARDOWN_MIN
  const start = value.scheduledAt ? toDate(value.scheduledAt) : null
  const end = start ? new Date(start.getTime() + value.durationMin * 60000) : null
  const pickup = end ? new Date(end.getTime() - teardown * 60000) : null
  return (
    <div className={cn('flex flex-col gap-2 rounded-card border border-line p-3', className)}>
      <div className="h-2 rounded-full pattern-machine" aria-hidden="true" />
      <p className="text-aux text-text">
        {start ? (
          <>
            Arranque <span className="tabular-nums">{formatTime(start)}</span> ({formatDuration(setup)}) · la máquina trabaja{' '}
            {formatDuration(value.durationMin)} · recoger <span className="tabular-nums">{formatTime(pickup as Date)}</span> (
            {formatDuration(teardown)})
          </>
        ) : (
          <>
            Máquina {formatDuration(value.durationMin)} · tú {formatDuration(setup + teardown)}
          </>
        )}
      </p>
      <p className="text-micro text-muted">Solo el arranque y el recoger cuentan en tu carga.</p>
    </div>
  )
}

function withCurrent(options: number[], current: number): number[] {
  return options.includes(current) ? options : [...options, current].sort((a, b) => a - b)
}

