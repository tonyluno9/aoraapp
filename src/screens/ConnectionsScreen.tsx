import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Screen } from '@/components/layout/Screen'
import { Button, Card, Chip, Field, Input, Skeleton, Toggle, useToast } from '@/components/ui'
import { IntegrationIcon, type GlyphId } from '@/integrations/icons'
import { useAppStore } from '@/store/useAppStore'
import type { IntegrationId } from '@/lib/types'
import { useSkeleton } from '@/lib/useSkeleton'
import { useCloudSession } from '@/lib/cloud/useCloudSession'
import {
  PROVIDERS,
  connectAppleCalDav,
  getIcsFeedUrl,
  listIntegrations,
  returnMessage,
  startOAuth,
  syncNow,
  type IntegrationStatus,
  type ProviderInfo,
} from '@/lib/cloud/integrations'
import { formatRelativeDay, formatTime } from '@/lib/dates'

const STATUS_LABEL: Record<IntegrationStatus['status'], string> = {
  conectando: 'conectando…',
  conectada: 'conectado',
  error: 'con error',
  revocada: 'sin permiso',
}

/** Calendarios · Escuela · Tareas (docs/05). Cada proveedor aparece una sola vez. */
const GROUPS: Array<{ title: string; hint: string; ids: ProviderInfo['id'][] }> = [
  {
    title: 'Calendarios',
    hint: 'Tus eventos se vuelven bloques fijos y la app planea alrededor.',
    ids: ['google_calendar', 'microsoft', 'apple_caldav', 'apple_ics'],
  },
  { title: 'Escuela', hint: 'Tus entregas llegan con su fecha límite.', ids: ['google_classroom'] },
  { title: 'Tareas', hint: 'Tus listas llegan como pendientes por acomodar.', ids: ['todoist', 'notion'] },
]

/** Lo que todavía no se conecta. */
const SOON: Array<{ id: GlyphId; name: string; description: string }> = [
  { id: 'google_tasks', name: 'Google Tasks', description: 'Tus listas de Google como pendientes.' },
  { id: 'slack', name: 'Slack', description: 'Capturar una tarea desde un mensaje.' },
]

/** En modo local, la demostración simula estos tres con datos de ejemplo. */
const DEMO_OF: Partial<Record<ProviderInfo['id'], IntegrationId>> = {
  google_calendar: 'google',
  apple_caldav: 'apple',
  notion: 'notion',
}

