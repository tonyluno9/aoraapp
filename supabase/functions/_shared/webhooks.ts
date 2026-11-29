/**
 * Utilidades de webhooks: idempotencia (webhook_events) y sincronización en segundo plano.
 * Los webhooks solo disparan una lectura incremental; los datos siempre vienen del proveedor.
 */
import { background } from './edge.ts'
import type { IntegrationRow } from './integrations.ts'
import { supabaseAdmin } from './supabaseAdmin.ts'
import { type SyncAdapter, runIntegration } from './sync/handler.ts'

/** true si es la primera vez que vemos este evento. */
export async function firstTime(provider: string, eventId: string | null): Promise<boolean> {
  if (!eventId) return true
  const { error } = await supabaseAdmin().from('webhook_events').insert({ provider, event_id: eventId.slice(0, 300) })
  // 23505 = ya existía.
  return !error || error.code !== '23505'
}

/** Sincroniza en segundo plano las integraciones afectadas (sin repetir). */
export function syncLater(adapter: SyncAdapter, integrations: IntegrationRow[]): void {
  const seen = new Set<string>()
  for (const integration of integrations) {
    if (seen.has(integration.id) || integration.status === 'revocada') continue
    seen.add(integration.id)
    background(runIntegration(adapter, integration, 'incremental'))
  }
}

export function ok(status = 200): Response {
  return new Response('ok', { status, headers: { 'Content-Type': 'text/plain' } })
}
