import { useVisitStore } from '@/store/useVisitStore'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { Button, Card, Chip, EmptyState, Field, Input, Select, Toggle, useToast } from '@/components/ui'
import { Segmented } from '@/components/ui/Segmented'
import { useAppStore } from '@/store/useAppStore'
import type { LocationTrigger, Resource, ResourceWindow, TransportModeId } from '@/lib/types'
import { MODE_LABEL, MODE_PRIORITY, isModeAvailable } from '@/lib/travel'
import { requestLocationPermission } from '@/lib/location/watcher'
import { ModeIcon } from '@/components/travel/ModeIcon'
import { DAY_INITIAL, DAY_NAME, WEEK_DAY_ORDER, dayKey, formatLongDate, minutesToClock, toDate } from '@/lib/dates'
import { cn } from '@/lib/cn'
import { SettingsPage } from './SettingsShell'
import { fromClock, toClock } from './TuSettings'

// ---------------------------------------------------------------------------
// Transporte
// ---------------------------------------------------------------------------

export function TransportSettings() {
  const transport = useAppStore((state) => state.transport)
  const setTransport = useAppStore((state) => state.setTransport)
  const removeTransport = useAppStore((state) => state.removeTransport)
  const now = new Date()

  return (
    <SettingsPage
      title="Transporte"
      description="Planeo los traslados con el mejor medio disponible. Si uno no está, lo dejo de usar hasta que vuelva."
    >
      <ul className="flex flex-col gap-3">
        {MODE_PRIORITY.map((mode) => {
          const entry = transport.find((item) => item.mode === mode)
          const used = Boolean(entry)
          const available = entry ? isModeAvailable(entry, now) : false
          return (
            <li key={mode}>
              <Card className="flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-elevated text-text">
                    <ModeIcon mode={mode} size={18} />
                  </span>
                  <span className="flex flex-1 flex-col">
                    <span className="text-body text-text">{capitalize(MODE_LABEL[mode])}</span>
                    <span className={cn('text-aux', used && !available ? 'text-warn' : 'text-muted')}>
                      {!used
                        ? 'No lo uso'
                        : available
                          ? 'Disponible'
                          : entry?.until
                            ? `${entry.note ?? 'No disponible'} hasta el ${formatLongDate(entry.until).toLowerCase()}`
                            : (entry?.note ?? 'No disponible')}
                    </span>
                  </span>
                  <Toggle
                    checked={used}
                    onChange={(next) => (next ? setTransport(mode, { available: true }) : removeTransport(mode))}
                    label={`Uso ${MODE_LABEL[mode]}`}
                  />
                </div>
                {used && entry && (
                  <TransportStatus
                    mode={mode}
                    available={entry.available}
                    until={entry.until}
                    note={entry.note}
                    onChange={(patch) => setTransport(mode, patch)}
                  />
                )}
              </Card>
            </li>
          )
        })}
      </ul>
      <p className="text-aux text-muted">
        También lo entiendo si me lo dices: «el coche está en el mecánico hasta el viernes».
      </p>
    </SettingsPage>
  )
}

function TransportStatus({
  mode,
  available,
  until,
  note,
  onChange,
}: {
  mode: TransportModeId
  available: boolean
  until?: string
  note?: string
  onChange: (patch: { available?: boolean; until?: string; note?: string }) => void
}) {
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <Segmented
        label={`Estado de ${MODE_LABEL[mode]}`}
        hiddenLabel
        value={available ? 'si' : 'no'}
        options={[
          { value: 'si', label: 'Disponible' },
          { value: 'no', label: 'No disponible' },
        ]}
        onChange={(value) =>
          onChange(value === 'si' ? { available: true, until: undefined, note: undefined } : { available: false })
        }
      />
      {!available && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="¿Por qué?" hint="Por ejemplo: en el mecánico, prestado.">
            {(props) => (
              <Input {...props} value={note ?? ''} placeholder="En el mecánico" onChange={(event) => onChange({ note: event.target.value || undefined })} />
            )}
          </Field>
          <Field label="Vuelve el (opcional)">
            {(props) => (
              <Input
                {...props}
                type="date"
                value={until ? dayKey(until) : ''}
                onChange={(event) =>
                  onChange({ until: event.target.value ? toDate(`${event.target.value}T00:00:00`).toISOString() : undefined })
                }
              />
            )}
          </Field>
        </div>
      )}
    </div>
  )
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

// ---------------------------------------------------------------------------
// Recursos
// ---------------------------------------------------------------------------

