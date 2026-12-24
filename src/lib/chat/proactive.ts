import { visibleTasks, type AppState } from '@/store/useAppStore'
import type { ChatMessage } from '@/store/useChatStore'
import type { NudgeLevel, Task } from '../types'
import { addDays, dayKey, formatDuration, formatTime, greeting, minutesOfDay, startOfDay, toDate } from '../dates'
import { computeDayCapacity } from '../capacity'

/**
 * Aura empieza la plática (docs/20 §6): cómo viene tu día, si mañana no cabe todo y "¿hiciste…?"
 * de lo que ya pasó. Sin IA: se calcula aquí, no gasta mensajes. Respeta el nivel de avisos que
 * eligió la persona y sus horas de sueño, y `key` evita repetir algo ya dicho.
 */

export type ProactiveMessage = Pick<ChatMessage, 'text' | 'key' | 'link' | 'askTaskId' | 'suggest'>

const FOLLOW_UPS: Record<NudgeLevel, number> = { apagado: 0, poco: 2, normal: 4, mucho: 8 }
const FOLLOW_UP_PREFIX = 'seguimiento:'
/** Lo de hace más de esto ya no se pregunta: lo recoge "Aura propone". */
const FOLLOW_UP_MAX_MS = 18 * 3_600_000

const asleep = (minutes: number, bed: number, wake: number) => (bed > wake ? minutes >= bed || minutes < wake : minutes >= bed && minutes < wake)

const names = (tasks: Task[]) => {
  const shown = tasks.slice(0, 3).map((task) => `${task.title} a las ${formatTime(task.scheduledAt as string)}`)
  const rest = tasks.length - shown.length
  if (rest > 0) return `${shown.join(', ')} y ${rest} más`
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} y ${shown[shown.length - 1]}` : shown[0]
}

export function planProactive(
  state: Pick<AppState, 'tasks' | 'integrations' | 'availability' | 'profile' | 'user'>,
  messages: ChatMessage[],
  now: Date,
): ProactiveMessage[] {
  const level = state.profile.auraNudges ?? 'normal'
  if (level === 'apagado' || asleep(minutesOfDay(now), state.profile.bedtimeMin, state.profile.wakeMin)) return []
  const said = new Set(messages.map((message) => message.key).filter(Boolean))
  const tasks = visibleTasks(state.tasks, state.integrations).filter((task) => task.scheduledAt && task.status !== 'completada')
  const today = startOfDay(now)
  const key = dayKey(now)
  const of = (day: Date) =>
    tasks
      .filter((task) => dayKey(task.scheduledAt as string) === dayKey(day))
      .sort((a, b) => toDate(a.scheduledAt as string).getTime() - toDate(b.scheduledAt as string).getTime())
  const out: ProactiveMessage[] = []

  // Cómo viene el día, una vez, si todavía queda día por delante.
  const morning = `dia:${key}`
  if (!said.has(morning) && now.getHours() < 17) {
    const left = of(today).filter((task) => toDate(task.scheduledAt as string).getTime() > now.getTime())
    const pending = state.tasks.filter((task) => !task.scheduledAt && task.status !== 'completada').length
    const load = computeDayCapacity(today, tasks, state.availability)
    const name = state.user.name.split(' ')[0]
    const hello = `${greeting(now)}${name ? `, ${name}` : ''}.`
    if (left.length || pending) {
      const day = left.length ? `Hoy te ${left.length === 1 ? 'queda' : 'quedan'}: ${names(left)}.` : 'Hoy no tienes nada agendado.'
      const extra = load.overloaded
        ? ` Vas al ${load.percent} %: no te va a caber todo.`
        : pending
          ? ` Tienes ${pending} ${pending === 1 ? 'pendiente' : 'pendientes'} sin hora.`
          : load.freeMin >= 60
            ? ` Te quedan ${formatDuration(load.freeMin)} libres.`
            : ''
      out.push({
        key: morning,
        text: `${hello} ${day}${extra}`,
        link: `/dia/${key}`,
        suggest: [...(load.overloaded ? ['Aligera mi día'] : []), ...(pending ? ['Acomoda mis pendientes'] : [])],
      })
    }
  }

  // En la tarde, si mañana no cabe todo: a tiempo para mover algo.
  const evening = `manana:${key}`
  if (!said.has(evening) && now.getHours() >= 18) {
    const tomorrow = addDays(today, 1)
    const load = computeDayCapacity(tomorrow, tasks, state.availability)
    if (load.overloaded) {
      out.push({ key: evening, text: `Mañana no te cabe todo: vas al ${load.percent} %. ¿Muevo algo a otro día?`, link: `/dia/${dayKey(tomorrow)}`, suggest: ['Aligera mi día de mañana'] })
    }
  }

  // ¿Lo hiciste? De lo más reciente, con tope por día y nunca más de dos seguidas.
  const askedToday = messages.filter((message) => message.key?.startsWith(FOLLOW_UP_PREFIX) && dayKey(new Date(message.at)) === key).length
  const open = messages.filter((message) => message.askTaskId && !message.answered && now.getTime() - message.at < FOLLOW_UP_MAX_MS).length
  const room = Math.min(FOLLOW_UPS[level] - askedToday, 2 - open)
  if (room > 0) {
    tasks
      .filter((task) => !task.locked && !task.externalOrigin && task.durationMin >= 20)
      .map((task) => ({ task, ago: now.getTime() - toDate(task.scheduledAt as string).getTime() - task.durationMin * 60000 }))
      .filter(({ task, ago }) => ago >= 10 * 60000 && ago < FOLLOW_UP_MAX_MS && !said.has(`${FOLLOW_UP_PREFIX}${task.id}:${task.scheduledAt}`))
      .sort((a, b) => a.ago - b.ago)
      .slice(0, room)
      .reverse()
      .forEach(({ task }) => out.push({ key: `${FOLLOW_UP_PREFIX}${task.id}:${task.scheduledAt}`, text: `¿Hiciste «${task.title}»?`, askTaskId: task.id }))
  }
  return out
}
