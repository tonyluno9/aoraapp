/**
 * Apple Calendar (docs/05 §6):
 *  - CalDAV con contraseña específica para apps (dos sentidos). El Apple ID y la contraseña se
 *    guardan cifrados como JSON en access_token_enc; nunca se registran.
 *  - Calendario público de iCloud (webcal://…/published/…): solo lectura, cada 30 min.
 * Extra: { op: 'connect', username, password } y { op: 'connect_public', url } con el JWT.
 */
import type { AppleConnectRequest, SyncResponse } from '../../contracts.ts'
import { openFromDb } from '../../crypto.ts'
import { z } from '../../deps.ts'
import { HttpError, MESSAGES, fail, json } from '../../errors.ts'
import { type IntegrationRow, type TokenRow, httpFetch, saveSyncState, saveTokens } from '../../integrations.ts'
import { errorInfo, log } from '../../log.ts'
import { ProviderError } from '../../logic/http.ts'
import type { ExternalItem } from '../../logic/sync.ts'
import { type CalDavCredentials, deleteEvent, discoverCalendars, icsToItems, makeCalendar, multiget, putEvent, syncCollection, taskToIcs } from '../../providers/caldav.ts'
import { fetchPublicCalendar, normalizePublicCalendarUrl } from '../../providers/ics.ts'
import { supabaseAdmin } from '../../supabaseAdmin.ts'
import { applyIncoming, processOutbox } from '../engine.ts'
import { type SyncAdapter, runIntegration } from '../handler.ts'

interface AppleState {
  calendars?: Array<{ url: string; name: string; sync_token: string | null }>
  aoraa_calendar_url?: string
  public_polled_at?: string
}

async function credentials(integration: IntegrationRow, tokens: TokenRow): Promise<CalDavCredentials | null> {
  const opened = await openFromDb(tokens.access_token_enc, integration.id)
  if (!opened) return null
  const parsed = JSON.parse(opened.plain) as CalDavCredentials
  return parsed.username && parsed.password ? parsed : null
}

const ConnectSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('connect'), username: z.string().email().max(254), password: z.string().min(8).max(64) }),
  z.object({ op: z.literal('connect_public'), url: z.string().max(2000) }),
])

async function pullPublic(integration: IntegrationRow, timeZone: string, state: AppleState, now: Date, apply: (items: ExternalItem[]) => Promise<void>) {
  const url = typeof integration.settings?.public_url === 'string' ? normalizePublicCalendarUrl(integration.settings.public_url) : null
  if (!url) return
  if (state.public_polled_at && now.getTime() - new Date(state.public_polled_at).getTime() < 30 * 60_000) return
  const items = await fetchPublicCalendar(httpFetch, url, timeZone)
  // Lo que ya no aparece en el feed se borró.
  const { data: links } = await supabaseAdmin().from('external_links').select('external_id').eq('integration_id', integration.id).eq('external_parent_id', 'public')
  const present = new Set(items.map((item) => item.external_id))
  const gone = (links ?? []).map((l) => l.external_id as string).filter((id) => !present.has(id))
  await apply([
    ...items.map((item) => ({ ...item, external_parent_id: 'public' })),
    ...gone.map((external_id) => ({ external_id, deleted: true })),
  ])
  state.public_polled_at = now.toISOString()
}

