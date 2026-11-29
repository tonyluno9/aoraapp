/**
 * Outlook / Microsoft 365 en dos sentidos (docs/05 §3):
 *  - calendarView/delta del calendario principal → eventos bloqueados (deltaLink en sync_state).
 *  - Calendario "AORAA": cambios hechos en Outlook a tareas de AORAA (por lastModifiedDateTime).
 *  - Suscripción a me/events → webhook-microsoft; maintenance la renueva.
 */
import { env, functionsBaseUrl } from '../../env.ts'
import { accessToken, httpFetch, saveSyncState } from '../../integrations.ts'
import { ProviderError } from '../../logic/http.ts'
import { syncWindow } from '../../logic/sync.ts'
import {
  calendarViewDelta,
  createCalendar,
  createEvent,
  createSubscription,
  deleteEvent,
  graphEventToItem,
  listCalendarEventsSince,
  subscriptionExpiry,
  taskToGraphEvent,
  updateEvent,
} from '../../providers/microsoft.ts'
import { applyIncoming, processOutbox } from '../engine.ts'
import type { SyncAdapter } from '../handler.ts'

interface MicrosoftState {
  delta_link?: string
  aoraa_calendar_id?: string
  aoraa_since?: string
}

export const microsoftAdapter: SyncAdapter = {
  provider: 'microsoft',

  hasLiveWebhook(tokens, now) {
    const expires = (tokens.watch as { expires_at?: string } | null)?.expires_at
    return Boolean(expires && new Date(expires).getTime() > now.getTime())
  },

  async pull(ctx, tokens, mode) {
    const token = await accessToken(ctx.integration, tokens)
    const state = { ...(tokens.sync_state as MicrosoftState) }
    const blockAllDay = ctx.integration.settings?.block_all_day === true
    const window = syncWindow(ctx.now)
    let delta
    try {
      delta = await calendarViewDelta(httpFetch, token, {
        deltaLink: mode === 'incremental' ? state.delta_link ?? null : null,
        startDateTime: window.timeMin,
        endDateTime: window.timeMax,
      })
    } catch (error) {
      if (error instanceof ProviderError && (error.syncTokenExpired || error.status === 400) && state.delta_link) {
        delta = await calendarViewDelta(httpFetch, token, { startDateTime: window.timeMin, endDateTime: window.timeMax })
      } else throw error
    }
    await applyIncoming(ctx, delta.events.map((event) => graphEventToItem(event, { blockAllDay })).filter((item) => !item.aoraa_task_id), 'entrada')
    if (delta.deltaLink) state.delta_link = delta.deltaLink

    if (state.aoraa_calendar_id) {
      const since = state.aoraa_since ?? new Date(ctx.now.getTime() - 86_400_000).toISOString()
      const own = await listCalendarEventsSince(httpFetch, token, state.aoraa_calendar_id, since)
      await applyIncoming(ctx, own.map((event) => graphEventToItem(event, { blockAllDay })).filter((item) => item.aoraa_task_id), 'ambos')
      state.aoraa_since = ctx.now.toISOString()
    }
    await saveSyncState(ctx.integration.id, { sync_state: state as Record<string, unknown> })
    tokens.sync_state = state as Record<string, unknown>

    // Suscripción para cambios en vivo.
    const clientState = env('MICROSOFT_WEBHOOK_CLIENT_STATE')
    const watch = tokens.watch as { expires_at?: string } | null
    if (clientState && (!watch?.expires_at || new Date(watch.expires_at).getTime() - ctx.now.getTime() < 24 * 3_600_000)) {
      try {
        const sub = await createSubscription(httpFetch, token, {
          notificationUrl: `${functionsBaseUrl()}/webhook-microsoft`,
          clientState,
          expirationDateTime: subscriptionExpiry(ctx.now),
        })
        await saveSyncState(ctx.integration.id, { watch: { id: sub.id, expires_at: sub.expirationDateTime } })
      } catch {
        // Sin suscripción: queda el sondeo cada 15 min.
      }
    }
  },

  async push(ctx, tokens) {
    const token = await accessToken(ctx.integration, tokens)
    const state = { ...(tokens.sync_state as MicrosoftState) }
    const calendarId = async () => {
      if (!state.aoraa_calendar_id) {
        const created = await createCalendar(httpFetch, token, 'AORAA')
        state.aoraa_calendar_id = created.id
        await saveSyncState(ctx.integration.id, { sync_state: state as Record<string, unknown> })
      }
      return state.aoraa_calendar_id
    }
    await processOutbox(ctx, {
      accepts: (task) => task.scheduled_at !== null && task.completed_at === null,
      async upsert(task, link) {
        const body = taskToGraphEvent({ ...task, scheduled_at: task.scheduled_at! })
        if (link) {
          try {
            const updated = await updateEvent(httpFetch, token, link.external_id, body)
            return { external_id: updated.id, etag: updated.changeKey ?? null }
          } catch (error) {
            if (!(error instanceof ProviderError && error.status === 404)) throw error
          }
        }
        const created = await createEvent(httpFetch, token, await calendarId(), body)
        return { external_id: created.id, etag: created.changeKey ?? null }
      },
      async remove(externalId) {
        await deleteEvent(httpFetch, token, externalId)
      },
    })
  },
}
