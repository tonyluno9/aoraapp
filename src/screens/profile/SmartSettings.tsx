import { useEffect, useState } from 'react'
import { LocateFixed, Trash2 } from 'lucide-react'
import { Button, Card, Chip, Field, Select, Toggle, useToast } from '@/components/ui'
import { useAppStore } from '@/store/useAppStore'
import { computePlaceDistances, type DistancesResult } from '@/lib/travel/cache'
import { requestLocationPermission } from '@/lib/location/watcher'
import { notificationPermission, requestNotificationPermission } from '@/lib/notifications/local'
import { hasPushSubscription, pushAvailable, subscribeToPush, unsubscribeFromPush } from '@/lib/notifications/push'
import { getUserId } from '@/lib/cloud/supabase'
import type { LocationTrigger } from '@/lib/types'

/**
 * Ajustes de la capa "inteligente": lugares y traslados, ubicación y recordatorios por
 * lugar, y avisos. Marcado simple y accesible: el rediseño lo cambiará de lugar y de estilo.
 */

const KIND_LABEL: Record<string, string> = {
  casa: 'Casa',
  escuela: 'Escuela',
  trabajo: 'Trabajo',
  gimnasio: 'Gimnasio',
  tienda: 'Tienda',
  otro: 'Otro',
}

const TRIGGER_LABEL: Record<LocationTrigger, string> = {
  cerca: 'al pasar cerca',
  en: 'al llegar',
  en_ruta: 'al ir hacia allá',
}

