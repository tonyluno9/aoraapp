import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Download, LogIn, LogOut, RotateCcw, Trash2 } from 'lucide-react'
import { Button, Card, Chip, Field, Modal, Select, Toggle, buttonClasses, useToast } from '@/components/ui'
import { QuotaMeter, useQuota } from '@/components/ui/QuotaMeter'
import { useAppStore } from '@/store/useAppStore'
import { THEME_LABEL, resolveTheme, systemPrefersDark, type ThemePreference } from '@/lib/theme'
import { PALETTES, type Palette } from '@/lib/palettes'
import { AppIcon } from '@/components/brand/AppIcon'
import { notificationPermission, requestNotificationPermission } from '@/lib/notifications/local'
import { hasPushSubscription, pushAvailable, subscribeToPush, unsubscribeFromPush } from '@/lib/notifications/push'
import { useCloudSession } from '@/lib/cloud/useCloudSession'
import { linkIdentity, signOutCloud } from '@/lib/cloud/auth'
import { callFunction } from '@/lib/cloud/functions'
import { CLOUD_ENABLED } from '@/lib/cloud/mode'
import { PLAN_LIMITS, PRICES } from '@/lib/plans'
import { cn } from '@/lib/cn'
import { SettingsPage } from './SettingsShell'

// ---------------------------------------------------------------------------
// Notificaciones
// ---------------------------------------------------------------------------

const PERMISSION_TEXT: Record<string, string> = {
  granted: 'Permiso dado',
  denied: 'Bloqueadas en el navegador: actívalas en la configuración del sitio',
  default: 'Todavía no das permiso',
  unsupported: 'Este navegador no muestra notificaciones',
}

export function NotificationsSettings() {
  const toast = useToast()
  const profile = useAppStore((state) => state.profile)
  const setProfile = useAppStore((state) => state.setProfile)
  const [busy, setBusy] = useState(false)
  const [pushOn, setPushOn] = useState(false)
  const [permission, setPermission] = useState(() => notificationPermission())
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
    setPermission(notificationPermission())
    if (!granted) {
      toast({ message: PERMISSION_TEXT[notificationPermission()] ?? 'Sin permiso no puedo avisarte.', tone: 'warn' })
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
    <SettingsPage title="Notificaciones" description="Recordatorios, «sal ahora» y avisos al llegar.">
      <Card className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <p className="text-body text-text">Avisos con la app abierta</p>
            <p className={cn('text-aux', permission === 'denied' ? 'text-warn' : 'text-muted')}>{PERMISSION_TEXT[permission]}</p>
          </div>
          <Toggle checked={Boolean(profile.notificationsEnabled)} busy={busy} onChange={(next) => void toggle(next)} label="Avisos" />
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
      </Card>
      <Card className="flex items-center justify-between gap-3">
        <div className="flex flex-col">
          <p className="text-body text-text">Avisos con la app cerrada</p>
          <p className="text-aux text-muted">
            {canPush
              ? 'En iPhone, primero agrega la app a tu pantalla de inicio.'
              : CLOUD_ENABLED
                ? 'Este navegador no recibe avisos con la app cerrada.'
                : 'Disponible al iniciar sesión.'}
          </p>
        </div>
        <Toggle
          checked={pushOn}
          busy={busy}
          disabled={!canPush}
          onChange={(next) => void togglePush(next)}
          label="Avisos con la app cerrada"
        />
      </Card>
      <p className="text-aux text-muted">
        Mientras duermes solo suenan «sal ahora» y «máquina lista». Máximo 6 avisos no urgentes al día.
      </p>
    </SettingsPage>
  )
}

// ---------------------------------------------------------------------------
// Apariencia
// ---------------------------------------------------------------------------

