/**
 * Motor de sincronización común (docs/05 §1.1–§1.3) sobre Postgres:
 *  - applyIncoming: elementos del proveedor → tasks + external_links (eco, conflictos, borrados,
 *    deduplicación).
 *  - processOutbox: sync_queue → proveedor (crear, editar, borrar) con hash anti-eco.
 *  - resolveConflict: la persona elige qué versión se queda.
 * Las reglas puras viven en logic/sync.ts (probadas con Vitest).
 */
import type { IntegrationRow } from '../integrations.ts'
import { errorInfo, log } from '../log.ts'
import { ProviderError } from '../logic/http.ts'
import {
  type ExternalItem,
  type LinkRow,
  type LocalTask,
  type ProtectedTime,
  type TaskDraft,
  clashesWithProtectedTime,
  decideIncoming,
  draftHash,
  findDuplicate,
  mergeIncoming,
  taskHash,
} from '../logic/sync.ts'
import { supabaseAdmin } from '../supabaseAdmin.ts'

export interface SyncCounts {
  in: number
  out: number
  conflicts: number
}

export interface SyncContext {
  integration: IntegrationRow
  userId: string
  timeZone: string
  now: Date
  protectedTime: ProtectedTime
  counts: SyncCounts
}

const TASK_COLUMNS = 'id, title, duration_min, scheduled_at, deadline, completed_at, deleted_at, locked, category, updated_at, version, priority, notes, preferred_day'

export interface FullTask extends LocalTask {
  priority: 'alta' | 'media' | 'baja'
  notes: string | null
  preferred_day: string | null
}

/** Contexto con la zona, el sueño y los bloques fijos de la persona. */
export async function buildContext(integration: IntegrationRow): Promise<SyncContext> {
  const admin = supabaseAdmin()
  const [{ data: profile }, { data: blocks }] = await Promise.all([
    admin.from('profiles').select('timezone, sleep_start_min, wake_min').eq('id', integration.user_id).maybeSingle(),
    admin.from('fixed_blocks').select('days, start_min, end_min').eq('user_id', integration.user_id),
  ])
  const timeZone = (profile?.timezone as string | undefined) ?? 'America/Mexico_City'
  return {
    integration,
    userId: integration.user_id,
    timeZone,
    now: new Date(),
    protectedTime: {
      timeZone,
      sleepStartMin: (profile?.sleep_start_min as number | undefined) ?? 1380,
      wakeMin: (profile?.wake_min as number | undefined) ?? 420,
      fixedBlocks: (blocks ?? []) as ProtectedTime['fixedBlocks'],
    },
    counts: { in: 0, out: 0, conflicts: 0 },
  }
}

function taskRowFromDraft(draft: TaskDraft): Record<string, unknown> {
  const row: Record<string, unknown> = {
    title: draft.title,
    duration_min: draft.duration_min,
    scheduled_at: draft.scheduled_at,
    deadline: draft.deadline,
    preferred_day: draft.preferred_day,
    locked: draft.locked,
    source: draft.source,
    completed_at: draft.completed_at,
  }
  if (draft.notes !== undefined) row.notes = draft.notes
  if (draft.category) row.category = draft.category
  if (draft.priority) row.priority = draft.priority
  return row
}

async function notify(ctx: SyncContext, key: string, title: string, body: string): Promise<void> {
  await supabaseAdmin()
    .from('notifications')
    .upsert(
      {
        user_id: ctx.userId,
        kind: 'conflicto',
        send_at: ctx.now.toISOString(),
        payload: { title, body, url: '/conexiones' },
        dedupe_key: key.slice(0, 200),
      },
      { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true },
    )
}

const PROVIDER_LABEL: Record<string, string> = {
  google_calendar: 'Google Calendar',
  google_classroom: 'Classroom',
  microsoft: 'Outlook',
  notion: 'Notion',
  todoist: 'Todoist',
  apple_caldav: 'Apple Calendar',
}

/**
 * Aplica elementos entrantes. `direction` es la del vínculo nuevo ('entrada' para solo lectura,
 * 'ambos' para dos sentidos).
 */
