import { useEffect, useRef, useState } from 'react'
import { Check, Dumbbell, GraduationCap, House, LocateFixed, MapPin, Pencil, Plus, Search, Store, Trash2, Briefcase } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button, Card, EmptyState, Field, Input, Modal, Select, useToast } from '@/components/ui'
import { Segmented } from '@/components/ui/Segmented'
import { useAppStore } from '@/store/useAppStore'
import type { Place, PlaceKind, TransportModeId } from '@/lib/types'
import { computePlaceDistances, type DistancesResult } from '@/lib/travel/cache'
import { getUserId } from '@/lib/cloud/supabase'
import { newSessionToken, placeDetails, placesSearchAvailable, searchPlaces, type PlaceSuggestion } from '@/lib/cloud/places'
import { MODE_LABEL } from '@/lib/travel'
import { ModeIcon } from '@/components/travel/ModeIcon'
import { cn } from '@/lib/cn'
import { SettingsPage } from './SettingsShell'
import { usePlacePicker } from '@/components/places/PlacePickerSheet'

export const KIND_LABEL: Record<PlaceKind, string> = {
  casa: 'Casa',
  escuela: 'Escuela',
  trabajo: 'Trabajo',
  gimnasio: 'Gimnasio',
  tienda: 'Tienda',
  otro: 'Otro',
}

export const KIND_ICON: Record<PlaceKind, LucideIcon> = {
  casa: House,
  escuela: GraduationCap,
  trabajo: Briefcase,
  gimnasio: Dumbbell,
  tienda: Store,
  otro: MapPin,
}

/** Radio por defecto (docs/06 §1): un campus es más grande que una casa. */
const DEFAULT_RADIUS: Record<PlaceKind, number> = {
  casa: 100,
  tienda: 75,
  gimnasio: 120,
  trabajo: 150,
  escuela: 250,
  otro: 150,
}

type PlaceDraft = Omit<Place, 'id'>

function locateMe(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null)
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  })
}

