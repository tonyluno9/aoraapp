import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Screen } from '@/components/layout/Screen'
import { Button, Card, Chip, Field, Input, Toggle, useToast } from '@/components/ui'
import { IntegrationIcon } from '@/integrations/icons'
import { useAppStore } from '@/store/useAppStore'
import type { IntegrationId } from '@/lib/types'
import { useSkeleton } from '@/lib/useSkeleton'
import { Skeleton } from '@/components/ui'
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

/** Ícono más parecido de los que ya existen para cada proveedor real. */
const ICON_OF: Record<string, IntegrationId> = {
  google_calendar: 'google',
  google_classroom: 'google',
  microsoft: 'teams',
  notion: 'notion',
  todoist: 'todoist',
  apple_ics: 'apple',
  apple_caldav: 'apple',
}

const STATUS_LABEL: Record<IntegrationStatus['status'], string> = {
  conectando: 'conectando…',
  conectada: 'conectado',
  error: 'con error',
  revocada: 'sin permiso',
}

export function ConnectionsScreen() {
  const loading = useSkeleton()
  const toast = useToast()
  const integrations = useAppStore((state) => state.integrations)
  const setIntegration = useAppStore((state) => state.setIntegration)
  const tasks = useAppStore((state) => state.tasks)
  const [busy, setBusy] = useState<IntegrationId | null>(null)
  const cloud = useCloudSession()
  const [params, setParams] = useSearchParams()

  // Al volver del consentimiento: ?ok=<proveedor> o ?error=<código>.
  useEffect(() => {
    const result = returnMessage(params)
    if (!result) return
    toast({ message: result.message, tone: result.tone })
    setParams({}, { replace: true })
  }, [params, setParams, toast])

  const toggle = (id: IntegrationId, next: boolean) => {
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
    }, 800)
  }

  const available = integrations.filter((item) => item.available)
  const soon = integrations.filter((item) => !item.available)

  return (
    <Screen>
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h2 className="text-title font-medium text-text">Conexiones</h2>
          <p className="text-aux text-muted">
            Lo que traes de otras apps se respeta al acomodar tu semana.
          </p>
        </header>

        <RealConnections signedIn={Boolean(cloud.session)} cloud={cloud.cloud} anonymous={cloud.anonymous} />

        {loading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : (
          <section className="flex flex-col gap-3" aria-labelledby="demo-connections">
            <h3 id="demo-connections" className="text-subtitle text-text">
              {cloud.cloud ? 'Calendarios de ejemplo' : 'Calendarios de la demostración'}
            </h3>
            {available.map((integration) => {
              const count = tasks.filter((task) => task.externalOrigin === integration.id).length
              return (
                <Card key={integration.id} className="flex items-center gap-4">
                  <IntegrationIcon id={integration.id} />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-body text-text">{integration.name}</p>
                      {integration.connected ? (
                        <Chip tone="accent">conectado</Chip>
                      ) : (
                        <Chip>sin conectar</Chip>
                      )}
                    </div>
                    <p className="text-aux text-muted">{integration.description}</p>
                    {count > 0 && (
                      <p className="text-micro text-muted">
                        {integration.connected
                          ? `${count} ${count === 1 ? 'evento' : 'eventos'} en tu calendario`
                          : `${count} ${count === 1 ? 'evento oculto' : 'eventos ocultos'} hasta que lo vuelvas a conectar`}
                      </p>
                    )}
                  </div>
                  <Toggle
                    checked={integration.connected}
                    busy={busy === integration.id}
                    onChange={(next) => toggle(integration.id, next)}
                    label={integration.name}
                  />
                </Card>
              )
            })}
          </section>
        )}

        <section className="flex flex-col gap-3">
          <h3 className="text-subtitle text-text">Próximamente</h3>
          <div className="flex flex-col gap-3">
            {soon.map((integration) => (
              <Card
                key={integration.id}
                className="flex items-center gap-4 border-dashed bg-transparent"
              >
                <IntegrationIcon id={integration.id} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="text-body text-text">{integration.name}</p>
                  <p className="text-aux text-muted">{integration.description}</p>
                </div>
                <Chip>próximamente</Chip>
              </Card>
            ))}
          </div>
        </section>
      </div>
    </Screen>
  )
}

/** Conexiones reales (modo nube con sesión). En modo local, "Disponible al iniciar sesión". */
function RealConnections({ cloud, signedIn, anonymous }: { cloud: boolean; signedIn: boolean; anonymous: boolean }) {
  const toast = useToast()
  const [statuses, setStatuses] = useState<IntegrationStatus[]>([])
  const [working, setWorking] = useState<string | null>(null)
  const [caldavOpen, setCaldavOpen] = useState(false)
  const [appleId, setAppleId] = useState('')
  const [appPassword, setAppPassword] = useState('')
  const [feedUrl, setFeedUrl] = useState<string | null>(null)
  const ready = cloud && signedIn && !anonymous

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

  const hint = !cloud
    ? 'Disponible al iniciar sesión'
    : !signedIn
      ? 'Inicia sesión para conectar'
      : anonymous
        ? 'Crea tu cuenta para conectar'
        : null

  return (
    <section className="flex flex-col gap-3" aria-labelledby="real-connections">
      <div className="flex flex-col gap-1">
        <h3 id="real-connections" className="text-subtitle text-text">
          Tus apps
        </h3>
        {hint && <p className="text-aux text-muted">{hint}: tus calendarios y listas se conectan con tu cuenta.</p>}
      </div>
      {PROVIDERS.map((provider) => {
        const status = statuses.find((item) => item.provider === provider.id)
        const connected = status?.status === 'conectada'
        return (
          <Card key={provider.id} className="flex flex-col gap-3">
            <div className="flex items-center gap-4">
              <IntegrationIcon id={ICON_OF[provider.id] ?? 'google'} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-body text-text">{provider.name}</p>
                  {status && (
                    <Chip tone={connected ? 'accent' : status.status === 'error' || status.status === 'revocada' ? 'warn' : 'neutral'}>
                      {STATUS_LABEL[status.status]}
                    </Chip>
                  )}
                </div>
                <p className="text-aux text-muted">{provider.description}</p>
                {status?.lastSyncedAt && (
                  <p className="text-micro text-muted">
                    {status.accountLabel ? `${status.accountLabel} · ` : ''}Última sincronización{' '}
                    {formatRelativeDay(status.lastSyncedAt)} a las {formatTime(status.lastSyncedAt)}
                  </p>
                )}
                {status?.lastError && <p className="text-micro text-warn">{status.lastError}</p>}
              </div>
              {hint ? (
                <Chip>{hint}</Chip>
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
                  Usa una contraseña específica para apps de appleid.apple.com (Inicio de sesión y seguridad), nunca tu
                  contraseña normal. Se guarda cifrada y la puedes revocar cuando quieras.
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
        )
      })}
    </section>
  )
}