export async function applyIncoming(ctx: SyncContext, items: ExternalItem[], direction: 'entrada' | 'ambos'): Promise<void> {
  if (items.length === 0) return
  const admin = supabaseAdmin()
  const label = PROVIDER_LABEL[ctx.integration.provider] ?? 'tu otra app'

  for (let offset = 0; offset < items.length; offset += 100) {
    const chunk = items.slice(offset, offset + 100)
    const { data: linkRows } = await admin
      .from('external_links')
      .select('id, task_id, external_id, etag, external_updated_at, last_synced_hash, direction, updated_at, conflict')
      .eq('integration_id', ctx.integration.id)
      .in('external_id', chunk.map((item) => item.external_id))
    const links = new Map<string, LinkRow>((linkRows ?? []).map((row) => [row.external_id as string, row as LinkRow]))

    const taskIds = new Set<string>()
    for (const link of links.values()) if (link.task_id) taskIds.add(link.task_id)
    for (const item of chunk) if (item.aoraa_task_id && /^[0-9a-f-]{36}$/i.test(item.aoraa_task_id)) taskIds.add(item.aoraa_task_id)
    const { data: taskRows } = taskIds.size
      ? await admin.from('tasks').select(TASK_COLUMNS).eq('user_id', ctx.userId).in('id', Array.from(taskIds))
      : { data: [] }
    const tasks = new Map<string, FullTask>((taskRows ?? []).map((row) => [row.id as string, row as FullTask]))

    for (const item of chunk) {
      try {
        let link = links.get(item.external_id) ?? null
        let local = link?.task_id ? tasks.get(link.task_id) ?? null : null

        // Un elemento que creó AORAA y aún no tiene vínculo (otro dispositivo): se liga.
        if (!link && item.aoraa_task_id && tasks.has(item.aoraa_task_id)) {
          const { data: created } = await admin
            .from('external_links')
            .upsert(
              {
                user_id: ctx.userId,
                integration_id: ctx.integration.id,
                task_id: item.aoraa_task_id,
                external_id: item.external_id,
                external_parent_id: item.external_parent_id ?? null,
                etag: item.etag ?? null,
                external_updated_at: item.updated_at ?? null,
                direction: 'ambos',
              },
              { onConflict: 'integration_id,external_id' },
            )
            .select('id, task_id, external_id, etag, external_updated_at, last_synced_hash, direction, updated_at, conflict')
            .single()
          link = (created as LinkRow | null) ?? null
          local = tasks.get(item.aoraa_task_id) ?? null
        }

        const itemHash = item.task ? await draftHash(item.task) : null
        const clashes =
          Boolean(local && !local.locked && item.task?.scheduled_at) &&
          clashesWithProtectedTime(item.task!.scheduled_at!, item.task!.duration_min, ctx.protectedTime)
        const decision = decideIncoming({ item, itemHash, link, local, now: ctx.now, clashesWithProtectedTime: clashes })

        switch (decision.kind) {
          case 'noop':
          case 'ignore_echo':
            break
          case 'create': {
            const draft = item.task!
            // Misma tarea importada de otro proveedor (Classroom y Google Calendar): una sola.
            const when = draft.scheduled_at ?? draft.deadline
            let duplicateId: string | null = null
            if (when) {
              const at = new Date(when).getTime()
              const { data: candidates } = await admin
                .from('tasks')
                .select('id, title, scheduled_at, deadline')
                .eq('user_id', ctx.userId)
                .is('deleted_at', null)
                .in('source', ['calendario', 'integracion'])
                .gte(draft.scheduled_at ? 'scheduled_at' : 'deadline', new Date(at - 3_600_000).toISOString())
                .lte(draft.scheduled_at ? 'scheduled_at' : 'deadline', new Date(at + 3_600_000).toISOString())
                .limit(20)
              duplicateId = findDuplicate(draft, (candidates ?? []) as Array<{ id: string; title: string; scheduled_at: string | null; deadline: string | null }>)?.id ?? null
            }
            let taskId = duplicateId
            if (!taskId) {
              const { data: inserted, error } = await admin
                .from('tasks')
                .insert({ ...taskRowFromDraft(draft), user_id: ctx.userId, category: draft.category ?? 'personal' })
                .select('id')
                .single()
              if (error || !inserted) throw new Error(`tasks insert: ${error?.message}`)
              taskId = inserted.id as string
            }
            await admin.from('external_links').upsert(
              {
                user_id: ctx.userId,
                integration_id: ctx.integration.id,
                task_id: taskId,
                external_id: item.external_id,
                external_parent_id: item.external_parent_id ?? null,
                etag: item.etag ?? null,
                external_updated_at: item.updated_at ?? null,
                last_synced_hash: itemHash,
                direction: draft.locked ? 'entrada' : direction,
              },
              { onConflict: 'integration_id,external_id' },
            )
            ctx.counts.in++
            break
          }
          case 'update_local': {
            const merged = mergeIncoming(local, item.task!)
            await admin.from('tasks').update(taskRowFromDraft(merged)).eq('id', local!.id).eq('user_id', ctx.userId)
            await admin
              .from('external_links')
              .update({
                etag: item.etag ?? null,
                external_updated_at: item.updated_at ?? null,
                last_synced_hash: itemHash,
                conflict: decision.conflict ?? null,
              })
              .eq('id', link!.id)
            ctx.counts.in++
            if (decision.conflict) ctx.counts.conflicts++
            break
          }
          case 'keep_local': {
            // Gana AORAA: se guarda el conflicto y se vuelve a subir la versión local.
            await admin.from('external_links').update({ conflict: decision.conflict, external_updated_at: item.updated_at ?? null }).eq('id', link!.id)
            await admin.from('sync_queue').upsert(
              { task_id: local!.id, integration_id: ctx.integration.id, user_id: ctx.userId, op: 'upsert', external_id: item.external_id },
              { onConflict: 'task_id,integration_id' },
            )
            ctx.counts.conflicts++
            break
          }
          case 'ask': {
            await admin.from('external_links').update({ conflict: decision.conflict }).eq('id', link!.id)
            await notify(
              ctx,
              `${link!.id}:conflicto`,
              'Revisa un cambio',
              `En ${label} moviste "${local!.title}" a una hora que choca con tu sueño o un bloque fijo. ¿Cuál versión dejamos?`,
            )
            ctx.counts.conflicts++
            break
          }
          case 'delete_local': {
            await admin.from('tasks').update({ deleted_at: ctx.now.toISOString() }).eq('id', local!.id).eq('user_id', ctx.userId)
            await admin.from('external_links').delete().eq('id', link!.id)
            ctx.counts.in++
            break
          }
          case 'unlink': {
            await admin.from('external_links').delete().eq('id', link!.id)
            await notify(ctx, `${local!.id}:desvinculada:${ctx.integration.provider}`, 'Sigue en AORAA', `La borraste en ${label}; aquí sigue "${local!.title}".`)
            ctx.counts.in++
            break
          }
        }
      } catch (error) {
        log('warn', 'apply_incoming_item', { provider: ctx.integration.provider, ...errorInfo(error) })
      }
    }
  }
}

