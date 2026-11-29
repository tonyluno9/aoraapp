import type {
  IntegrationProvider,
  OAuthStartResponse,
  SyncRequest,
  SyncResponse,
} from '../../../supabase/functions/_shared/contracts.ts'
import { appUrl } from './mode'
import { callFunction } from './functions'
import { getSupabase } from './supabase'

/**
 * Conexiones reales (docs/05-integraciones.md): el navegador solo pide la URL de
 * consentimiento a `oauth-start`, manda a la persona ahí y, al volver, lee `?ok=` o
 * `?error=`. Los tokens nunca llegan al navegador.
 */

export interface ProviderInfo {
  id: IntegrationProvider
  name: string
  description: string
  kind: 'oauth' | 'ics' | 'caldav'
  /** Función de sincronización (`sync-google`, …). */
  syncFunction?: string
}

export const PROVIDERS: ProviderInfo[] = [
  { id: 'google_calendar', name: 'Google Calendar', description: 'Tus eventos como bloques fijos y tus tareas en un calendario "AORAA".', kind: 'oauth', syncFunction: 'sync-google' },
  { id: 'google_classroom', name: 'Google Classroom', description: 'Tus entregas con su fecha límite.', kind: 'oauth', syncFunction: 'sync-classroom' },
  { id: 'microsoft', name: 'Outlook / Microsoft 365', description: 'Calendario de Outlook y Microsoft To Do.', kind: 'oauth', syncFunction: 'sync-microsoft' },
  { id: 'notion', name: 'Notion', description: 'Una base de datos de Notion como lista de tareas.', kind: 'oauth', syncFunction: 'sync-notion' },
  { id: 'todoist', name: 'Todoist', description: 'Tus proyectos y tareas de Todoist.', kind: 'oauth', syncFunction: 'sync-todoist' },
  { id: 'apple_ics', name: 'Apple Calendar (suscripción)', description: 'Ve tu semana de AORAA en el Calendario de tu iPhone o Mac.', kind: 'ics' },
  { id: 'apple_caldav', name: 'Apple Calendar (iCloud)', description: 'En los dos sentidos, con una contraseña específica para apps.', kind: 'caldav', syncFunction: 'sync-apple' },
]

export function providerName(id: string): string {
  return PROVIDERS.find((provider) => provider.id === id)?.name ?? id
}

export interface IntegrationStatus {
  id: string
  provider: IntegrationProvider
  status: 'conectando' | 'conectada' | 'error' | 'revocada'
  accountLabel: string | null
  lastSyncedAt: string | null
  lastError: string | null
}

/** Las conexiones de la persona (tabla `integrations`, solo lectura con RLS). */
export async function listIntegrations(): Promise<IntegrationStatus[]> {
  const client = await getSupabase()
  if (!client) return []
  const { data, error } = await client
    .from('integrations')
    .select('id, provider, status, account_label, last_synced_at, last_error')
  if (error || !data) return []
  return data.map((row) => ({
    id: row.id as string,
    // La tabla separa microsoft_calendar / microsoft_todo; en la pantalla son una sola.
    provider: (String(row.provider).startsWith('microsoft') ? 'microsoft' : row.provider) as IntegrationProvider,
    status: row.status as IntegrationStatus['status'],
    accountLabel: (row.account_label as string | null) ?? null,
    lastSyncedAt: (row.last_synced_at as string | null) ?? null,
    lastError: (row.last_error as string | null) ?? null,
  }))
}

export type ActionResult = { ok: true; message?: string } | { ok: false; message: string }

/** Pide la URL de consentimiento y lleva a la persona ahí. */
export async function startOAuth(provider: IntegrationProvider): Promise<ActionResult> {
  const response = await callFunction<OAuthStartResponse>('oauth-start', {
    method: 'GET',
    query: { provider, redirect_to: appUrl('/conexiones') },
  })
  if (!response.ok) {
    return {
      ok: false,
      message: response.error === 'not_configured' ? 'Esta conexión todavía no está configurada.' : response.message_es,
    }
  }
  window.location.assign(response.url)
  return { ok: true }
}

