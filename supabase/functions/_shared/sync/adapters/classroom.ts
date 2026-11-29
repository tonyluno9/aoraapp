/**
 * Google Classroom, solo lectura (docs/05 §2.3): cursos activos como alumna → trabajos con su
 * fecha límite → tareas de escuela; entregado = completado. Sin cursor incremental: se compara
 * updateTime contra el último sondeo (cada 2 h, aoraa-classroom-poll).
 */
import { accessToken, httpFetch, saveSyncState } from '../../integrations.ts'
import { courseWorkToItem, listCourseWork, listCourses, listSubmissions } from '../../providers/google.ts'
import { applyIncoming } from '../engine.ts'
import type { SyncAdapter } from '../handler.ts'

export const classroomAdapter: SyncAdapter = {
  provider: 'google_classroom',

  async pull(ctx, tokens, mode) {
    const token = await accessToken(ctx.integration, tokens)
    const state = { ...(tokens.sync_state as { last_poll_at?: string }) }
    const since = mode === 'incremental' && state.last_poll_at ? state.last_poll_at : null
    const settings = ctx.integration.settings ?? {}
    const durationMin = typeof settings.default_duration_min === 'number' ? settings.default_duration_min : 60
    for (const course of (await listCourses(httpFetch, token)).slice(0, 30)) {
      const [works, submissions] = await Promise.all([listCourseWork(httpFetch, token, course.id), listSubmissions(httpFetch, token, course.id)])
      const byWork = new Map(submissions.map((s) => [s.courseWorkId, s]))
      const items = works
        .map((work) => courseWorkToItem(work, course, byWork.get(work.id), { timeZone: ctx.timeZone, durationMin }))
        .filter((item) => !since || !item.updated_at || item.updated_at >= since)
      await applyIncoming(ctx, items, 'entrada')
    }
    state.last_poll_at = ctx.now.toISOString()
    await saveSyncState(ctx.integration.id, { sync_state: state })
  },
}
