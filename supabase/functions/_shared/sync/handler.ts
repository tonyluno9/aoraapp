/**
 * Manejador común de las funciones sync-* (docs/03 §8):
 *   POST { integration_id?, mode: 'full'|'incremental', action?: 'resolve', link_id?, keep? }
 * Con el JWT de la persona: sus integraciones de ese proveedor ("Sincronizar ahora", máx. 1 por
 * minuto) o resolver un conflicto. Con CRON_SECRET (pg_cron, oauth-callback, webhooks):
 *   scope 'outbox' → solo las que tienen cambios en sync_queue;
 *   scope 'poll'   → solo las que no tienen webhook vivo (respaldo cada 15 min);
 *   integration_id → esa integración.
 * Respuesta: { ok, changes: { in, out, conflicts } }.
 */
import { type AuthedUser, userOrCron } from '../auth.ts'
import type { IntegrationProvider, SyncRequest, SyncResponse } from '../contracts.ts'
import { z } from '../deps.ts'
import { HttpError, MESSAGES, fail, handler, json, readJson } from '../errors.ts'
import { type IntegrationRow, type TokenRow, loadTokens, markError, markSynced } from '../integrations.ts'
import { errorInfo, log } from '../log.ts'
import { MAX_BODY_BYTES } from '../logic/budgets.ts'
import { ProviderError } from '../logic/http.ts'
import { supabaseAdmin } from '../supabaseAdmin.ts'
import { type SyncContext, type SyncCounts, buildContext, resolveConflict } from './engine.ts'

export interface SyncAdapter {
  provider: IntegrationProvider
  /** ¿Tiene un canal de webhook vivo? (si sí, el sondeo de cron se lo salta). */
  hasLiveWebhook?(tokens: TokenRow, now: Date): boolean
  /** Lee del proveedor (y renueva canales si hace falta). */
  pull(ctx: SyncContext, tokens: TokenRow, mode: 'full' | 'incremental'): Promise<void>
  /** Sube la cola de salida (solo proveedores de dos sentidos). */
  push?(ctx: SyncContext, tokens: TokenRow): Promise<void>
  /** Operaciones propias del proveedor (connect de Apple, list_databases de Notion). */
  extra?(req: Request, body: Record<string, unknown>, auth: AuthedUser | null): Promise<Response | null>
}

const Body = z.object({
  integration_id: z.string().uuid().optional(),
  mode: z.enum(['full', 'incremental']).default('incremental'),
  action: z.literal('resolve').optional(),
  link_id: z.string().uuid().optional(),
  keep: z.enum(['local', 'remote']).optional(),
  scope: z.enum(['poll', 'outbox', 'webhook']).optional(),
})

/** Sincroniza una integración: lectura, salida, estado y errores. */
export async function runIntegration(adapter: SyncAdapter, integration: IntegrationRow, mode: 'full' | 'incremental', onlyOutbox = false): Promise<SyncCounts> {
  const tokens = await loadTokens(integration.id)
  const ctx = await buildContext(integration)
  if (!tokens) {
    await markError(integration, new ProviderError('Sin tokens', 401, 'invalid_grant'))
    return ctx.counts
  }
  try {
    if (!onlyOutbox) await adapter.pull(ctx, tokens, mode)
    if (adapter.push) await adapter.push(ctx, tokens)
    await markSynced(integration.id)
  } catch (error) {
    if (error instanceof ProviderError && error.revoked) {
      // markRevoked ya lo hizo accessToken(); si vino de otra llamada, se marca aquí.
      await supabaseAdmin().from('integrations').update({ status: 'revocada', last_error: 'Vuelve a conectar esta cuenta.' }).eq('id', integration.id)
    } else {
      await markError(integration, error)
    }
  }
  return ctx.counts
}

function addCounts(total: SyncCounts, part: SyncCounts): void {
  total.in += part.in
  total.out += part.out
  total.conflicts += part.conflicts
}

export function serveSync(adapter: SyncAdapter): void {
  Deno.serve(
    handler(async (req) => {
      if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
      const auth = await userOrCron(req)
      const raw = await readJson<Record<string, unknown>>(req, MAX_BODY_BYTES)

      if (adapter.extra && typeof raw.op === 'string') {
        const handled = await adapter.extra(req, raw, auth)
        if (handled) return handled
      }

      const parsed = Body.safeParse(raw)
      if (!parsed.success) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
      const body = parsed.data as SyncRequest & { scope?: 'poll' | 'outbox' | 'webhook' }
      const admin = supabaseAdmin()
      const total: SyncCounts = { in: 0, out: 0, conflicts: 0 }

      if (body.action === 'resolve') {
        if (!auth || !body.link_id || !body.keep) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
        const done = await resolveConflict(auth.id, body.link_id, body.keep)
        if (!done) return fail(req, 404, 'not_found', MESSAGES.not_found)
        total.conflicts = 1
        // La versión local sube en la misma llamada.
        const { data: link } = await admin.from('external_links').select('integration_id').eq('id', body.link_id).maybeSingle()
        if (link) {
          const { data: integration } = await admin.from('integrations').select('*').eq('id', link.integration_id).eq('user_id', auth.id).maybeSingle()
          if (integration) addCounts(total, await runIntegration(adapter, integration as IntegrationRow, 'incremental', true))
        }
        return json(req, 200, { ok: true, changes: total } satisfies SyncResponse)
      }

      let query = admin.from('integrations').select('*').eq('provider', adapter.provider).in('status', ['conectada', 'error'])
      if (auth) query = query.eq('user_id', auth.id)
      if (body.integration_id) query = query.eq('id', body.integration_id)
      const { data: rows, error } = await query.limit(auth ? 5 : 200)
      if (error) throw new Error(`integrations: ${error.message}`)
      let integrations = (rows ?? []) as IntegrationRow[]
      const now = new Date()

      if (auth) {
        // "Sincronizar ahora": máximo una vez por minuto.
        const recent = integrations.find((i) => i.last_synced_at && now.getTime() - new Date(i.last_synced_at).getTime() < 60_000)
        if (recent && !body.integration_id) {
          return fail(req, 429, 'rate_limited', 'Ya sincronizamos hace un momento. Intenta en un minuto.', { retry_after_s: 60 })
        }
      } else if (!body.integration_id) {
        // Cron: respeta la espera tras errores.
        integrations = integrations.filter((i) => !i.next_retry_at || new Date(i.next_retry_at).getTime() <= now.getTime())
        if (body.scope === 'outbox') {
          const { data: queued } = await admin
            .from('sync_queue')
            .select('integration_id')
            .in('integration_id', integrations.map((i) => i.id))
            .lt('attempts', 8)
          const withQueue = new Set((queued ?? []).map((q) => q.integration_id as string))
          integrations = integrations.filter((i) => withQueue.has(i.id))
        } else if (body.scope === 'poll' && adapter.hasLiveWebhook) {
          const live = await Promise.all(
            integrations.map(async (i) => {
              const tokens = await loadTokens(i.id)
              return tokens && adapter.hasLiveWebhook!(tokens, now) ? i.id : null
            }),
          )
          const skip = new Set(live.filter(Boolean))
          integrations = integrations.filter((i) => !skip.has(i.id))
        }
      }

      for (const integration of integrations) {
        try {
          addCounts(total, await runIntegration(adapter, integration, body.mode, !auth && body.scope === 'outbox'))
        } catch (err) {
          log('error', 'sync_integration', { provider: adapter.provider, ...errorInfo(err) })
        }
      }
      return json(req, 200, { ok: true, changes: total } satisfies SyncResponse)
    }),
  )
}