export function PlacesSection() {
  const toast = useToast()
  const places = useAppStore((state) => state.places)
  const transport = useAppStore((state) => state.transport)
  const profile = useAppStore((state) => state.profile)
  const updatePlace = useAppStore((state) => state.updatePlace)
  const [busy, setBusy] = useState<string | null>(null)
  const [result, setResult] = useState<DistancesResult | null>(null)

  /** "Usar mi ubicación actual": guarda coordenadas del lugar (para traslados y llegada). */
  const locate = (placeId: string) => {
    if (!navigator.geolocation) {
      toast({ message: 'Este navegador no da la ubicación.', tone: 'warn' })
      return
    }
    setBusy(placeId)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        updatePlace(placeId, { lat: position.coords.latitude, lng: position.coords.longitude })
        setBusy(null)
        toast({ message: 'Guardé la ubicación del lugar.' })
      },
      () => {
        setBusy(null)
        toast({ message: 'No pude saber dónde estás.', tone: 'warn' })
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  }

  const compute = async () => {
    setBusy('distancias')
    const userId = await getUserId()
    const next = await computePlaceDistances(places, transport, { userId, defaultBufferMin: profile.travelBufferMin })
    setBusy(null)
    setResult(next)
    if (next.message) toast({ message: next.message, tone: 'warn' })
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="places-title">
      <h3 id="places-title" className="text-subtitle text-text">
        Lugares y traslados
      </h3>
      <Card className="flex flex-col gap-3">
        <ul className="flex flex-col gap-2">
          {places.map((place) => {
            const located = typeof place.lat === 'number' && typeof place.lng === 'number'
            return (
              <li key={place.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-col">
                  <span className="text-body text-text">{place.name}</span>
                  <span className="text-micro text-muted">
                    {KIND_LABEL[place.kind]} · {located ? 'con ubicación' : 'sin ubicación (traslado estimado)'}
                  </span>
                </span>
                <Button size="sm" variant="ghost" loading={busy === place.id} onClick={() => locate(place.id)}>
                  <LocateFixed size={14} aria-hidden="true" />
                  {located ? 'Actualizar ubicación' : 'Estoy aquí'}
                </Button>
              </li>
            )
          })}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-aux text-muted">Calcula cuánto tardas entre tus lugares en cada medio.</p>
          <Button size="sm" variant="primary" loading={busy === 'distancias'} onClick={() => void compute()}>
            Calcular traslados
          </Button>
        </div>
        {result && result.lines.length > 0 && (
          <div className="flex flex-col gap-1" aria-live="polite">
            <Chip>{result.source === 'google' ? 'Con mapa' : 'Estimado (sin mapa)'}</Chip>
            <ul className="flex flex-col gap-1 text-aux text-muted">
              {result.lines.slice(0, 10).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </section>
  )
}

export function LocationSection() {
  const toast = useToast()
  const profile = useAppStore((state) => state.profile)
  const setProfile = useAppStore((state) => state.setProfile)
  const places = useAppStore((state) => state.places)
  const reminders = useAppStore((state) => state.locationReminders)
  const updateReminder = useAppStore((state) => state.updateLocationReminder)
  const removeReminder = useAppStore((state) => state.removeLocationReminder)
  const [busy, setBusy] = useState(false)
  const minor = profile.age !== undefined && profile.age < 18

  const toggleLocation = async (next: boolean) => {
    if (!next) {
      setProfile({ locationEnabled: false })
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
    <section className="flex flex-col gap-3" aria-labelledby="location-title">
      <h3 id="location-title" className="text-subtitle text-text">
        Ubicación
      </h3>
      <Card className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <p className="text-body text-text">Avisarme al llegar y cerca de mis lugares</p>
            <p className="text-aux text-muted">
              Solo con la app abierta. Se guardan tus lugares, nunca tu recorrido.
              {minor ? ' Para menores de 18 viene apagada.' : ''}
            </p>
          </div>
          <Toggle
            checked={Boolean(profile.locationEnabled)}
            busy={busy}
            onChange={(next) => void toggleLocation(next)}
            label="Ubicación"
          />
        </div>
        <Field label="Al llegar al lugar de una tarea">
          {(props) => (
            <Select
              {...props}
              value={profile.autoCompleteOnArrival}
              onChange={(event) =>
                setProfile({ autoCompleteOnArrival: event.target.value as 'preguntar' | 'automatico' })
              }
            >
              <option value="preguntar">Preguntarme si ya la hice</option>
              <option value="automatico">Marcarla como hecha sola</option>
            </Select>
          )}
        </Field>
        <div className="flex flex-col gap-2">
          <p className="text-aux text-text">Recordatorios por lugar</p>
          {reminders.length === 0 ? (
            <p className="text-aux text-muted">
              Dilo al capturar: "recuérdame el pan cuando pase cerca de la panadería".
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {reminders.map((reminder) => {
                const place = places.find((item) => item.id === reminder.placeId)
                const located = typeof place?.lat === 'number'
                return (
                  <li key={reminder.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-col">
                      <span className="text-body text-text">{reminder.text}</span>
                      <span className="text-micro text-muted">
                        {TRIGGER_LABEL[reminder.trigger]} {place ? place.name : 'un lugar borrado'}
                        {place && !located ? ' · falta su ubicación' : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <Toggle
                        checked={reminder.active}
                        onChange={(next) => updateReminder(reminder.id, { active: next })}
                        label={`Recordatorio ${reminder.text}`}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        iconOnly
                        aria-label={`Borrar recordatorio ${reminder.text}`}
                        onClick={() => removeReminder(reminder.id)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </Button>
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </Card>
    </section>
  )
}

export function NotificationsSection() {
  const toast = useToast()
  const profile = useAppStore((state) => state.profile)
  const setProfile = useAppStore((state) => state.setProfile)
  const [busy, setBusy] = useState(false)
  const [pushOn, setPushOn] = useState(false)
  const canPush = pushAvailable()

  useEffect(() => {
    if (canPush) void hasPushSubscription().then(setPushOn)
  }, [canPush])

  const toggle = async (next: boolean) => {
    if (!next) {
      setProfile({ notificationsEnabled: false })
      return
    }
    setBusy(true)
    const granted = await requestNotificationPermission()
    setBusy(false)
    if (!granted) {
      toast({
        message:
          notificationPermission() === 'unsupported'
            ? 'Este navegador no muestra notificaciones.'
            : 'Sin permiso no puedo avisarte.',
        tone: 'warn',
      })
      return
    }
    setProfile({ notificationsEnabled: true })
  }

  const togglePush = async (next: boolean) => {
    setBusy(true)
    if (next) {
      const result = await subscribeToPush()
      setPushOn(result.ok)
      if (!result.ok) toast({ message: result.message, tone: 'warn' })
      else setProfile({ notificationsEnabled: true })
    } else {
      await unsubscribeFromPush()
      setPushOn(false)
    }
    setBusy(false)
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="notifications-title">
      <h3 id="notifications-title" className="text-subtitle text-text">
        Avisos
      </h3>
      <Card className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <p className="text-body text-text">Recordatorios y "sal ahora"</p>
            <p className="text-aux text-muted">
              {canPush ? 'Con la app abierta.' : 'Notificaciones: solo con la app abierta.'}
            </p>
          </div>
          <Toggle
            checked={Boolean(profile.notificationsEnabled)}
            busy={busy}
            onChange={(next) => void toggle(next)}
            label="Avisos"
          />
        </div>
        <Field label="Avisarme antes de cada tarea">
          {(props) => (
            <Select
              {...props}
              value={String(profile.reminderLeadMin ?? 10)}
              onChange={(event) => setProfile({ reminderLeadMin: Number(event.target.value) })}
            >
              {[5, 10, 15, 30, 60].map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} min antes
                </option>
              ))}
            </Select>
          )}
        </Field>
        {canPush && (
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-col">
              <p className="text-body text-text">Avisos con la app cerrada</p>
              <p className="text-aux text-muted">En iPhone, primero agrega la app a tu pantalla de inicio.</p>
            </div>
            <Toggle checked={pushOn} busy={busy} onChange={(next) => void togglePush(next)} label="Avisos con la app cerrada" />
          </div>
        )}
      </Card>
    </section>
  )
}
