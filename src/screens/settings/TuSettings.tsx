import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Moon, TriangleAlert } from 'lucide-react'
import { Button, Card, Chip, Field, Input, Select, Toggle, useToast } from '@/components/ui'
import { Segmented } from '@/components/ui/Segmented'
import { useAppStore, useVisibleTasks } from '@/store/useAppStore'
import { ScheduleSetupScreen } from '@/screens/ScheduleSetupScreen'
import { computeDayCapacity, sleepStatus, weekSaturation, type SleepLevel } from '@/lib/capacity'
import { usePlanContext } from '@/lib/usePlanContext'
import { CATEGORIES, type Category } from '@/lib/types'
import { addDays, dayKey, formatDuration, minutesToClock, startOfDay, toDate } from '@/lib/dates'
import { cn } from '@/lib/cn'
import { SettingsPage } from './SettingsShell'
import { VoiceSettingsCard } from '@/components/voice/VoiceSettingsCard'

/** "HH:MM" para un <input type="time"> (24:00 no existe: se muestra 23:59). */
export function toClock(minutes: number): string {
  return minutesToClock(Math.min(23 * 60 + 59, Math.max(0, minutes)))
}

export function fromClock(value: string): number | null {
  if (!/^\d{2}:\d{2}$/.test(value)) return null
  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}

const OCCUPATIONS = ['Estudiante', 'Trabajo de oficina', 'Impresión 3D', 'Turnos', 'Negocio propio', 'Otro']
const TIMEZONES = [
  ['America/Mexico_City', 'Centro (CDMX, Guadalajara, Monterrey)'],
  ['America/Cancun', 'Sureste (Quintana Roo)'],
  ['America/Chihuahua', 'Chihuahua'],
  ['America/Mazatlan', 'Pacífico (Sinaloa, Nayarit, BCS)'],
  ['America/Hermosillo', 'Sonora'],
  ['America/Tijuana', 'Noroeste (Baja California)'],
]

// ---------------------------------------------------------------------------
// Perfil
// ---------------------------------------------------------------------------