/** Lo que cada proveedor sabe hacer hacia afuera. */
export interface OutboundAdapter {
  /** ¿Esta tarea se publica en el proveedor? (los calendarios solo publican tareas con hora). */
  accepts(task: FullTask): boolean
  /** Crea o actualiza; devuelve el id externo y el etag. */
  upsert(task: FullTask, link: LinkRow | null): Promise<{ external_id: string; etag?: string | null; external_parent_id?: string | null }>
  /** Borra en el proveedor (solo lo que creó AORAA). */
  remove(externalId: string, link: LinkRow | null): Promise<void>
}

/** Vacía la cola de salida de esta integración. */
export async function processOutbox(ctx: SyncContext, adapter: OutboundAdapter, limit = 50): Promise<void> {
  const admin = supabaseAdmin()
  const { data: queue } = await admin
    .from('sync_queue')
    .select('task_id, op, external_id, attempts')
    .eq('integration_id', ctx.integration.id)
    .lt('attempts', 8)
    .order('enqueued_at', { ascending: true })
    .limit(limit)
  if (!queue || queue.length === 0) return

  const ids = queue.map((row) => row.task_id as string)
  const [{ data: taskRows }, { data: linkRows }] = await Promise.all([
    admin.from('tasks').select(TASK_COLUMNS).eq('user_id', ctx.userId).in('id', ids),
    admin
      .from('external_links')
      .select('id, task_id, external_id, etag, external_updated_at, last_synced_hash, direction, updated_at, conflict')
      .eq('integration_id', ctx.integration.id)
      .in('task_id', ids),
  ])
  const tasks = new Map((taskRows ?? []).map((row) => [row.id as string, row as FullTask]))
  const links = new Map((linkRows ?? []).map((row) => [row.task_id as string, row as LinkRow]))

  for (const row of queue) {
    const taskId = row.task_id as string
    const task = tasks.get(taskId) ?? null
    const link = links.get(taskId) ?? null
    try {
      // Los eventos ajenos nunca se editan.
      if (link && link.direction === 'entrada') {
        await admin.from('sync_queue').delete().eq('task_id', taskId).eq('integration_id', ctx.integration.id)
        continue
      }
      const shouldExist = task !== null && task.deleted_at === null && adapter.accepts(task)
      if (!shouldExist) {
        const externalId = link?.external_id ?? (row.external_id as string | null)
        if (externalId) {
          await adapter.remove(externalId, link)
          if (link) await admin.from('external_links').delete().eq('id', link.id)
          ctx.counts.out++
        }
      } else {
        const hash = await taskHash(task!)
        if (!link || link.last_synced_hash !== hash) {
          const result = await adapter.upsert(task!, link)
          await admin.from('external_links').upsert(
            {
              user_id: ctx.userId,
              integration_id: ctx.integration.id,
              task_id: taskId,
              external_id: result.external_id,
              external_parent_id: result.external_parent_id ?? link?.external_id ?? null,
              etag: result.etag ?? null,
              external_updated_at: ctx.now.toISOString(),
              last_synced_hash: hash,
              direction: link?.direction === 'ambos' ? 'ambos' : 'salida',
              conflict: null,
            },
            { onConflict: 'integration_id,external_id' },
          )
          // Si el proveedor recreó el elemento (id nuevo), el vínculo viejo sobra.
          if (link && link.external_id !== result.external_id) await admin.from('external_links').delete().eq('id', link.id)
          ctx.counts.out++
        }
      }
      await admin.from('sync_queue').delete().eq('task_id', taskId).eq('integration_id', ctx.integration.id)
    } catch (error) {
      if (error instanceof ProviderError && error.revoked) throw error
      log('warn', 'outbox_item', { provider: ctx.integration.provider, ...errorInfo(error) })
      await admin
        .from('sync_queue')
        .update({ attempts: ((row.attempts as number) ?? 0) + 1, last_error: error instanceof Error ? error.message.slice(0, 200) : 'error' })
        .eq('task_id', taskId)
        .eq('integration_id', ctx.integration.id)
    }
  }
}

