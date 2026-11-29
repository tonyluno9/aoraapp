/**
 * Google Calendar en dos sentidos (docs/05 §2.2):
 *  - Lee los calendarios elegidos (por defecto 'primary') → eventos bloqueados.
 *  - Lee el calendario "AORA" → cambios hechos en Google a tareas de AORA.
 *  - Escribe las tareas con hora en el calendario "AORA" (se crea si falta).
 *  - events.watch sobre el principal → webhook-google; se renueva si faltan < 48 h.
 */
import { env, functionsBaseUrl } from '../../env.ts'
import { type IntegrationRow, type TokenRow, accessToken, httpFetch, saveSyncState } from '../../integrations.ts'
import { ProviderError } from '../../logic/http.ts'
import { syncWindow } from '../../logic/sync.ts'
import {
  createCalendar,
  deleteEvent,
  googleEventToItem,
  insertEvent,
  listEvents,
  patchEvent,
  renameCalendar,
  stopChannel,
  taskToGoogleEvent,
  watchEvents,
} from '../../providers/google.ts'
import { type SyncContext, applyIncoming, processOutbox } from '../engine.ts'
import type { SyncAdapter } from '../handler.ts'

interface GoogleState {
  tokens?: Record<string, string>
  aoraa_calendar_id?: string
  /** El calendario se creó como "AORAA" antes de corregir el nombre; se renombra una vez. */
  calendar_renamed?: boolean
}

function settingsOf(integration: IntegrationRow) {
  const settings = integration.settings ?? {}
  const calendars = Array.isArray(settings.calendars) && settings.calendars.length > 0 ? (settings.calendars as string[]).slice(0, 10) : ['primary']
  return {
    calendars,
    blockAllDay: settings.block_all_day === true,
    checkWhenDone: settings.check_when_done === true,
  }
}

async function pullCalendar(ctx: SyncContext, token: string, calendarId: string, state: GoogleState, mode: 'full' | 'incremental', aoraa: boolean) {
  const { blockAllDay } = settingsOf(ctx.integration)
  const tokens = (state.tokens ??= {})
  const syncToken = mode === 'incremental' ? tokens[calendarId] ?? null : null
  let result
  try {
    result = await listEvents(httpFetch, token, calendarId, syncToken ? { syncToken } : syncWindow(ctx.now))
  } catch (error) {
    if (error instanceof ProviderError && error.syncTokenExpired && syncToken) {
      result = await listEvents(httpFetch, token, calendarId, syncWindow(ctx.now))
    } else throw error
  }
  const items = result.items.map((event) => googleEventToItem(event, { timeZone: ctx.timeZone, blockAllDay }))
  // En el calendario AORA solo importan los que AORA creó (tareas movidas desde Google).
  await applyIncoming(ctx, aoraa ? items.filter((item) => item.aoraa_task_id) : items, aoraa ? 'ambos' : 'entrada')
  if (result.nextSyncToken) tokens[calendarId] = result.nextSyncToken
}

async function ensureWatch(ctx: SyncContext, token: string, tokens: TokenRow): Promise<void> {
  const secret = env('GOOGLE_WEBHOOK_TOKEN')
  if (!secret) return
  const watch = tokens.watch as { id?: string; resource_id?: string; expires_at?: string } | null
  const expires = watch?.expires_at ? new Date(watch.expires_at).getTime() : 0
  if (expires - ctx.now.getTime() > 48 * 3_600_000) return
  const channel = await watchEvents(httpFetch, token, 'primary', {
    id: crypto.randomUUID(),
    address: `${functionsBaseUrl()}/webhook-google`,
    token: secret,
    ttlSeconds: 7 * 86_400,
  })
  if (watch?.id && watch.resource_id) await stopChannel(httpFetch, token, watch.id, watch.resource_id)
  await saveSyncState(ctx.integration.id, {
    watch: {
      id: channel.id,
      resource_id: channel.resourceId,
      expires_at: channel.expiration ? new Date(Number(channel.expiration)).toISOString() : new Date(ctx.now.getTime() + 7 * 86_400_000).toISOString(),
    },
  })
}

export const googleCalendarAdapter: SyncAdapter = {
  provider: 'google_calendar',

  hasLiveWebhook(tokens, now) {
    const expires = (tokens.watch as { expires_at?: string } | null)?.expires_at
    return Boolean(expires && new Date(expires).getTime() > now.getTime())
  },

  async pull(ctx, tokens, mode) {
    const token = await accessToken(ctx.integration, tokens)
    const state = { ...(tokens.sync_state as GoogleState) }
    for (const calendarId of settingsOf(ctx.integration).calendars) {
      await pullCalendar(ctx, token, calendarId, state, mode, false)
    }
    if (state.aoraa_calendar_id) await pullCalendar(ctx, token, state.aoraa_calendar_id, state, mode, true)
    await saveSyncState(ctx.integration.id, { sync_state: state as Record<string, unknown> })
    tokens.sync_state = state as Record<string, unknown>
    try {
      await ensureWatch(ctx, token, tokens)
    } catch {
      // Sin canal: queda el sondeo cada 15 min.
    }
  },

  async push(ctx, tokens) {
    const token = await accessToken(ctx.integration, tokens)
    const state = { ...(tokens.sync_state as GoogleState) }
    const { checkWhenDone } = settingsOf(ctx.integration)
    const calendarId = async () => {
      if (!state.aoraa_calendar_id) {
        const created = await createCalendar(httpFetch, token, 'AORA', ctx.timeZone)
        state.aoraa_calendar_id = created.id
        state.calendar_renamed = true
        await saveSyncState(ctx.integration.id, { sync_state: state as Record<string, unknown> })
      } else if (!state.calendar_renamed) {
        // Calendarios creados con el nombre viejo ("AORAA"): se renombran a "AORA" una sola vez.
        try {
          await renameCalendar(httpFetch, token, state.aoraa_calendar_id, 'AORA')
        } catch {
          // Si Google no deja, se queda con su nombre; no frena el envío de tareas.
        }
        state.calendar_renamed = true
        await saveSyncState(ctx.integration.id, { sync_state: state as Record<string, unknown> })
      }
      return state.aoraa_calendar_id
    }
    await processOutbox(ctx, {
      accepts: (task) => task.scheduled_at !== null && (task.completed_at === null || checkWhenDone),
      async upsert(task, link) {
        const body = taskToGoogleEvent({ ...task, scheduled_at: task.scheduled_at! }, ctx.timeZone, { checkWhenDone })
        const cal = await calendarId()
        if (link) {
          try {
            const updated = await patchEvent(httpFetch, token, cal, link.external_id, body)
            return { external_id: updated.id, etag: updated.etag ?? null }
          } catch (error) {
            if (!(error instanceof ProviderError && (error.status === 404 || error.status === 410))) throw error
          }
        }
        const created = await insertEvent(httpFetch, token, cal, body)
        return { external_id: created.id, etag: created.etag ?? null }
      },
      async remove(externalId) {
        if (!state.aoraa_calendar_id) return
        await deleteEvent(httpFetch, token, state.aoraa_calendar_id, externalId)
      },
    })
  },
}