export function ProfileSettings() {
  const toast = useToast()
  const user = useAppStore((state) => state.user)
  const profile = useAppStore((state) => state.profile)
  const updateUser = useAppStore((state) => state.updateUser)
  const setProfile = useAppStore((state) => state.setProfile)
  const [name, setName] = useState(user.name)
  const [email, setEmail] = useState(user.email)
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({})
  const dirty = name !== user.name || email !== user.email
  const timezones = TIMEZONES.some(([id]) => id === profile.timezone)
    ? TIMEZONES
    : [[profile.timezone, profile.timezone], ...TIMEZONES]

  const save = () => {
    const next: typeof errors = {}
    if (name.trim().length === 0) next.name = 'Escribe tu nombre.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Escribe un correo válido.'
    setErrors(next)
    if (Object.keys(next).length > 0) return
    updateUser({ name, email })
    toast({ message: 'Perfil guardado' })
  }

  return (
    <SettingsPage title="Perfil" description="Mientras más me cuentes, mejor planeo.">
      <Card>
        <form
          noValidate
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <Field label="Nombre" error={errors.name}>
            {(props) => <Input {...props} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />}
          </Field>
          <Field label="Correo" error={errors.email}>
            {(props) => (
              <Input {...props} type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
            )}
          </Field>
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" variant="primary" disabled={!dirty}>
              Guardar nombre y correo
            </Button>
          </div>
        </form>
      </Card>

      <Card className="grid gap-4 sm:grid-cols-2">
        <Field label="Edad" hint="Para menores de 18, la ubicación viene apagada.">
          {(props) => (
            <Input
              {...props}
              type="number"
              inputMode="numeric"
              min={10}
              max={100}
              value={profile.age ?? ''}
              placeholder="Sin decir"
              onChange={(event) => {
                const value = Number(event.target.value)
                setProfile({ age: event.target.value && value >= 10 && value <= 100 ? value : undefined })
              }}
            />
          )}
        </Field>
        <Field label="Zona horaria">
          {(props) => (
            <Select {...props} value={profile.timezone} onChange={(event) => setProfile({ timezone: event.target.value })}>
              {timezones.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <fieldset className="flex flex-col gap-2 sm:col-span-2">
          <legend className="mb-2 text-aux text-muted">¿A qué te dedicas?</legend>
          <div className="flex flex-wrap gap-2">
            {OCCUPATIONS.map((item) => {
              const on = profile.occupation?.toLowerCase() === item.toLowerCase()
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setProfile({ occupation: on ? undefined : item })}
                  className={cn(
                    'min-h-[40px] rounded-full border px-3 text-aux transition-colors duration-150 ease-out',
                    on ? 'border-accent bg-accentDim text-text' : 'border-lineStrong text-muted hover:text-text',
                  )}
                >
                  {item}
                </button>
              )
            })}
          </div>
        </fieldset>
      </Card>
    </SettingsPage>
  )
}

// ---------------------------------------------------------------------------
// Sueño
// ---------------------------------------------------------------------------

const LEVEL_LABEL: Record<SleepLevel, string> = { bien: 'Bien', regular: 'Regular', mal: 'Mal' }

export function SleepSettings() {
  const toast = useToast()
  const profile = useAppStore((state) => state.profile)
  const setProfile = useAppStore((state) => state.setProfile)
  const sleepLogs = useAppStore((state) => state.sleepLogs)
  const logSleep = useAppStore((state) => state.logSleep)
  const availability = useAppStore((state) => state.availability)
  const tasks = useVisibleTasks()
  const { capacity: options } = usePlanContext()
  const today = useMemo(() => startOfDay(new Date()), [])
  const status = sleepStatus(sleepLogs, profile, new Date())
  const days = Array.from({ length: 7 }, (_, index) => computeDayCapacity(addDays(today, index), tasks, availability, options))
  const saturation = weekSaturation(days, status)
  const todayKey = dayKey(today)
  const lastNight = sleepLogs.find((log) => log.date === todayKey)
  const [hours, setHours] = useState(() => String(Math.floor((lastNight?.minutes ?? profile.sleepTargetMin) / 60)))
  const [minutes, setMinutes] = useState(() => String((lastNight?.minutes ?? profile.sleepTargetMin) % 60))

  const nights = Array.from({ length: 7 }, (_, index) => {
    const day = addDays(today, index - 6)
    const key = dayKey(day)
    return { day, minutes: sleepLogs.find((log) => log.date === key)?.minutes ?? null }
  })
  const maxBar = Math.max(profile.sleepTargetMin + 60, ...nights.map((night) => night.minutes ?? 0))

  return (
    <SettingsPage title="Sueño" description="Protejo ese tiempo: no pongo nada mientras duermes.">
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Moon size={18} className="text-accent" aria-hidden="true" />
          <p className="flex-1 text-body text-text">
            {status.days === 0
              ? 'Todavía no registras noches.'
              : `Duermes ${formatDuration(status.averageMin)} en promedio; tu meta es ${formatDuration(status.targetMin)}.`}
          </p>
          {status.days > 0 && (
            <Chip tone={status.level === 'bien' ? 'accent' : 'warn'}>Sueño: {LEVEL_LABEL[status.level]}</Chip>
          )}
          {saturation.saturated && (
            <Chip tone="warn">
              <TriangleAlert size={12} aria-hidden="true" />
              Sobresaturado
            </Chip>
          )}
        </div>
        {saturation.saturated && (
          <ul className="flex flex-col gap-1 text-aux text-muted">
            {saturation.reasons.map((reason) => (
              <li key={reason}>· {reason}</li>
            ))}
          </ul>
        )}
        <ol className="grid grid-cols-7 items-end gap-2" aria-label="Tus últimas 7 noches">
          {nights.map((night) => {
            const short = night.minutes !== null && night.minutes < profile.sleepTargetMin - 30
            return (
              <li key={dayKey(night.day)} className="flex flex-col items-center gap-1">
                <span className="flex h-24 w-full items-end justify-center rounded-[6px] bg-elevated">
                  <span
                    className={cn('w-3/5 rounded-t-[4px]', night.minutes === null ? 'bg-transparent' : short ? 'bg-warn' : 'bg-accent')}
                    style={{ height: `${((night.minutes ?? 0) / maxBar) * 100}%` }}
                    aria-hidden="true"
                  />
                </span>
                <span className="text-micro text-muted">
                  {toDate(night.day).toLocaleDateString('es-MX', { weekday: 'narrow' })}
                  <span className="sr-only">
                    : {night.minutes === null ? 'sin registro' : formatDuration(night.minutes)}
                  </span>
                </span>
              </li>
            )
          })}
        </ol>
      </Card>

      <Card className="flex flex-col gap-3">
        <p className="text-body text-text">¿Cuánto dormiste anoche?</p>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            const total = (Number(hours) || 0) * 60 + (Number(minutes) || 0)
            if (total <= 0 || total > 16 * 60) {
              toast({ message: 'Escribe entre 1 y 16 horas.', tone: 'warn' })
              return
            }
            logSleep(todayKey, total)
            toast({ message: `Guardé ${formatDuration(total)} de anoche` })
          }}
        >
          <Field label="Horas" className="w-24">
            {(props) => <Input {...props} type="number" min={0} max={16} value={hours} onChange={(event) => setHours(event.target.value)} />}
          </Field>
          <Field label="Minutos" className="w-24">
            {(props) => (
              <Input {...props} type="number" min={0} max={59} step={5} value={minutes} onChange={(event) => setMinutes(event.target.value)} />
            )}
          </Field>
          <Button type="submit" variant="primary">
            {lastNight ? 'Actualizar' : 'Guardar'}
          </Button>
        </form>
      </Card>

      <Card className="grid gap-4 sm:grid-cols-3">
        <Field label="Quiero dormir">
          {(props) => (
            <Select
              {...props}
              value={String(profile.sleepTargetMin)}
              onChange={(event) => setProfile({ sleepTargetMin: Number(event.target.value) })}
            >
              {Array.from({ length: 11 }, (_, index) => 300 + index * 30).map((value) => (
                <option key={value} value={value}>
                  {formatDuration(value)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Me duermo a las">
          {(props) => (
            <Input
              {...props}
              type="time"
              step={900}
              value={toClock(profile.bedtimeMin)}
              onChange={(event) => {
                const value = fromClock(event.target.value)
                if (value !== null) setProfile({ bedtimeMin: value })
              }}
            />
          )}
        </Field>
        <Field label="Me despierto a las">
          {(props) => (
            <Input
              {...props}
              type="time"
              step={900}
              value={toClock(profile.wakeMin)}
              onChange={(event) => {
                const value = fromClock(event.target.value)
                if (value !== null) setProfile({ wakeMin: value })
              }}
            />
          )}
        </Field>
      </Card>
    </SettingsPage>
  )
}

// ---------------------------------------------------------------------------
// Horario y preferencias
// ---------------------------------------------------------------------------

export function ScheduleSettings() {
  return (
    <SettingsPage title="Horario" description="Días, horas y bloques fijos. Con esto calculo cuánto te cabe.">
      <ScheduleSetupScreen embedded />
    </SettingsPage>
  )
}

const CATEGORY_TITLE: Record<Category, string> = {
  escuela: 'Escuela',
  trabajo: 'Trabajo',
  salud: 'Salud',
  personal: 'Personal',
  deporte: 'Deporte',
}

export function PreferencesSettings() {
  const profile = useAppStore((state) => state.profile)
  const setProfile = useAppStore((state) => state.setProfile)

  const setWindow = (category: Category, patch: { startMin?: number; endMin?: number } | null) => {
    const windows = { ...profile.preferredWindows }
    if (patch === null) delete windows[category]
    else windows[category] = { startMin: 9 * 60, endMin: 13 * 60, ...windows[category], ...patch }
    setProfile({ preferredWindows: windows })
  }

  return (
    <SettingsPage title="Preferencias" description="Son preferencias, no reglas: si no cabe, lo acomodo en otra hora.">
      <VoiceSettingsCard />
      <Card className="flex flex-col gap-4">
        <p className="text-body text-text">Horas favoritas por tipo de tarea</p>
        <ul className="flex flex-col gap-3">
          {CATEGORIES.map((category) => {
            const window = profile.preferredWindows[category]
            return (
              <li key={category} className="flex flex-wrap items-center gap-3">
                <span className="w-24 text-aux text-text">{CATEGORY_TITLE[category]}</span>
                <Toggle
                  checked={Boolean(window)}
                  onChange={(next) => setWindow(category, next ? {} : null)}
                  label={`Hora favorita para ${CATEGORY_TITLE[category]}`}
                />
                {window ? (
                  <span className="flex items-center gap-2">
                    <Input
                      aria-label={`${CATEGORY_TITLE[category]}: desde`}
                      type="time"
                      step={900}
                      className="w-32"
                      value={toClock(window.startMin)}
                      onChange={(event) => {
                        const value = fromClock(event.target.value)
                        if (value !== null) setWindow(category, { startMin: value })
                      }}
                    />
                    <span className="text-aux text-muted">a</span>
                    <Input
                      aria-label={`${CATEGORY_TITLE[category]}: hasta`}
                      type="time"
                      step={900}
                      className="w-32"
                      value={toClock(window.endMin)}
                      onChange={(event) => {
                        const value = fromClock(event.target.value)
                        if (value !== null) setWindow(category, { endMin: value })
                      }}
                    />
                  </span>
                ) : (
                  <span className="text-aux text-muted">Cualquier hora</span>
                )}
              </li>
            )
          })}
        </ul>
      </Card>

      <Card className="grid gap-4 sm:grid-cols-3">
        <Field label="Descanso entre tareas">
          {(props) => (
            <Select {...props} value={String(profile.breakMin)} onChange={(event) => setProfile({ breakMin: Number(event.target.value) })}>
              {[0, 5, 10, 15, 20, 30].map((value) => (
                <option key={value} value={value}>
                  {value === 0 ? 'Sin descanso' : `${value} min`}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Traslado si no hay mapa">
          {(props) => (
            <Select
              {...props}
              value={String(profile.travelBufferMin)}
              onChange={(event) => setProfile({ travelBufferMin: Number(event.target.value) })}
            >
              {[10, 15, 20, 25, 30, 45].map((value) => (
                <option key={value} value={value}>
                  {value} min
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Bloques de concentración">
          {(props) => (
            <Select
              {...props}
              value={String(profile.focusBlockMin ?? 0)}
              onChange={(event) => setProfile({ focusBlockMin: Number(event.target.value) || undefined })}
            >
              {[0, 25, 45, 60, 90, 120].map((value) => (
                <option key={value} value={value}>
                  {value === 0 ? 'Sin preferencia' : formatDuration(value)}
                </option>
              ))}
            </Select>
          )}
        </Field>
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
        <p className="text-micro text-muted">
          Necesita la <Link to="/ajustes/ubicacion" className="text-text underline underline-offset-4">ubicación</Link>{' '}
          activada.
        </p>
      </Card>
    </SettingsPage>
  )
}