export function ResourcesSettings() {
  const resources = useAppStore((state) => state.resources)
  const addResource = useAppStore((state) => state.addResource)
  const [name, setName] = useState('')

  return (
    <SettingsPage
      title="Recursos"
      description="Lo que hace trabajos o solo está a ciertas horas: una impresora 3D, una lavadora o tu límite de una herramienta."
    >
      <Card>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (!name.trim()) return
            addResource({ name: name.trim() })
            setName('')
          }}
        >
          <Field label="Nuevo recurso" className="min-w-[200px] flex-1">
            {(props) => <Input {...props} value={name} placeholder="Impresora 3D, Claude, lavadora…" onChange={(event) => setName(event.target.value)} />}
          </Field>
          <Button type="submit" variant="primary" disabled={!name.trim()}>
            <Plus size={14} aria-hidden="true" />
            Agregar
          </Button>
        </form>
      </Card>
      {resources.length === 0 ? (
        <EmptyState
          title="Sin recursos"
          description="Agrega tu impresora 3D para separar el tiempo de máquina del tuyo, o «Claude» con el horario en que lo puedes usar."
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {resources.map((resource) => (
            <li key={resource.id}>
              <ResourceCard resource={resource} />
            </li>
          ))}
        </ul>
      )}
    </SettingsPage>
  )
}