export function ConnectionsScreen() {
  const loading = useSkeleton()
  const toast = useToast()
  const integrations = useAppStore((state) => state.integrations)
  const setIntegration = useAppStore((state) => state.setIntegration)
  const tasks = useAppStore((state) => state.tasks)
  const cloud = useCloudSession()
  const [params, setParams] = useSearchParams()
  const [busy, setBusy] = useState<IntegrationId | null>(null)
  const [statuses, setStatuses] = useState<IntegrationStatus[]>([])
  const [working, setWorking] = useState<string | null>(null)
  const [caldavOpen, setCaldavOpen] = useState(false)
  const [appleId, setAppleId] = useState('')
  const [appPassword, setAppPassword] = useState('')
  const [feedUrl, setFeedUrl] = useState<string | null>(null)
  const ready = cloud.cloud && Boolean(cloud.session) && !cloud.anonymous

  // Al volver del consentimiento: ?ok=<proveedor> o ?error=<código>.
  useEffect(() => {
    const result = returnMessage(params)
    if (!result) return
    toast({ message: result.message, tone: result.tone })
    setParams({}, { replace: true })
  }, [params, setParams, toast])

  const refresh = useCallback(() => {
    if (ready) void listIntegrations().then(setStatuses)
  }, [ready])
  useEffect(() => refresh(), [refresh])

  const run = async (id: string, action: () => Promise<{ ok: boolean; message?: string }>) => {
    setWorking(id)
    const result = await action()
    setWorking(null)
    if (result.message) toast({ message: result.message, tone: result.ok ? 'neutral' : 'warn' })
    refresh()
  }

  const connect = (provider: ProviderInfo) => {
    if (provider.kind === 'oauth') return run(provider.id, () => startOAuth(provider.id))
    if (provider.kind === 'caldav') {
      setCaldavOpen((value) => !value)
      return
    }
    return run(provider.id, async () => {
      const result = await getIcsFeedUrl()
      if (!result.ok || !result.url) return result
      setFeedUrl(result.url)
      const copied = await navigator.clipboard?.writeText(result.url).then(
        () => true,
        () => false,
      )
      return { ok: true, message: copied ? 'Copié el enlace del calendario.' : 'Copia el enlace del calendario.' }
    })
  }

  /** Demostración local: prender o apagar los eventos de ejemplo de ese calendario. */
  const toggleDemo = (id: IntegrationId, next: boolean) => {
    setBusy(id)
    window.setTimeout(() => {
      setIntegration(id, next)
      setBusy(null)
      const name = integrations.find((item) => item.id === id)?.name ?? 'La app'
      const count = tasks.filter((task) => task.externalOrigin === id).length
      toast({
        message: next
          ? `${name} conectado${count > 0 ? `: regresan ${count} eventos` : ''}`
          : `${name} desconectado${count > 0 ? `: se ocultan ${count} eventos` : ''}`,
      })
    }, 600)
  }

  const hint = !cloud.cloud
    ? 'Disponible al iniciar sesión'
    : !cloud.session
      ? 'Inicia sesión para conectar'
      : cloud.anonymous
        ? 'Crea tu cuenta para conectar'
        : null
  const connectedCount = ready
    ? statuses.filter((item) => item.status === 'conectada').length
    : integrations.filter((item) => item.connected && item.available).length

  return (
    <Screen>
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h2 className="text-title font-medium text-text">Conexiones</h2>
          <p className="text-aux text-muted">Lo que traes de otras apps se respeta al acomodar tu semana. Conectar es gratis.</p>
        </header>

        {!cloud.cloud && (
          <p className="rounded-card border border-dashed border-lineStrong px-4 py-3 text-aux text-muted">
            Modo demostración: Google, iCloud y Notion usan eventos de ejemplo. Las conexiones reales se activan al iniciar
            sesión.
          </p>
        )}
        {connectedCount === 0 && cloud.cloud && (
          <Card className="flex flex-col gap-1">
            <p className="text-body text-text">Trae tus calendarios</p>
            <p className="text-aux text-muted">Tus eventos se vuelven bloques fijos y la app planea alrededor.</p>
          </Card>
        )}

        {loading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : (
          GROUPS.map((group) => (
            <section key={group.title} aria-labelledby={`grupo-${group.title}`} className="flex flex-col gap-3">
              <div className="flex flex-col">
                <h3 id={`grupo-${group.title}`} className="text-body font-medium text-text">
                  {group.title}
                </h3>
                <p className="text-aux text-muted">{group.hint}</p>
              </div>
              <ul className="flex flex-col gap-3">
                {group.ids.map((id) => {
                  const provider = PROVIDERS.find((item) => item.id === id)
                  if (!provider) return null
                  const status = statuses.find((item) => item.provider === provider.id)
                  const connected = status?.status === 'conectada'
                  const demoId = !ready ? DEMO_OF[provider.id] : undefined
                  const demo = demoId ? integrations.find((item) => item.id === demoId) : undefined
                  const demoCount = demoId ? tasks.filter((task) => task.externalOrigin === demoId).length : 0
                  return (
                    <li key={provider.id}>
                      <Card className="flex flex-col gap-3">
                        <div className="flex items-center gap-4">
                          <IntegrationIcon id={provider.id} size={40} />
                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-body text-text">{provider.name}</p>
                              {status && (
                                <Chip
                                  tone={
                                    connected ? 'accent' : status.status === 'error' || status.status === 'revocada' ? 'warn' : 'neutral'
                                  }
                                >
                                  {STATUS_LABEL[status.status]}
                                </Chip>
                              )}
                              {demo && <Chip tone={demo.connected ? 'accent' : 'neutral'}>{demo.connected ? 'ejemplo activo' : 'ejemplo'}</Chip>}
                            </div>
                            <p className="text-aux text-muted">{provider.description}</p>
                            {status?.lastSyncedAt && (
                              <p className="text-micro text-muted">
                                {status.accountLabel ? `${status.accountLabel} · ` : ''}Última sincronización{' '}
                                {formatRelativeDay(status.lastSyncedAt)} a las {formatTime(status.lastSyncedAt)}
                              </p>
                            )}
                            {demo && demoCount > 0 && (
                              <p className="text-micro text-muted">
                                {demo.connected
                                  ? `${demoCount} ${demoCount === 1 ? 'evento' : 'eventos'} de ejemplo en tu semana`
                                  : `${demoCount} ${demoCount === 1 ? 'evento oculto' : 'eventos ocultos'}`}
                              </p>
                            )}
                            {status?.lastError && <p className="text-micro text-warn">{status.lastError}</p>}
                          </div>
                          {demo ? (
                            <Toggle
                              checked={demo.connected}
                              busy={busy === demo.id}
                              onChange={(next) => toggleDemo(demo.id, next)}
                              label={`${provider.name} (ejemplo)`}
                            />
                          ) : hint ? (
                            <span className="hidden text-micro text-muted sm:inline">{hint}</span>
                          ) : connected && status && provider.syncFunction ? (
                            <Button size="sm" loading={working === provider.id} onClick={() => run(provider.id, () => syncNow(provider, status.id))}>
                              Sincronizar
                            </Button>
                          ) : (
                            <Button size="sm" variant="primary" loading={working === provider.id} onClick={() => void connect(provider)}>
                              {provider.kind === 'ics' ? 'Copiar enlace' : 'Conectar'}
                            </Button>
                          )}
                        </div>
                        {hint && !demo && <p className="text-micro text-muted sm:hidden">{hint}</p>}

                        {provider.kind === 'ics' && feedUrl && (
                          <p className="break-all text-micro text-muted">
                            Suscríbete en Calendario → Archivo → Nueva suscripción: <span className="text-text">{feedUrl}</span>
                          </p>
                        )}

                        {provider.kind === 'caldav' && caldavOpen && !hint && (
                          <form
                            className="flex flex-col gap-3"
                            onSubmit={(event) => {
                              event.preventDefault()
                              void run(provider.id, async () => {
                                const result = await connectAppleCalDav(appleId, appPassword)
                                if (result.ok) {
                                  setAppPassword('')
                                  setCaldavOpen(false)
                                }
                                return result
                              })
                            }}
                          >
                            <p className="text-aux text-muted">
                              Usa una contraseña específica para apps de appleid.apple.com (Inicio de sesión y seguridad), nunca
                              tu contraseña normal. Se guarda cifrada y la puedes revocar cuando quieras.
                            </p>
                            <Field label="Apple ID">
                              {(props) => (
                                <Input {...props} type="email" autoComplete="username" value={appleId} onChange={(event) => setAppleId(event.target.value)} />
                              )}
                            </Field>
                            <Field label="Contraseña específica para apps" hint="Tiene la forma xxxx-xxxx-xxxx-xxxx.">
                              {(props) => (
                                <Input
                                  {...props}
                                  type="password"
                                  autoComplete="off"
                                  value={appPassword}
                                  onChange={(event) => setAppPassword(event.target.value)}
                                />
                              )}
                            </Field>
                            <div className="flex justify-end gap-2">
                              <Button variant="ghost" onClick={() => setCaldavOpen(false)}>
                                Cancelar
                              </Button>
                              <Button type="submit" variant="primary" loading={working === provider.id}>
                                Conectar iCloud
                              </Button>
                            </div>
                          </form>
                        )}
                      </Card>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))
        )}

        <section aria-labelledby="proximamente" className="flex flex-col gap-3">
          <h3 id="proximamente" className="text-body font-medium text-text">
            Próximamente
          </h3>
          <ul className="grid gap-3 sm:grid-cols-2">
            {SOON.map((item) => (
              <li key={item.id}>
                <Card className="flex h-full items-center gap-4 border-dashed bg-transparent shadow-none">
                  <IntegrationIcon id={item.id} size={40} className="text-muted" />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <p className="text-body text-text">{item.name}</p>
                    <p className="text-aux text-muted">{item.description}</p>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Screen>
  )
}
