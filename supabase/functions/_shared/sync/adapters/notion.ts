/**
 * Notion en dos sentidos (docs/05 §4): la base elegida (integrations.settings.mapping) ↔ tareas.
 * Incremental por last_edited_time (con un minuto de traslape). Extra: { op: 'list_databases' }.
 */
import type { NotionDatabasesResponse } from '../../contracts.ts'
import { HttpError, MESSAGES, json } from '../../errors.ts'
import { type IntegrationRow, accessToken, httpFetch, loadTokens, saveSyncState } from '../../integrations.ts'
import { ProviderError } from '../../logic/http.ts'
import { type NotionMapping, DEFAULT_MAPPING, createPage, notionPageToItem, queryDatabase, searchDatabases, taskToNotionProperties, updatePage } from '../../providers/notion.ts'
import { supabaseAdmin } from '../../supabaseAdmin.ts'
import { applyIncoming, processOutbox } from '../engine.ts'
import type { SyncAdapter } from '../handler.ts'

function mappingOf(integration: IntegrationRow): NotionMapping | null {
  const mapping = integration.settings?.mapping as Partial<NotionMapping> | undefined
  if (!mapping?.database_id || typeof mapping.database_id !== 'string') return null
  return { ...DEFAULT_MAPPING, ...mapping, database_id: mapping.database_id } as NotionMapping
}

export const notionAdapter: SyncAdapter = {
  provider: 'notion',

  async pull(ctx, tokens, mode) {
    const mapping = mappingOf(ctx.integration)
    if (!mapping) {
      await supabaseAdmin().from('integrations').update({ last_error: 'Elige la base de Notion que AORAA va a usar.' }).eq('id', ctx.integration.id)
      return
    }
    const token = await accessToken(ctx.integration, tokens)
    const state = { ...(tokens.sync_state as { since?: string }) }
    const since = mode === 'incremental' && state.since ? new Date(new Date(state.since).getTime() - 60_000).toISOString() : null
    const pages = await queryDatabase(httpFetch, token, mapping.database_id, since)
    await applyIncoming(ctx, pages.map((page) => notionPageToItem(page, mapping, ctx.timeZone)), 'ambos')
    state.since = ctx.now.toISOString()
    await saveSyncState(ctx.integration.id, { sync_state: state })
  },

  async push(ctx, tokens) {
    const mapping = mappingOf(ctx.integration)
    if (!mapping) return
    const token = await accessToken(ctx.integration, tokens)
    await processOutbox(ctx, {
      accepts: () => true,
      async upsert(task, link) {
        const properties = taskToNotionProperties(task, mapping)
        if (link) {
          try {
            const page = await updatePage(httpFetch, token, link.external_id, { properties })
            return { external_id: page.id, etag: page.last_edited_time ?? null, external_parent_id: mapping.database_id }
          } catch (error) {
            if (!(error instanceof ProviderError && error.status === 404)) throw error
          }
        }
        const page = await createPage(httpFetch, token, mapping.database_id, properties)
        return { external_id: page.id, etag: page.last_edited_time ?? null, external_parent_id: mapping.database_id }
      },
      async remove(externalId) {
        await updatePage(httpFetch, token, externalId, { archived: true }).catch((error) => {
          if (!(error instanceof ProviderError && error.status === 404)) throw error
        })
      },
    })
  },

  async extra(req, body, auth) {
    if (body.op !== 'list_databases') return null
    if (!auth) throw new HttpError(401, 'unauthenticated', MESSAGES.unauthenticated)
    const { data: integration } = await supabaseAdmin().from('integrations').select('*').eq('user_id', auth.id).eq('provider', 'notion').maybeSingle()
    if (!integration) throw new HttpError(404, 'not_found', 'Primero conecta Notion.')
    const tokens = await loadTokens(integration.id as string)
    if (!tokens) throw new HttpError(404, 'not_found', 'Primero conecta Notion.')
    const token = await accessToken(integration as IntegrationRow, tokens)
    const databases = await searchDatabases(httpFetch, token)
    return json(req, 200, { ok: true, databases } satisfies NotionDatabasesResponse)
  },
}