function ResourceCard({ resource }: { resource: Resource }) {
  const places = useAppStore((state) => state.places)
  const updateResource = useAppStore((state) => state.updateResource)
  const removeResource = useAppStore((state) => state.removeResource)
  const windows = resource.windows ?? []
  const todayKey = dayKey(new Date())
  const todayLimit = resource.limits?.find((item) => item.date === todayKey)

  const setWindows = (next: ResourceWindow[]) => updateResource(resource.id, { windows: next })
  const setWindow = (index: number, patch: Partial<ResourceWindow>) =>
    setWindows(windows.map((item, position) => (position === index ? { ...item, ...patch } : item)))

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Input
          aria-label="Nombre del recurso"
          value={resource.name}
          onChange={(event) => updateResource(resource.id, { name: event.target.value || resource.name })}
          className="flex-1"
        />
        <Button variant="ghost" iconOnly aria-label={`Borrar ${resource.name}`} onClick={() => removeResource(resource.id)}>
          <Trash2 size={16} aria-hidden="true" />
        </Button>
      </div>
      <Field label="Dónde está">
        {(props) => (
          <Select {...props} value={resource.placeId ?? ''} onChange={(event) => updateResource(resource.id, { placeId: event.target.value || undefined })}>
            <option value="">En ningún lugar en especial</option>
            {places.map((place) => (
              <option key={place.id} value={place.id}>
                {place.name}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <div className="flex flex-col gap-2">
        <p className="text-aux text-muted">Cuándo se puede usar {windows.length === 0 && '(siempre)'}</p>
        {windows.map((window, index) => (
          <div key={index} className="flex flex-wrap items-center gap-2 rounded-card border border-line p-2">
            <div className="flex flex-wrap gap-1" role="group" aria-label="Días">
              {WEEK_DAY_ORDER.map((day) => {
                const on = window.days.includes(day)
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={on}
                    aria-label={DAY_NAME[day]}
                    onClick={() => {
                      const days = on ? window.days.filter((item) => item !== day) : [...window.days, day]
                      if (days.length > 0) setWindow(index, { days })
                    }}
                    className={cn(
                      'h-8 w-8 rounded-full border text-micro sm:h-9 sm:w-9 transition-colors duration-150 ease-out',
                      on ? 'border-accent bg-accentDim text-text' : 'border-lineStrong text-muted',
                    )}
                  >
                    {DAY_INITIAL[day]}
                  </button>
                )
              })}
            </div>
            <Input
              aria-label="Desde"
              type="time"
              step={900}
              className="w-28"
              value={toClock(window.startMin)}
              onChange={(event) => {
                const value = fromClock(event.target.value)
                if (value !== null) setWindow(index, { startMin: value })
              }}
            />
            <span className="text-aux text-muted">a</span>
            <Input
              aria-label="Hasta"
              type="time"
              step={900}
              className="w-28"
              value={toClock(window.endMin)}
              onChange={(event) => {
                const value = fromClock(event.target.value)
                if (value !== null) setWindow(index, { endMin: value })
              }}
            />
            <Button size="sm" variant="ghost" iconOnly aria-label="Quitar horario" onClick={() => setWindows(windows.filter((_, position) => position !== index))}>
              <Trash2 size={14} aria-hidden="true" />
            </Button>
          </div>
        ))}
        <Button
          size="sm"
          className="self-start"
          onClick={() => setWindows([...windows, { days: [1, 2, 3, 4, 5], startMin: 9 * 60, endMin: 15 * 60 }])}
        >
          <Plus size={14} aria-hidden="true" />
          Agregar horario
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
        <span className="text-aux text-text">Hoy solo hasta</span>
        <Input
          aria-label="Hoy solo hasta"
          type="time"
          step={900}
          className="w-28"
          value={todayLimit ? toClock(todayLimit.untilMin) : ''}
          onChange={(event) => {
            const value = fromClock(event.target.value)
            const others = (resource.limits ?? []).filter((item) => item.date !== todayKey)
            updateResource(resource.id, { limits: value === null ? others : [...others, { date: todayKey, untilMin: value }] })
          }}
        />
        {todayLimit && <Chip tone="warn">Hoy hasta las {minutesToClock(todayLimit.untilMin)}</Chip>}
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Recordatorios por lugar
// ---------------------------------------------------------------------------

const TRIGGER_LABEL: Record<LocationTrigger, string> = {
  cerca: 'Al pasar cerca',
  en: 'Al llegar',
  en_ruta: 'Al ir hacia allá',
}

export function RemindersSettings() {
  const places = useAppStore((state) => state.places)
  const reminders = useAppStore((state) => state.locationReminders)
  const addReminder = useAppStore((state) => state.addLocationReminder)
  const updateReminder = useAppStore((state) => state.updateLocationReminder)
  const removeReminder = useAppStore((state) => state.removeLocationReminder)
  const locationOn = useAppStore((state) => Boolean(state.profile.locationEnabled))
  const [text, setText] = useState('')
  const [placeId, setPlaceId] = useState(places[0]?.id ?? '')
  const [trigger, setTrigger] = useState<LocationTrigger>('cerca')

  return (
    <SettingsPage title="Recordatorios por lugar" description="«Recuérdame el pan cuando pase cerca de la panadería».">
      {!locationOn && (
        <p className="rounded-card border border-warn/40 bg-warnDim px-3 py-2 text-aux text-text">
          Para que suenen necesito la ubicación.{' '}
          <Link to="/ajustes/ubicacion" className="underline underline-offset-4">
            Activarla
          </Link>
        </p>
      )}
      <Card>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (!text.trim() || !placeId) return
            addReminder({ text: text.trim(), placeId, trigger })
            setText('')
          }}
        >
          <Field label="Qué te recuerdo" className="sm:col-span-2">
            {(props) => <Input {...props} value={text} placeholder="Comprar pan para mañana" onChange={(event) => setText(event.target.value)} />}
          </Field>
          <Field label="Dónde">
            {(props) => (
              <Select {...props} value={placeId} onChange={(event) => setPlaceId(event.target.value)} disabled={places.length === 0}>
                {places.length === 0 && <option value="">Primero guarda un lugar</option>}
                {places.map((place) => (
                  <option key={place.id} value={place.id}>
                    {place.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Cuándo">
            {(props) => (
              <Select {...props} value={trigger} onChange={(event) => setTrigger(event.target.value as LocationTrigger)}>
                {(Object.keys(TRIGGER_LABEL) as LocationTrigger[]).map((value) => (
                  <option key={value} value={value}>
                    {TRIGGER_LABEL[value]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" variant="primary" disabled={!text.trim() || !placeId}>
              <Plus size={14} aria-hidden="true" />
              Agregar recordatorio
            </Button>
          </div>
        </form>
      </Card>
      {reminders.length === 0 ? (
        <EmptyState title="Sin recordatorios" description="También puedes decirlo al capturar: «recuérdame el pan cuando pase por la panadería»." />
      ) : (
        <ul className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
          {reminders.map((reminder) => {
            const place = places.find((item) => item.id === reminder.placeId)
            const located = typeof place?.lat === 'number'
            return (
              <li key={reminder.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-body text-text">{reminder.text}</span>
                  <span className="text-micro text-muted">
                    {TRIGGER_LABEL[reminder.trigger]} · {place ? place.name : 'un lugar borrado'}
                    {place && !located ? ' · falta su ubicación' : ''}
                  </span>
                </span>
                <Toggle checked={reminder.active} onChange={(next) => updateReminder(reminder.id, { active: next })} label={`Recordatorio ${reminder.text}`} />
                <Button size="sm" variant="ghost" iconOnly aria-label={`Borrar recordatorio ${reminder.text}`} onClick={() => removeReminder(reminder.id)}>
                  <Trash2 size={14} aria-hidden="true" />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </SettingsPage>
  )
}

// ---------------------------------------------------------------------------
// Ubicación
// ---------------------------------------------------------------------------

export function LocationSettings() {
  const toast = useToast()
  const profile = useAppStore((state) => state.profile)
  const setProfile = useAppStore((state) => state.setProfile)
  const places = useAppStore((state) => state.places)
  const muted = useAppStore((state) => state.arrivalMutedPlaceIds)
  const unmute = useAppStore((state) => state.unmuteArrivalPlace)
  const [busy, setBusy] = useState(false)
  const minor = profile.age !== undefined && profile.age < 18
  const visitsOn = useVisitStore((state) => state.enabled)
  const setVisits = useVisitStore((state) => state.setEnabled)
  const homeSet = places.some((place) => place.kind === 'casa' && place.lat !== undefined)

  const toggle = async (next: boolean) => {
    if (!next) {
      setProfile({ locationEnabled: false })
      setVisits(false)
      return
    }
    setBusy(true)
    const granted = await requestLocationPermission()
    setBusy(false)
    if (!granted) {
      toast({ message: 'Sin permiso de ubicación no puedo avisarte al llegar.', tone: 'warn' })
      return
    }
    setProfile({ locationEnabled: true })
    toast({ message: 'Listo: con la app abierta te aviso al llegar a tus lugares.' })
  }

  return (
    <SettingsPage title="Ubicación" description="Para preguntarte al llegar si ya hiciste algo y para los recordatorios por lugar.">
      <Card className="flex items-center justify-between gap-4">
        <div className="flex flex-col">
          <p className="text-body text-text">Usar mi ubicación</p>
          <p className="text-aux text-muted">
            Opcional. En la web solo funciona con la app abierta.{minor ? ' Para menores de 18 viene apagada.' : ''}
          </p>
        </div>
        <Toggle checked={Boolean(profile.locationEnabled)} busy={busy} onChange={(next) => void toggle(next)} label="Usar mi ubicación" />
      </Card>

      <Card className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-body text-text">Notar visitas que no planeé</p>
          <p className="text-aux text-muted">
            Si pasas 10 minutos o más en un lugar que no estaba en tu agenda, aparece en gris en tu calendario y tú decides si se registra.
            {visitsOn && !homeSet ? ' Guarda la dirección de tu casa para que también note lugares nuevos.' : ''}
          </p>
          {visitsOn && !homeSet && (
            <Link to="/ajustes/lugares" className="w-fit text-aux text-text underline underline-offset-4">
              Guardar mi casa
            </Link>
          )}
        </div>
        <Toggle
          checked={visitsOn && Boolean(profile.locationEnabled)}
          busy={busy}
          onChange={(next) => {
            if (!next) setVisits(false)
            else if (profile.locationEnabled) setVisits(true)
            else void toggle(true).then(() => setVisits(Boolean(useAppStore.getState().profile.locationEnabled)))
          }}
          label="Notar visitas que no planeé"
        />
      </Card>

      <Card className="flex flex-col gap-3">
        <Segmented
          label="Al llegar al lugar de una tarea"
          value={profile.autoCompleteOnArrival}
          options={[
            { value: 'preguntar', label: 'Preguntarme' },
            { value: 'automatico', label: 'Completarla sola' },
          ]}
          onChange={(value) => setProfile({ autoCompleteOnArrival: value })}
        />
        {muted.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-line pt-3">
            <p className="text-aux text-muted">No te pregunto al llegar a:</p>
            <ul className="flex flex-wrap gap-2">
              {muted.map((id) => (
                <li key={id}>
                  <Button size="sm" onClick={() => unmute(id)}>
                    {places.find((place) => place.id === id)?.name ?? 'Un lugar'} · volver a preguntar
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card className="flex items-start gap-3">
        <ShieldCheck size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
        <div className="flex flex-col gap-1">
          <p className="text-body text-text">Solo guardamos tus lugares, no tu recorrido.</p>
          <p className="text-aux text-muted">
            La posición se usa en tu dispositivo para saber si llegaste a uno de tus lugares. Las visitas sin confirmar se
            quedan solo aquí y se borran a los 3 días; a tu cuenta va únicamente lo que confirmas.
          </p>
          <Link to="/ajustes/recordatorios" className="w-fit text-aux text-text underline underline-offset-4">
            Recordatorios por lugar
          </Link>
        </div>
      </Card>
    </SettingsPage>
  )
}