export function AppearanceSettings() {
  const theme = useAppStore((state) => state.theme)
  const setTheme = useAppStore((state) => state.setTheme)
  const options: ThemePreference[] = ['sistema', 'oscuro', 'claro']

  return (
    <SettingsPage title="Apariencia" description="Por defecto sigo el modo de tu sistema.">
      <h2 className="text-aux font-medium text-muted">Modo</h2>
      <div role="radiogroup" aria-label="Tema" className="grid gap-3 sm:grid-cols-3">
        {options.map((option) => {
          const active = theme === option
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setTheme(option)}
              className={cn(
                'flex flex-col gap-3 rounded-card border p-3 text-left transition-colors duration-150 ease-out',
                active ? 'border-accent ring-1 ring-accent' : 'border-line hover:border-lineStrong',
              )}
            >
              <ThemePreview kind={option} />
              <span className="flex items-center justify-between">
                <span className="text-body text-text">{THEME_LABEL[option]}</span>
                {active && <Chip tone="accent">En uso</Chip>}
              </span>
            </button>
          )
        })}
      </div>
      <PaletteSection />
    </SettingsPage>
  )
}

/**
 * Estilos de color: presets cerrados (docs/09). Cada tarjeta se pinta con su propio estilo
 * (`data-palette` + `data-theme` del modo en uso), así la muestra es exactamente lo que verás.
 */
function PaletteSection() {
  const theme = useAppStore((state) => state.theme)
  const palette = useAppStore((state) => state.palette)
  const setPalette = useAppStore((state) => state.setPalette)
  const resolved = resolveTheme(theme, systemPrefersDark())
  const single = PALETTES.filter((item) => item.swatch.from === item.swatch.to)
  const blended = PALETTES.filter((item) => item.swatch.from !== item.swatch.to)

  const card = (item: Palette) => {
    const active = palette === item.id
    return (
      <button
        key={item.id}
        type="button"
        role="radio"
        aria-checked={active}
        onClick={() => setPalette(item.id)}
        data-theme={resolved}
        data-palette={item.id}
        className={cn(
          'flex items-center gap-3 rounded-card border bg-surface p-3 text-left transition-colors duration-150 ease-out',
          active ? 'border-accent ring-1 ring-accent' : 'border-line hover:border-lineStrong',
        )}
      >
        <AppIcon size={36} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-2">
            <span className="text-body text-text">{item.name}</span>
            {active && <Chip tone="accent">En uso</Chip>}
          </span>
          <span className="truncate text-aux text-muted">{item.description}</span>
        </span>
        <span aria-hidden="true" className="h-6 w-10 shrink-0 rounded-full bg-accent bg-accent-gradient" />
      </button>
    )
  }

  return (
    <div className="flex flex-col gap-3" role="radiogroup" aria-label="Estilo de color">
      <div className="flex flex-col gap-1 pt-4">
        <h2 className="text-aux font-medium text-muted">Estilo de color</h2>
        <p className="text-aux text-muted">Cambia los aros, el logo y los botones de un solo toque.</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">{single.map(card)}</div>
      <h3 className="pt-2 text-micro font-medium uppercase tracking-[0.12em] text-muted">Degradados</h3>
      <div className="grid gap-2 sm:grid-cols-2">{blended.map(card)}</div>
    </div>
  )
}