/**
 * Formas que agregó el backend al contrato (`IcsFeedRequest/Response`, `AppleConnectRequest`).
 * Se repiten aquí con la misma forma para no depender de un cambio sin publicar.
 */
interface IcsFeedResponseShape {
  ok: true
  url: string | null
  webcal: string | null
}
type AppleConnectShape = { op: 'connect'; username: string; password: string }

/**
 * Enlace del calendario de suscripción: `POST ics {op: 'create'}` (o `'rotate'` para
 * cambiarlo). Devuelve el enlace webcal:// para Calendario de Apple. Solo se muestra una vez.
 */
export async function getIcsFeedUrl(rotate = false): Promise<ActionResult & { url?: string }> {
  const response = await callFunction<IcsFeedResponseShape>('ics', { body: { op: rotate ? 'rotate' : 'create' } })
  if (!response.ok) return { ok: false, message: response.message_es }
  const url = response.webcal ?? response.url
  return url ? { ok: true, url } : { ok: false, message: 'No pude crear el enlace del calendario.' }
}

/** CalDAV de iCloud: Apple ID y contraseña específica para apps (nunca la normal). */
export async function connectAppleCalDav(appleId: string, appPassword: string): Promise<ActionResult> {
  const email = appleId.trim()
  const password = appPassword.replace(/\s+/g, '')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: 'Escribe tu Apple ID (es un correo).' }
  if (!/^[a-z]{4}-?[a-z]{4}-?[a-z]{4}-?[a-z]{4}$/i.test(password)) {
    return { ok: false, message: 'La contraseña específica para apps tiene la forma xxxx-xxxx-xxxx-xxxx.' }
  }
  const body: AppleConnectShape = { op: 'connect', username: email, password }
  const response = await callFunction<{ ok: true }>('sync-apple', { body, timeoutMs: 30000 })
  if (!response.ok) return { ok: false, message: response.message_es }
  return { ok: true, message: 'Conecté iCloud. Traigo tus calendarios en un momento.' }
}

/** "Sincronizar ahora" (el servidor limita a 1 por minuto). */
export async function syncNow(provider: ProviderInfo, integrationId: string): Promise<ActionResult> {
  if (!provider.syncFunction) return { ok: false, message: 'Esta conexión se actualiza sola.' }
  const body: SyncRequest = { integration_id: integrationId, mode: 'incremental' }
  const response = await callFunction<SyncResponse>(provider.syncFunction, { body, timeoutMs: 30000 })
  if (!response.ok) return { ok: false, message: response.message_es }
  const { in: incoming, out, conflicts } = response.changes
  return {
    ok: true,
    message: `Listo: ${incoming} cambios traídos, ${out} enviados${conflicts > 0 ? `, ${conflicts} por revisar` : ''}.`,
  }
}

const RETURN_ERRORS: Record<string, string> = {
  access_denied: 'Cancelaste el permiso; no se conectó nada.',
  state: 'El enlace de conexión venció. Intenta otra vez.',
  not_configured: 'Esta conexión todavía no está configurada.',
  token: 'El servicio no entregó el permiso. Intenta otra vez.',
}

/** Mensaje para `?ok=<proveedor>` o `?error=<código>` al volver del consentimiento. */
export function returnMessage(params: URLSearchParams): { tone: 'neutral' | 'warn'; message: string } | null {
  const ok = params.get('ok')
  if (ok) return { tone: 'neutral', message: `${providerName(ok)} conectado. Traigo tus datos en un momento.` }
  const error = params.get('error')
  if (error) {
    const provider = params.get('provider')
    const prefix = provider ? `${providerName(provider)}: ` : ''
    return { tone: 'warn', message: `${prefix}${RETURN_ERRORS[error] ?? 'No se pudo conectar. Intenta otra vez.'}` }
  }
  return null
}
