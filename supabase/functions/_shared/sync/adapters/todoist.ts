/**
 * Todoist en dos sentidos (docs/05 §5): sync_token para lo que cambió; las tareas AORAA con
 * fecha se escriben en el proyecto "AORAA" (se crea con el primer envío). Las recurrentes de
 * Todoist entran solo con su próxima ocurrencia.
 */
import { accessToken, httpFetch, saveSyncState } from '../../integrations.ts'
import { ProviderError } from '../../logic/http.ts'
import { taskToTodoistArgs, todoistCommands, todoistItemToItem, todoistSync } from '../../providers/todoist.ts'
import { supabaseAdmin } from '../../supabaseAdmin.ts'
import { applyIncoming, processOutbox } from '../engine.ts'
import type { SyncAdapter } from '../handler.ts'

interface TodoistState {
  sync_token?: string
  project_id?: string
}

function commandOk(result: { sync_status?: Record<string, unknown> }, uuid: string): boolean {
  return result.sync_status?.[uuid] === 'ok'
}

export const todoistAdapter: SyncAdapter = {
  provider: 'todoist',

  // Todoist manda webhooks a la app (configurados en su consola), no por usuario: el sondeo
  // es el respaldo para todos.
  async pull(ctx, tokens, mode) {
    const token = await accessToken(ctx.integration, tokens)
    const state = { ...(tokens.sync_state as TodoistState) }
    const result = await todoistSync(httpFetch, token, mode === 'incremental' ? state.sync_token ?? null : null)
    const projects = (ctx.integration.settings?.project_ids as string[] | undefined) ?? null
    const items = (result.items ?? []).filter((item) => !projects || projects.includes(item.project_id ?? '') || item.project_id === state.project_id)
    await applyIncoming(ctx, items.map((item) => todoistItemToItem(item, ctx.timeZone)), 'ambos')
    state.sync_token = result.sync_token
    const aoraa = (result.projects ?? []).find((project) => project.name === 'AORAA' && !project.is_deleted)
    if (aoraa) state.project_id = aoraa.id
    // Los webhooks de Todoist identifican a la persona por su user_id de Todoist.
    const todoistUser = result.user?.id !== undefined ? String(result.user.id) : null
    if (todoistUser && ctx.integration.settings?.todoist_user_id !== todoistUser) {
      await supabaseAdmin()
        .from('integrations')
        .update({ settings: { ...(ctx.integration.settings ?? {}), todoist_user_id: todoistUser } })
        .eq('id', ctx.integration.id)
    }
    await saveSyncState(ctx.integration.id, { sync_state: state as Record<string, unknown> })
    tokens.sync_state = state as Record<string, unknown>
  },

  async push(ctx, tokens) {
    const token = await accessToken(ctx.integration, tokens)
    const state = { ...(tokens.sync_state as TodoistState) }
    const projectId = async () => {
      if (state.project_id) return state.project_id
      const uuid = crypto.randomUUID()
      const tempId = crypto.randomUUID()
      const result = await todoistCommands(httpFetch, token, [{ type: 'project_add', uuid, temp_id: tempId, args: { name: 'AORAA' } }])
      const id = result.temp_id_mapping?.[tempId]
      if (!commandOk(result, uuid) || !id) throw new ProviderError('No se pudo crear el proyecto AORAA', 502)
      state.project_id = id
      await saveSyncState(ctx.integration.id, { sync_state: state as Record<string, unknown> })
      return id
    }
    await processOutbox(ctx, {
      accepts: (task) => task.scheduled_at !== null || task.deadline !== null || task.preferred_day !== null,
      async upsert(task, link) {
        const args = taskToTodoistArgs(task, ctx.timeZone)
        const commands: unknown[] = []
        const uuid = crypto.randomUUID()
        let externalId = link?.external_id ?? null
        const tempId = crypto.randomUUID()
        if (externalId) commands.push({ type: 'item_update', uuid, args: { id: externalId, ...args } })
        else commands.push({ type: 'item_add', uuid, temp_id: tempId, args: { ...args, project_id: await projectId() } })
        const closeUuid = crypto.randomUUID()
        const ref = externalId ?? tempId
        commands.push({ type: task.completed_at ? 'item_close' : 'item_uncomplete', uuid: closeUuid, args: { id: ref } })
        const result = await todoistCommands(httpFetch, token, commands)
        if (!commandOk(result, uuid)) throw new ProviderError('Todoist rechazó el cambio', 502)
        externalId = externalId ?? result.temp_id_mapping?.[tempId] ?? null
        if (!externalId) throw new ProviderError('Todoist no devolvió el id', 502)
        return { external_id: externalId, etag: null, external_parent_id: state.project_id ?? null }
      },
      async remove(externalId) {
        await todoistCommands(httpFetch, token, [{ type: 'item_delete', uuid: crypto.randomUUID(), args: { id: externalId } }])
      },
    })
  },
}