/** Miniatura con los tokens del tema forzados (data-theme en el contenedor). */
function ThemePreview({ kind }: { kind: ThemePreference }) {
  const panel = (theme: 'dark' | 'light') => (
    <div data-theme={theme} className="flex flex-1 flex-col gap-1.5 bg-ink p-2.5">
      <div className="flex items-center gap-1.5">
        <span className="h-4 w-4 rounded-full border-2 border-accent border-r-line" />
        <span className="h-1.5 w-10 rounded-full bg-text/80" />
      </div>
      <span className="h-6 rounded-[6px] border border-line bg-surface" />
      <span className="h-1.5 w-12 rounded-full bg-muted/60" />
    </div>
  )
  return (
    <div aria-hidden="true" className="flex h-24 overflow-hidden rounded-[10px] border border-line">
      {kind === 'sistema' ? (
        <>
          {panel('dark')}
          {panel('light')}
        </>
      ) : (
        panel(kind === 'oscuro' ? 'dark' : 'light')
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Plan y uso de IA
// ---------------------------------------------------------------------------

export function PlanSettings() {
  const plan = useAppStore((state) => state.user.plan)
  const frase = useQuota('frase')
  const limits = PLAN_LIMITS[plan]

  return (
    <SettingsPage title="Plan y uso de IA" description="Lo que la app entiende sola no gasta nada y es ilimitado.">
      <Card className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-subtitle text-text">Plan {plan === 'pro' ? 'Pro' : 'Gratis'}</p>
          {plan === 'gratis' && <Chip>Sin costo</Chip>}
        </div>
        {CLOUD_ENABLED ? (
          <div className="flex flex-col gap-3">
            <QuotaMeter bucket="frase" always />
            <QuotaMeter bucket="replan" always />
            <QuotaMeter bucket="maps" always />
            <p className="text-micro text-muted">
              Se renuevan: frases a medianoche (hora del centro de México), reorganizaciones{' '}
              {limits.replan.period === 'semana' ? 'el lunes' : 'cada día'} y traslados con Maps el día 1.
              {frase.known ? '' : ' Todavía no usas la IA en este periodo.'}
            </p>
          </div>
        ) : (
          <p className="text-aux text-muted">
            Estás en modo local: la app entiende tus frases con sus reglas, sin IA y sin límite. La IA se activa al
            configurar el servidor.
          </p>
        )}
      </Card>
      {plan === 'gratis' && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col">
            <p className="text-body text-text">Pro · ${PRICES.pro.mensual} al mes</p>
            <p className="text-aux text-muted">
              Más IA ({PLAN_LIMITS.pro.frase.limit} frases al día) y traslados con Maps. Estudiantes: ${PRICES.estudiante.mensual}.
            </p>
          </div>
          <Link to="/planes" className={buttonClasses({ variant: 'primary' })}>
            Ver planes
          </Link>
        </Card>
      )}
    </SettingsPage>
  )
}

// ---------------------------------------------------------------------------
// Cuenta
// ---------------------------------------------------------------------------

function downloadJson(data: unknown, name: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function AccountSettings() {
  const toast = useToast()
  const navigate = useNavigate()
  const cloud = useCloudSession()
  const user = useAppStore((state) => state.user)
  const signOut = useAppStore((state) => state.signOut)
  const resetDemo = useAppStore((state) => state.resetDemo)
  const [confirm, setConfirm] = useState<'reiniciar' | 'borrar' | null>(null)
  const [busy, setBusy] = useState(false)
  const signedIn = cloud.cloud && Boolean(cloud.session)

  const exportData = async () => {
    if (signedIn) {
      setBusy(true)
      const response = await callFunction<{ ok: true; data?: unknown }>('account', { body: { op: 'export' }, timeoutMs: 30000 })
      setBusy(false)
      if (!response.ok) {
        toast({ message: response.message_es, tone: 'warn' })
        return
      }
      downloadJson(response.data ?? {}, 'aoraa-mis-datos.json')
      return
    }
    const state = useAppStore.getState()
    downloadJson(
      {
        user: state.user,
        availability: state.availability,
        tasks: state.tasks,
        profile: state.profile,
        places: state.places,
        transport: state.transport,
        resources: state.resources,
        sleepLogs: state.sleepLogs,
        dayConstraints: state.dayConstraints,
        locationReminders: state.locationReminders,
      },
      'aoraa-mis-datos.json',
    )
  }

  const deleteAccount = async () => {
    setBusy(true)
    const response = await callFunction<{ ok: true }>('account', { body: { op: 'delete' }, timeoutMs: 30000 })
    setBusy(false)
    setConfirm(null)
    if (!response.ok) {
      toast({ message: response.message_es, tone: 'warn' })
      return
    }
    await signOutCloud()
    signOut()
    resetDemo()
    navigate('/entrar')
  }

  return (
    <SettingsPage title="Cuenta" description={signedIn ? (cloud.email ?? user.email) : 'Modo local: tus datos viven en este navegador.'}>
      {cloud.cloud && cloud.anonymous && (
        <Card className="flex flex-col gap-3">
          <div className="flex flex-col">
            <p className="text-body text-text">Guarda tu cuenta</p>
            <p className="text-aux text-muted">Estás con una sesión de prueba. Vincula Google o Apple para no perder tus datos.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void linkIdentity('google')}>
              Vincular Google
            </Button>
            <Button size="sm" onClick={() => void linkIdentity('apple')}>
              Vincular Apple
            </Button>
          </div>
        </Card>
      )}
      {cloud.cloud && !cloud.session && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col">
            <p className="text-body text-text">Inicia sesión</p>
            <p className="text-aux text-muted">Para sincronizar entre dispositivos y usar la IA.</p>
          </div>
          <Link to="/entrar" className={buttonClasses({ variant: 'primary', size: 'sm' })}>
            <LogIn size={14} aria-hidden="true" />
            Entrar
          </Link>
        </Card>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col">
          <p className="text-body text-text">Descargar mis datos</p>
          <p className="text-aux text-muted">Un archivo JSON con tus tareas, horario, lugares y preferencias.</p>
        </div>
        <Button size="sm" loading={busy && confirm === null} onClick={() => void exportData()}>
          <Download size={14} aria-hidden="true" />
          Descargar
        </Button>
      </Card>

      {!signedIn && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col">
            <p className="text-body text-text">Reiniciar la demostración</p>
            <p className="text-aux text-muted">Regresa los datos de ejemplo a su estado original.</p>
          </div>
          <Button size="sm" onClick={() => setConfirm('reiniciar')}>
            <RotateCcw size={14} aria-hidden="true" />
            Reiniciar
          </Button>
        </Card>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col">
          <p className="text-body text-text">Cerrar sesión</p>
          <p className="text-aux text-muted">{signedIn ? 'Tus datos quedan en tu cuenta.' : 'Vuelves a la pantalla de acceso.'}</p>
        </div>
        <Button
          size="sm"
          variant="danger"
          onClick={() => {
            if (cloud.cloud) void signOutCloud()
            signOut()
            navigate('/entrar')
          }}
        >
          <LogOut size={14} aria-hidden="true" />
          Salir
        </Button>
      </Card>

      {signedIn && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-danger/40">
          <div className="flex flex-col">
            <p className="text-body text-text">Borrar mi cuenta</p>
            <p className="text-aux text-muted">Se borran tu cuenta y todos tus datos del servidor. No se puede deshacer.</p>
          </div>
          <Button size="sm" variant="danger" onClick={() => setConfirm('borrar')}>
            <Trash2 size={14} aria-hidden="true" />
            Borrar cuenta
          </Button>
        </Card>
      )}

      <Modal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm === 'borrar' ? 'Borrar tu cuenta' : 'Reiniciar la demostración'}
        description={confirm === 'borrar' ? 'Se borra todo y no se puede recuperar.' : 'Se restauran las tareas de ejemplo.'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Cancelar
            </Button>
            {confirm === 'borrar' ? (
              <Button variant="danger" loading={busy} onClick={() => void deleteAccount()}>
                Borrar para siempre
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={() => {
                  resetDemo()
                  setConfirm(null)
                  toast({ message: 'Datos de ejemplo restaurados' })
                  navigate('/hoy')
                }}
              >
                Reiniciar
              </Button>
            )}
          </>
        }
      >
        <p className="text-body text-muted">
          {confirm === 'borrar'
            ? 'Tus tareas, lugares, conexiones e historial se eliminan del servidor.'
            : 'Se pierden las tareas que hayas creado o movido.'}
        </p>
      </Modal>
    </SettingsPage>
  )
}
