import type { Task } from '../types'
import { toDate } from '../dates'
import { resolveTask, tasksToClear } from './actions'
import type { VoiceIntent } from './commands'

/**
 * Confirmar antes de los cambios grandes (docs/04 §2d). Ahora que todo pasa por Haiku, si
 * entiende mal "borra lo del martes" ya no hay vuelta atrás fácil: antes de borrar varias cosas,
 * mover o reacomodar un día entero, cambiar tus ajustes o borrar una meta, Aura dice qué va a
 * hacer y espera tu "sí". Lo simple (mover una tarea, marcarla hecha) sigue siendo inmediato.
 */

const BIG_KINDS = new Set<VoiceIntent['kind']>(['clear', 'move-day', 'tidy-day', 'day-change', 'shift'])

/** "Borra todas las tareas" sin decir cuáles: ya pregunta "¿también las pasadas?" (no dos veces). */
const asksItself = (intent: VoiceIntent) => intent.kind === 'clear' && intent.all === true && intent.past === undefined

/** ¿Hay que preguntar antes de hacer esto? */
export function needsConfirmation(intents: VoiceIntent[]): boolean {
  if (intents.length === 1 && asksItself(intents[0])) return false
  const changes = intents.filter((intent) => !(intent.kind === 'app' && intent.order.op === 'anota'))
  if (changes.some((intent) => BIG_KINDS.has(intent.kind))) return true
  if (
    changes.some(
      (intent) =>
        intent.kind === 'app' &&
        (['comidas', 'sueno', 'horario'].includes(intent.order.op) || (intent.order.op === 'meta' && intent.order.action === 'borra')),
    )
  ) {
    return true
  }
  if (changes.filter((intent) => intent.kind === 'remove').length > 1) return true
  // Muchas cosas a la vez: mejor que las veas antes.
  return changes.length >= 3
}

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
const dayName = (iso: string, now: Date) => {
  const date = toDate(`${iso}T12:00:00`)
  const diff = Math.round((date.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).getTime()) / 86_400_000)
  return diff === 0 ? 'hoy' : diff === 1 ? 'mañana' : `el ${DAYS[date.getDay()]}`
}

/** "borrar «Comprar pan»", "mover «Gimnasio» al jueves a las 18:00", "cambiar tus comidas…". */
export function describeIntent(intent: VoiceIntent, tasks: Task[], now: Date = new Date()): string {
  const title = (query: string) => {
    const found = resolveTask(tasks, query)
    return found ? `«${found.title}»` : `«${query}»`
  }
  switch (intent.kind) {
    case 'clear': {
      const count = tasksToClear(tasks, now, intent).length
      const where = intent.dateISO
        ? `de ${dayName(intent.dateISO, now)}`
        : intent.past
          ? 'en total, también las que ya pasaron'
          : intent.future
            ? 'de aquí en adelante y tus pendientes'
            : intent.week && intent.pending
              ? 'de tu semana y tus pendientes'
              : intent.week
                ? 'de tu semana'
                : 'pendientes'
      return `borrar ${count === 1 ? 'una tarea' : `${count} tareas`} ${where}`
    }
    case 'remove':
      return `borrar ${title(intent.query)}`
    case 'move': {
      const when = [intent.dateISO ? `a ${dayName(intent.dateISO, now)}` : null, intent.timeMin !== null ? `a las ${hhmm(intent.timeMin)}` : null].filter(Boolean).join(' ')
      return `mover ${title(intent.query)}${when ? ` ${when}` : ''}`
    }
    case 'postpone':
      return `posponer ${title(intent.query)} ${intent.minutes} min`
    case 'complete':
      return `marcar ${title(intent.query)} como hecha`
    case 'rename':
      return `cambiarle el nombre a ${title(intent.query)} por «${intent.title}»`
    case 'reminder':
      return `avisarte ${intent.minutes} min antes de ${title(intent.query)}`
    case 'move-day':
      return 'pasar las tareas de un día a otro'
    case 'tidy-day':
      return `reacomodar ${dayName(intent.dateISO, now)}`
    case 'shift':
      return `recorrer lo que queda de ${dayName(intent.dateISO, now)} ${intent.minutes} min`
    case 'day-change':
      return 'cambiar tu horario de ese día y reacomodar lo que quede fuera'
    case 'goal':
      return 'crear una meta nueva'
    case 'app': {
      const order = intent.order
      switch (order.op) {
        case 'anota':
          return `anotar «${order.text}»`
        case 'tarea':
          return `cambiar ${title(order.query)}`
        case 'comidas':
          return `cambiar tus comidas a ${order.meals.map((meal) => `${meal.label.toLowerCase()} ${hhmm(meal.startMin)}`).join(', ')}`
        case 'sueno':
          return [
            order.bedtimeMin !== undefined ? `dormirte a las ${hhmm(order.bedtimeMin)}` : null,
            order.wakeMin !== undefined ? `levantarte a las ${hhmm(order.wakeMin)}` : null,
          ]
            .filter(Boolean)
            .join(' y ')
            .replace(/^/, 'cambiar tu sueño: ')
        case 'horario':
          return `cambiar tu horario${order.startMin !== undefined && order.endMin !== undefined ? ` a ${hhmm(order.startMin)}–${hhmm(order.endMin)}` : ''}`
        case 'meta':
          return `${order.action === 'borra' ? 'borrar' : order.action === 'pausa' ? 'pausar' : 'reanudar'} la meta «${order.query}»`
        case 'lugar':
          return `agregar «${order.name}» a tus lugares`
        case 'viaje':
          return `guardar que vas a ${order.place} en ${order.mode}`
        case 'direccion':
          return `buscar la dirección de ${order.place}`
        case 'direccion-elegida':
          return `guardar la dirección ${order.text}`
      }
      return 'hacer un cambio'
    }
    default:
      return 'hacer un cambio'
  }
}

/** "Voy a borrar 5 tareas del martes y cambiar tus comidas. ¿Va?" */
export function confirmationQuestion(intents: VoiceIntent[], tasks: Task[], now: Date = new Date()): string {
  const items = intents.map((intent) => describeIntent(intent, tasks, now))
  const list = items.length > 1 ? `${items.slice(0, -1).join('; ')} y ${items[items.length - 1]}` : items[0]
  return `Voy a ${list}. ¿Va?`
}