export const appleAdapter: SyncAdapter = {
  provider: 'apple_caldav',

  async pull(ctx, tokens, mode) {
    const state = { ...(tokens.sync_state as AppleState) }
    await pullPublic(ctx.integration, ctx.timeZone, state, ctx.now, (items) => applyIncoming(ctx, items, 'entrada'))

    const creds = tokens.access_token_enc ? await credentials(ctx.integration, tokens) : null
    if (creds) {
      if (!state.calendars || state.calendars.length === 0) {
        const found = await discoverCalendars(httpFetch, creds)
        state.calendars = found
          .filter((calendar) => calendar.url !== state.aoraa_calendar_url && !['AORA', 'AORAA'].includes(calendar.name ?? ''))
          .slice(0, 10)
          .map((calendar) => ({ url: calendar.url, name: calendar.name, sync_token: null }))
      }
      const all = [...state.calendars]
      if (state.aoraa_calendar_url) all.push({ url: state.aoraa_calendar_url, name: 'AORA', sync_token: (state as Record<string, unknown>).aoraa_sync_token as string | null ?? null })
      for (const calendar of all) {
        const isAoraa = calendar.url === state.aoraa_calendar_url
        let changes
        try {
          changes = await syncCollection(httpFetch, creds, calendar.url, mode === 'incremental' ? calendar.sync_token : null)
        } catch (error) {
          if (error instanceof ProviderError && error.syncTokenExpired) changes = await syncCollection(httpFetch, creds, calendar.url, null)
          else throw error
        }
        const fetched = await multiget(httpFetch, creds, calendar.url, changes.changed.slice(0, 200).map((c) => c.url))
        const items: ExternalItem[] = [
          ...fetched.flatMap((entry) => icsToItems(entry.ics, entry.url, entry.etag, { timeZone: ctx.timeZone, aoraaCalendar: isAoraa }).slice(0, 1)),
          ...changes.removed.map((url) => ({ external_id: url, deleted: true })),
        ]
        await applyIncoming(ctx, isAoraa ? items.filter((item) => item.deleted || item.aoraa_task_id) : items, isAoraa ? 'ambos' : 'entrada')
        if (isAoraa) (state as Record<string, unknown>).aoraa_sync_token = changes.syncToken
        else calendar.sync_token = changes.syncToken
      }
    }
    await saveSyncState(ctx.integration.id, { sync_state: state as Record<string, unknown> })
    tokens.sync_state = state as Record<string, unknown>
  },

  async push(ctx, tokens) {
    if (!tokens.access_token_enc) return
    const creds = await credentials(ctx.integration, tokens)
    if (!creds) return
    const state = { ...(tokens.sync_state as AppleState) }
    const calendarUrl = async () => {
      if (!state.aoraa_calendar_url) {
        const sibling = state.calendars?.[0]?.url
        if (!sibling) throw new ProviderError('Sin calendarios de Apple', 404, 'no_calendar')
        state.aoraa_calendar_url = await makeCalendar(httpFetch, creds, sibling, 'AORA')
        await saveSyncState(ctx.integration.id, { sync_state: state as Record<string, unknown> })
      }
      return state.aoraa_calendar_url
    }
    await processOutbox(ctx, {
      accepts: (task) => task.scheduled_at !== null && task.completed_at === null,
      async upsert(task, link) {
        const url = link?.external_id ?? `${(await calendarUrl()).replace(/\/?$/, '/')}${task.id}.ics`
        const etag = await putEvent(httpFetch, creds, url, taskToIcs({ ...task, scheduled_at: task.scheduled_at! }, ctx.timeZone), link?.etag ?? null)
        return { external_id: url, etag }
      },
      async remove(externalId, link) {
        await deleteEvent(httpFetch, creds, externalId, link?.etag ?? null)
      },
    })
  },

  async extra(req, body, auth) {
    if (body.op !== 'connect' && body.op !== 'connect_public') return null
    if (!auth) throw new HttpError(401, 'unauthenticated', MESSAGES.unauthenticated)
    if (auth.isAnonymous) return fail(req, 403, 'permanent_account_required', MESSAGES.permanent_account)
    const parsed = ConnectSchema.safeParse(body)
    if (!parsed.success) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
    const request = parsed.data as AppleConnectRequest
    const admin = supabaseAdmin()

    const settings: Record<string, unknown> = {}
    if (request.op === 'connect_public') {
      const url = normalizePublicCalendarUrl(request.url)
      if (!url) return fail(req, 400, 'bad_request', 'Pega el enlace público de tu calendario de iCloud (webcal://…/published/…).')
      settings.public_url = url
    } else {
      try {
        await discoverCalendars(httpFetch, { username: request.username, password: request.password })
      } catch (error) {
        log('warn', 'caldav_connect', errorInfo(error))
        return fail(req, 400, 'apple_credentials', 'Apple no aceptó el acceso. Revisa tu Apple ID y usa una contraseña específica para apps.')
      }
    }

    const { data: existing } = await admin.from('integrations').select('settings').eq('user_id', auth.id).eq('provider', 'apple_caldav').maybeSingle()
    const { data: integration, error } = await admin
      .from('integrations')
      .upsert(
        {
          user_id: auth.id,
          provider: 'apple_caldav',
          status: 'conectada',
          account_label: request.op === 'connect' ? request.username : 'Calendario público de iCloud',
          settings: { ...((existing?.settings as Record<string, unknown> | undefined) ?? {}), ...settings },
          last_error: null,
          error_count: 0,
        },
        { onConflict: 'user_id,provider' },
      )
      .select('*')
      .single()
    if (error || !integration) throw new Error(`integrations: ${error?.message}`)

    if (request.op === 'connect') {
      await saveTokens(integration as IntegrationRow, { access: JSON.stringify({ username: request.username, password: request.password }) })
    } else {
      await admin.from('integration_tokens').upsert({ integration_id: integration.id, user_id: auth.id }, { onConflict: 'integration_id', ignoreDuplicates: true })
    }
    const changes = await runIntegration(appleAdapter, integration as IntegrationRow, 'full')
    return json(req, 200, { ok: true, changes } satisfies SyncResponse)
  },
}