export function PlacesSettings() {
  const toast = useToast()
  const places = useAppStore((state) => state.places)
  const transport = useAppStore((state) => state.transport)
  const profile = useAppStore((state) => state.profile)
  const addPlace = useAppStore((state) => state.addPlace)
  const updatePlace = useAppStore((state) => state.updatePlace)
  const removePlace = useAppStore((state) => state.removePlace)
  const [editing, setEditing] = useState<Place | 'nuevo' | null>(null)
  const [guided, setGuided] = useState(false)
  const [deleting, setDeleting] = useState<Place | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<DistancesResult | null>(null)

  const compute = async () => {
    setBusy(true)
    const userId = await getUserId()
    const next = await computePlaceDistances(places, transport, { userId, defaultBufferMin: profile.travelBufferMin })
    setBusy(false)
    setResult(next)
    if (next.message) toast({ message: next.message, tone: 'warn' })
  }

  return (
    <SettingsPage title="Lugares" description="Con tus lugares calculo los traslados y te aviso al llegar.">
      {guided ? (
        <PlacesOnboarding
          onDone={() => {
            setGuided(false)
            void compute()
          }}
        />
      ) : (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-dashed">
          <div className="flex flex-col">
            <p className="text-body text-text">¿Dónde pasas tu semana?</p>
            <p className="text-aux text-muted">Te pregunto por tu casa, tu escuela o trabajo y tu gimnasio, uno a la vez.</p>
          </div>
          <Button variant="primary" onClick={() => setGuided(true)}>
            Paso a paso
          </Button>
        </Card>
      )}

      {editing && (
        <PlaceForm
          initial={editing === 'nuevo' ? undefined : editing}
          onCancel={() => setEditing(null)}
          onSave={(draft) => {
            if (editing === 'nuevo') addPlace(draft)
            else updatePlace(editing.id, draft)
            setEditing(null)
            setResult(null)
            toast({ message: editing === 'nuevo' ? `Guardé ${draft.name}` : `Actualicé ${draft.name}` })
          }}
        />
      )}

      <section aria-labelledby="places-list" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h3 id="places-list" className="text-body font-medium text-text">
            Tus lugares
          </h3>
          <Button size="sm" onClick={() => setEditing('nuevo')}>
            <Plus size={14} aria-hidden="true" />
            Nuevo
          </Button>
        </div>
        {places.length === 0 ? (
          <EmptyState
            title="¿Dónde pasas tu semana?"
            description="Guarda tu casa, tu escuela o tu trabajo y calculo los traslados."
            action={
              <Button variant="primary" onClick={() => setGuided(true)}>
                Agregar casa
              </Button>
            }
          />
        ) : (
          <ul className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
            {places.map((place) => {
              const Icon = KIND_ICON[place.kind]
              const located = typeof place.lat === 'number' && typeof place.lng === 'number'
              return (
                <li key={place.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                  <Icon size={18} className="shrink-0 text-muted" aria-hidden="true" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-body text-text">{place.name}</span>
                    <span className="truncate text-micro text-muted">
                      {place.address ?? KIND_LABEL[place.kind]} · {located ? `radio ${place.radiusM} m` : 'sin ubicación: traslado estimado'}
                      {place.mode && ` · ${place.mode === 'pie' ? 'caminando' : `en ${MODE_LABEL[place.mode]}`}${place.travelMin ? `, ${place.travelMin} min` : ''}`}
                    </span>
                  </span>
                  {placesSearchAvailable() && (
                    <Button
                      size="sm"
                      variant="ghost"
                      iconOnly
                      aria-label={`Ver ${place.name} en el mapa`}
                      onClick={() => usePlacePicker.getState().open(place.id, place.address ?? place.name)}
                    >
                      <MapPin size={14} aria-hidden="true" />
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" iconOnly aria-label={`Editar ${place.name}`} onClick={() => setEditing(place)}>
                    <Pencil size={14} aria-hidden="true" />
                  </Button>
                  <Button size="sm" variant="ghost" iconOnly aria-label={`Borrar ${place.name}`} onClick={() => setDeleting(place)}>
                    <Trash2 size={14} aria-hidden="true" />
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="places-matrix" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="places-matrix" className="text-body font-medium text-text">
            Entre tus lugares
          </h3>
          <Button size="sm" variant="primary" loading={busy} onClick={() => void compute()} disabled={places.length < 2}>
            Calcular traslados
          </Button>
        </div>
        {result && result.pairs.length > 0 ? (
          <Card className="flex flex-col gap-2" aria-live="polite">
            <ul className="flex flex-col divide-y divide-line">
              {result.pairs.map((pair) => (
                <li key={`${pair.fromId}-${pair.toId}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-aux text-text">
                    {pair.fromName} → {pair.toName}
                  </span>
                  <span className="flex flex-wrap gap-3 text-aux text-muted">
                    {(Object.entries(pair.byMode) as Array<[TransportModeId, number]>).map(([mode, minutes]) => (
                      <span key={mode} className="flex items-center gap-1 tabular-nums" title={MODE_LABEL[mode]}>
                        <ModeIcon mode={mode} size={12} />
                        <span className="sr-only">{MODE_LABEL[mode]}:</span>
                        {minutes}
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-micro text-muted">
              {result.source === 'google' ? 'Google Maps' : 'Estimado sin mapa'} · calculado a las{' '}
              {new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}. Minutos por trayecto.
            </p>
          </Card>
        ) : (
          <p className="text-aux text-muted">
            {places.length < 2 ? 'Guarda al menos dos lugares.' : 'Toca "Calcular traslados" para ver cuánto tardas en cada medio.'}
          </p>
        )}
      </section>

      <Modal
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Borrar ${deleting?.name ?? 'lugar'}`}
        description="Las tareas y recordatorios de este lugar se quedan sin lugar."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (deleting) removePlace(deleting.id)
                setDeleting(null)
                setResult(null)
              }}
            >
              Borrar
            </Button>
          </>
        }
      >
        <p className="text-body text-muted">Puedes volver a agregarlo cuando quieras.</p>
      </Modal>
    </SettingsPage>
  )
}

/** Alta o edición de un lugar: nombre, tipo, dirección (buscador en modo nube) y radio. */
export function PlaceForm({
  initial,
  kind: fixedKind,
  title,
  onSave,
  onCancel,
  cancelLabel = 'Cancelar',
}: {
  initial?: Partial<PlaceDraft>
  kind?: PlaceKind
  title?: string
  onSave: (place: PlaceDraft) => void
  onCancel: () => void
  cancelLabel?: string
}) {
  const toast = useToast()
  const [name, setName] = useState(initial?.name ?? (fixedKind ? KIND_LABEL[fixedKind] : ''))
  const [kind, setKind] = useState<PlaceKind>(initial?.kind ?? fixedKind ?? 'otro')
  const [address, setAddress] = useState(initial?.address ?? '')
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    typeof initial?.lat === 'number' && typeof initial?.lng === 'number' ? { lat: initial.lat, lng: initial.lng } : null,
  )
  const [radius, setRadius] = useState(initial?.radiusM ?? DEFAULT_RADIUS[initial?.kind ?? fixedKind ?? 'otro'])
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState<string | undefined>()
  // Otros nombres, en qué vas y cuánto tardas desde casa (docs/06 §1b).
  const [aliases, setAliases] = useState((initial?.aliases ?? []).join(', '))
  const [mode, setMode] = useState<TransportModeId | ''>(initial?.mode ?? '')
  const [travelMin, setTravelMin] = useState(initial?.travelMin ? String(initial.travelMin) : '')

  const save = () => {
    if (name.trim().length === 0) {
      setError('Ponle un nombre.')
      return
    }
    onSave({
      name: name.trim(),
      kind,
      address: address.trim() || undefined,
      lat: coords?.lat,
      lng: coords?.lng,
      radiusM: radius,
      aliases: aliases
        .split(',')
        .map((alias) => alias.trim())
        .filter(Boolean)
        .slice(0, 12),
      mode: kind === 'casa' || !mode ? undefined : mode,
      // Los minutos son con ese medio: sin medio no sirven.
      travelMin: kind === 'casa' || !mode || !Number(travelMin) ? undefined : Math.max(1, Math.min(600, Math.round(Number(travelMin)))),
    })
  }

  return (
    <Card className="flex flex-col gap-4">
      {title && <p className="text-subtitle text-text">{title}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre" error={error}>
          {(props) => (
            <Input
              {...props}
              value={name}
              placeholder="Casa, FES Acatlán, Smart Fit Satélite…"
              onChange={(event) => {
                setName(event.target.value)
                setError(undefined)
              }}
            />
          )}
        </Field>
        {!fixedKind && (
          <Field label="Tipo">
            {(props) => (
              <Select
                {...props}
                value={kind}
                onChange={(event) => {
                  const next = event.target.value as PlaceKind
                  setKind(next)
                  if (!initial?.radiusM) setRadius(DEFAULT_RADIUS[next])
                }}
              >
                {(Object.keys(KIND_LABEL) as PlaceKind[]).map((value) => (
                  <option key={value} value={value}>
                    {KIND_LABEL[value]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <AddressField
          className="sm:col-span-2"
          value={address}
          onChange={(value) => setAddress(value)}
          onPick={(details) => {
            setAddress(details.address)
            setCoords({ lat: details.lat, lng: details.lng })
            // El nombre lo pone la persona ("Casa", "Gimnasio"); la dirección solo agrega la ubicación.
            // Solo si el nombre está vacío se usa el del lugar de Google.
            if (!name.trim()) setName(details.name)
          }}
        />
        <Field label="Otros nombres" hint="Separados por coma: «la facu, CU». Así lo reconozco cuando lo digas.">
          {(props) => <Input {...props} value={aliases} placeholder="la facu, Facultad de Ingeniería" onChange={(event) => setAliases(event.target.value)} />}
        </Field>
        {kind !== 'casa' && (
          <>
            <Field label="En qué vas">
              {(props) => (
                <Select {...props} value={mode} onChange={(event) => setMode(event.target.value as TransportModeId | '')}>
                  <option value="">Que lo decida AORA</option>
                  {(Object.keys(MODE_LABEL) as TransportModeId[]).map((value) => (
                    <option key={value} value={value}>
                      {value === 'pie' ? 'Caminando' : MODE_LABEL[value].charAt(0).toUpperCase() + MODE_LABEL[value].slice(1)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {mode && (
              <Field label="Minutos desde tu casa" hint="Lo calculo con Maps la primera vez; cámbialo si te toma otro tiempo.">
                {(props) => (
                  <Input {...props} type="number" inputMode="numeric" min={1} max={600} value={travelMin} onChange={(event) => setTravelMin(event.target.value)} />
                )}
              </Field>
            )}
          </>
        )}
        <Field label="Radio para avisar al llegar">
          {(props) => (
            <Select {...props} value={String(radius)} onChange={(event) => setRadius(Number(event.target.value))}>
              {[50, 75, 100, 120, 150, 250, 500, 1000].map((value) => (
                <option key={value} value={value}>
                  {value} m
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="flex flex-col justify-end gap-1">
          <Button
            loading={locating}
            onClick={async () => {
              setLocating(true)
              const position = await locateMe()
              setLocating(false)
              if (!position) {
                toast({ message: 'No pude saber dónde estás. Revisa el permiso de ubicación.', tone: 'warn' })
                return
              }
              setCoords(position)
              toast({ message: 'Guardé tu ubicación actual para este lugar.' })
            }}
          >
            <LocateFixed size={14} aria-hidden="true" />
            Usar mi ubicación actual
          </Button>
          <span className="text-micro text-muted">
            {coords ? 'Con ubicación: traslados más exactos y aviso al llegar.' : 'Sin ubicación: uso un traslado estimado.'}
          </span>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button variant="primary" onClick={save}>
          <Check size={14} aria-hidden="true" />
          Guardar
        </Button>
      </div>
    </Card>
  )
}

/** Dirección: en modo nube, buscador con sugerencias; en local, solo texto. */
export function AddressField({
  value,
  onChange,
  onPick,
  className,
}: {
  value: string
  onChange: (value: string) => void
  onPick: (details: { name: string; address: string; lat: number; lng: number }) => void
  className?: string
}) {
  const searchable = placesSearchAvailable()
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([])
  const [note, setNote] = useState<string | null>(null)
  const [disabled, setDisabled] = useState(false)
  const token = useRef(newSessionToken())
  const timer = useRef<number | null>(null)

  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current)
  }, [])

  const search = (text: string) => {
    if (!searchable || disabled || text.trim().length < 3) {
      setSuggestions([])
      return
    }
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      const result = await searchPlaces(text, token.current)
      if (result.ok) {
        setSuggestions(result.suggestions.slice(0, 5))
        setNote(null)
      } else {
        setSuggestions([])
        setNote(result.message)
        if (result.reason === 'not_configured') setDisabled(true)
      }
    }, 300)
  }

  return (
    <Field
      className={className}
      label={searchable && !disabled ? 'Busca la dirección' : 'Dirección o zona (opcional)'}
      hint={note ?? (searchable && !disabled ? undefined : 'Sin buscador: escribe la zona como referencia.')}
    >
      {(props) => (
        <div className="relative">
          {searchable && !disabled && (
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
          )}
          <Input
            {...props}
            value={value}
            className={cn(searchable && !disabled && 'pl-8')}
            autoComplete="off"
            role={searchable && !disabled ? 'combobox' : undefined}
            aria-expanded={searchable && !disabled ? suggestions.length > 0 : undefined}
            aria-autocomplete={searchable && !disabled ? 'list' : undefined}
            onChange={(event) => {
              onChange(event.target.value)
              search(event.target.value)
            }}
            placeholder="Coyoacán, Av. Universidad 3000…"
          />
          {suggestions.length > 0 && (
            <ul role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-card border border-line bg-elevated shadow-modal">
              {suggestions.map((item) => (
                <li key={item.placeId} role="option" aria-selected={false}>
                  <button
                    type="button"
                    className="w-full px-3 py-2 text-left text-aux text-text hover:bg-surface"
                    onClick={async () => {
                      setSuggestions([])
                      const details = await placeDetails(item.placeId, token.current)
                      token.current = newSessionToken()
                      if (details) onPick(details)
                      else onChange(item.text)
                    }}
                  >
                    {item.text}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Field>
  )
}

/**
 * Onboarding de lugares (docs/06 §2): una tarjeta a la vez, con "Después" siempre visible.
 * Casa → escuela o trabajo → gimnasio → cómo te mueves → calcular traslados.
 */
function PlacesOnboarding({ onDone }: { onDone: () => void }) {
  const places = useAppStore((state) => state.places)
  const transport = useAppStore((state) => state.transport)
  const addPlace = useAppStore((state) => state.addPlace)
  const updatePlace = useAppStore((state) => state.updatePlace)
  const setTransport = useAppStore((state) => state.setTransport)
  const removeTransport = useAppStore((state) => state.removeTransport)
  const [step, setStep] = useState(0)
  const [studyKind, setStudyKind] = useState<'escuela' | 'trabajo'>('escuela')

  const questions: Array<{ kind: PlaceKind; title: string }> = [
    { kind: 'casa', title: '¿Dónde vives?' },
    { kind: studyKind, title: '¿Dónde estudias o trabajas?' },
    { kind: 'gimnasio', title: '¿En qué gimnasio entrenas?' },
  ]
  const save = (kind: PlaceKind, draft: PlaceDraft) => {
    const existing = places.find((place) => place.kind === kind)
    if (existing) updatePlace(existing.id, draft)
    else addPlace(draft)
    setStep((value) => value + 1)
  }

  const progress = (
    <ol className="flex gap-1" aria-label={`Paso ${step + 1} de 4`}>
      {[0, 1, 2, 3].map((index) => (
        <li key={index} className={cn('h-1 flex-1 rounded-full', index <= step ? 'bg-accent' : 'bg-line')} />
      ))}
    </ol>
  )

  if (step < 3) {
    const question = questions[step]
    const existing = places.find((place) => place.kind === question.kind)
    return (
      <div className="flex flex-col gap-3" key={`${step}-${question.kind}`}>
        {progress}
        {step === 1 && (
          <Segmented
            label="¿Estudias o trabajas?"
            value={studyKind}
            options={[
              { value: 'escuela', label: 'Estudio' },
              { value: 'trabajo', label: 'Trabajo' },
            ]}
            onChange={setStudyKind}
            className="max-w-xs"
          />
        )}
        <PlaceForm
          key={question.kind}
          title={question.title}
          kind={question.kind}
          initial={existing}
          cancelLabel="Después"
          onCancel={() => setStep((value) => value + 1)}
          onSave={(draft) => save(question.kind, draft)}
        />
      </div>
    )
  }

  const MODES: TransportModeId[] = ['coche', 'moto', 'transporte', 'bici', 'pie']
  return (
    <div className="flex flex-col gap-3">
      {progress}
      <Card className="flex flex-col gap-4">
        <p className="text-subtitle text-text">¿Cómo te mueves?</p>
        <div className="flex flex-wrap gap-2">
          {MODES.map((mode) => {
            const on = transport.some((item) => item.mode === mode)
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={on}
                onClick={() => (on ? removeTransport(mode) : setTransport(mode, { available: true }))}
                className={cn(
                  'flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-aux transition-colors duration-150 ease-out',
                  on ? 'border-accent bg-accentDim text-text' : 'border-lineStrong text-muted hover:text-text',
                )}
              >
                <ModeIcon mode={mode} />
                {MODE_LABEL[mode]}
              </button>
            )
          })}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setStep(0)}>
            Volver a empezar
          </Button>
          <Button variant="primary" onClick={onDone}>
            Calcular traslados
          </Button>
        </div>
      </Card>
    </div>
  )
}
