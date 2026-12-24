import { repeats } from './recurrence'
import type { Task } from './types'
import { dayKey, formatTime, startOfDay, toDate } from './dates'
import { findPresenceClash, planCaptured, type PlanContext } from './scheduler'

/**
 * Lo que Aura propone cuando algo cambia (docs/17 §3.4), como Muse que "vuelve cuando algo
 * cambia o necesita tu aprobación": no mueve nada sola. Revisa tu agenda y propone:
 *  - choque: una tarea tuya quedó encima de algo fijo (un evento nuevo de tu calendario, un
 *    bloque fijo, tu sueño u otra tarea) → la mueve al primer hueco libre de ese día.
 *  - pendiente: algo de días pasados quedó sin hacer → lo acomoda desde ahora.
 * Las de una meta no entran (el motor de metas ya las reacomoda). Cada propuesta se aprueba o
 * se descarta; las descartadas no vuelven a salir.
 */

export interface Proposal {
  /** `<taskId>:<de cuándo>`: si la tarea vuelve a moverse, es otra propuesta. */
  id: string
  taskId: string
  title: string
  kind: 'choque' | 'pendiente'
  from: string
  to: string
  reason: string
}

const MAX = 5

function describeDay(at: string, now: Date): string {
  const date = toDate(at)
  const diff = Math.round((startOfDay(date).getTime() - startOfDay(now).getTime()) / 86_400_000)
  const day = diff === 0 ? 'hoy' : diff === 1 ? 'mañana' : diff === -1 ? 'ayer' : date.toLocaleDateString('es-MX', { weekday: 'long' })
  return `${day} a las ${formatTime(at)}`
}

export function describeProposal(proposal: Proposal, now: Date = new Date()): string {
  return `${proposal.title}: de ${describeDay(proposal.from, now)} a ${describeDay(proposal.to, now)}`
}

export function findProposals(tasks: Task[], ctx: Omit<PlanContext, 'from'>, now: Date, dismissed: Set<string> = new Set()): Proposal[] {
  const out: Proposal[] = []
  const today = startOfDay(now).getTime()
  const horizon = today + 7 * 86_400_000
  let current = [...tasks]
  const candidates = tasks
    .filter((task) => task.scheduledAt && !task.locked && !task.externalOrigin && task.status !== 'completada' && !task.goalId)
    .sort((a, b) => (a.scheduledAt as string).localeCompare(b.scheduledAt as string))

  for (const task of candidates) {
    if (out.length >= MAX) break
    const at = toDate(task.scheduledAt as string).getTime()
    const id = `${task.id}:${task.scheduledAt}`
    if (dismissed.has(id)) continue
    let kind: Proposal['kind'] | null = null
    let reason = ''
    let preferred = startOfDay(toDate(task.scheduledAt as string))
    // Lo de hace más de 3 días ya no se propone (si importa, está en Pendientes).
    // Lo que se repite a una hora fija la eligió la persona: el de ayer no se pasa a hoy, y solo
    // choca con otras tareas, no con su propia rutina.
    const fixed = repeats(task)
    if (fixed && at < today) continue
    if (at < today && at >= today - 3 * 86_400_000) {
      kind = 'pendiente'
      reason = `Quedó sin hacer ${describeDay(task.scheduledAt as string, now)}.`
      preferred = startOfDay(now)
    } else if (at >= now.getTime() && at < horizon) {
      // Choca con algo que no se mueve (o con otra tarea que va antes).
      const others = current.filter((other) => other.id !== task.id && other.status !== 'completada')
      const clash = findPresenceClash(
        { scheduledAt: task.scheduledAt as string, durationMin: task.durationMin, attendance: task.attendance, setupMin: task.setupMin, teardownMin: task.teardownMin },
        others,
        fixed ? { ...ctx.availability, fixedBlocks: [] } : ctx.availability,
      )
      if (clash) {
        kind = 'choque'
        const text = clash.replace(/^Ojo:\s*/, '')
        reason = `${text.charAt(0).toLocaleUpperCase('es-MX')}${text.slice(1)}`
      }
    }
    if (!kind) continue
    const plan = planCaptured(
      [{ task: { ...task, scheduledAt: null }, preferredDay: preferred.toISOString() }],
      current.filter((other) => other.id !== task.id),
      { ...ctx, from: now },
    )
    const to = plan.placements.find((entry) => entry.taskId === task.id)?.scheduledAt
    if (!to || to === task.scheduledAt) continue
    out.push({ id, taskId: task.id, title: task.title, kind, from: task.scheduledAt as string, to, reason })
    // Las siguientes ya cuentan con esta movida (no proponer dos cosas al mismo hueco).
    current = current.map((other) => (other.id === task.id ? { ...other, scheduledAt: to } : other))
  }
  return out
}

/** Para "Lo que planea Aura": las propuestas de hoy por día. */
export function proposalsByDay(proposals: Proposal[]): Map<string, Proposal[]> {
  const map = new Map<string, Proposal[]>()
  for (const item of proposals) map.set(dayKey(item.to), [...(map.get(dayKey(item.to)) ?? []), item])
  return map
}

/** El primer hueco libre desde ahora para una tarea (botón "Reacomódala" de un aviso). */
export function nextSlotFor(task: Task, tasks: Task[], ctx: Omit<PlanContext, 'from'>, now: Date): string | null {
  const plan = planCaptured(
    [{ task: { ...task, scheduledAt: null, deadline: null }, preferredDay: startOfDay(now).toISOString() }],
    tasks.filter((other) => other.id !== task.id),
    { ...ctx, from: now },
  )
  return plan.placements.find((entry) => entry.taskId === task.id)?.scheduledAt ?? null
}