/** La persona decide un conflicto: 'remote' aplica la versión del proveedor; 'local' sube la de AORAA. */
export async function resolveConflict(userId: string, linkId: string, keep: 'local' | 'remote'): Promise<boolean> {
  const admin = supabaseAdmin()
  const { data: link } = await admin
    .from('external_links')
    .select('id, task_id, integration_id, external_id, conflict')
    .eq('id', linkId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!link?.conflict || !link.task_id) return false
  const conflict = link.conflict as { remote: TaskDraft | null }
  if (keep === 'remote' && conflict.remote) {
    const { data: local } = await admin.from('tasks').select(TASK_COLUMNS).eq('id', link.task_id).eq('user_id', userId).maybeSingle()
    const merged = mergeIncoming((local as FullTask | null) ?? null, conflict.remote)
    await admin.from('tasks').update(taskRowFromDraft(merged)).eq('id', link.task_id).eq('user_id', userId)
    await admin.from('external_links').update({ conflict: null, last_synced_hash: await draftHash(conflict.remote) }).eq('id', link.id)
  } else {
    await admin.from('external_links').update({ conflict: null, last_synced_hash: null }).eq('id', link.id)
    await admin
      .from('sync_queue')
      .upsert(
        { task_id: link.task_id, integration_id: link.integration_id, user_id: userId, op: 'upsert', external_id: link.external_id },
        { onConflict: 'task_id,integration_id' },
      )
  }
  return true
}
