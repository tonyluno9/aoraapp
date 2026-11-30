import type { AppState } from '@/store/useAppStore'
import { planContextFrom } from '@/store/useAppStore'
import { computeDayCapacity, sleepStatus, tasksOfDay } from '../capacity'
import { nextUp } from '../dayPlan'
import { unplacedTasks, weekSummary } from '../weekInsights'
import { addDays, DAY_NAME, dayKey, differenceInCalendarDays, formatDuration, formatTime, minutesToClock, startOfDay, toDate } from '../dates'
import { dayFromText } from '../parser'
import { answerAsk, parseAsk } from '../ai/askRules'
import { foldSpeech, type DayPart, type VoiceIntent } from './commands'
import { findTask } from './actions'

/**
 * Lo que Aura contesta sin IA (docs/09 §4.4): cómo vas, qué sigue, qué tienes un día, cuánto
 * tiempo libre te queda, tu sueño, tus pendientes, "¿me cabe…?" y consejos cortos. Todo sale de
 * los datos de la app; las frases son cortas porque se dicen en voz alta.
 */

export type AnswerState = Pick<
  AppState,
  'tasks' | 'availability' | 'profile' | 'places' | 'transport' | 'resources' | 'sleepLogs' | 'dayConstraints'
>

/** Lo que Aura sí sabe hacer, para "¿qué puedes hacer?" y para cuando algo no le toca. */
export const CAN_DO =
  'Puedo decirte qué sigue y cómo vas, mostrarte tu semana o un día, mover, posponer, borrar o marcar tareas, y cambiar el modo o el color.'

export const OFF_TOPIC =
  'Eso no me toca: soy tu asistente para organizar tu día y tu semana. Pregúntame qué sigue, cómo vas o pídeme mover una tarea.'

function dayLabel(date: Date, now: Date): string {
  const diff = differenceInCalendarDays(startOfDay(date), startOfDay(now))
  if (diff === 0) return 'Hoy'
  if (diff === 1) return 'Mañana'
  if (diff === 2) return 'Pasado mañana'
  return `El ${DAY_NAME[date.getDay()]}`
}

function capacityOptions(state: AnswerState) {
  return { places: state.places, transport: state.transport, resources: state.resources, bufferMin: state.profile.travelBufferMin }
}

/** Una línea del tablero dicha como frase: "1 tarea no cupo" → "Una tarea no cupo: está en Pendientes." */
function spoken(line: string): string {
  if (!line) return ''
  const text = line.replace(/^1 tarea no cupo$/, 'Una tarea no cupo').replace(/^(\d+) tareas no cupieron$/, '$1 tareas no cupieron')
  const pending = /no cup/.test(text) ? ': están en Pendientes, dime si las acomodo' : ''
  return `${text}${pending}.`.replace(/: están en Pendientes, dime si las acomodo\.$/, text.startsWith('Una') ? ': está en Pendientes, dime si la acomodo.' : ': están en Pendientes, dime si las acomodo.')
}

function foldText(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[¿?¡!.,]/g, ' ').replace(/\s+/g, ' ').trim()
}

const PART_LABEL: Record<DayPart, string> = { manana: 'mañana', tarde: 'tarde', noche: 'noche' }

/** Mañana hasta las 12, tarde de 12 a 19, noche desde las 19. Sin parte, todo el día. */
function inPart(at: string | null, part?: DayPart): boolean {
  if (!part) return true
  if (!at) return false
  const hour = toDate(at).getHours()
  return part === 'manana' ? hour < 12 : part === 'tarde' ? hour >= 12 && hour < 19 : hour >= 19
}

/** "Hoy", "Mañana"… con su hora: "Entregar el reporte a las 7:00". */
function listTasks(titles: Array<{ title: string; at: string | null }>): string {
  const items = titles.map((item) => (item.at ? `${item.title} a las ${formatTime(item.at)}` : item.title))
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`
}

/**
 * Dónde se ve lo que contestó (docs/09 §4.4): "¿qué pendientes tengo?" abre Pendientes, "¿cómo
 * está mi tarde?" abre ese día, "¿cómo voy?" el calendario. null: se queda donde está.
 */
export function answerRoute(intent: Extract<VoiceIntent, { kind: 'answer' }>): string | null {
  switch (intent.topic) {
    case 'dia':
    case 'libre':
    case 'cabe':
      return intent.dateISO ? `/dia/${intent.dateISO}` : null
    case 'pendientes':
      return '/pendientes'
    case 'estado':
    case 'sobrecarga':
      return '/semana'
    case 'siguiente':
      return '/hoy'
    case 'sueno':
      return '/ajustes/sueno'
    default:
      return null
  }
}

/**
 * Lo mismo para lo que contestó Haiku: por la pregunta se sabe dónde se ve ("¿qué pendientes
 * tengo para hoy?" → ese día; "¿cómo va mi semana?" → el calendario). null: no aplica.
 */
export function routeForQuestion(text: string, now: Date = new Date()): string | null {
  const folded = foldSpeech(text)
  // "¿Qué sabes de mí?", "¿qué recuerdas de mí?": donde se ven y se borran sus notas.
  if (/\b(?:sabes|recuerdas|conoces|aprendiste)\s+(?:de|sobre)\s+mi\b|\btu memoria\b/.test(folded)) return '/ajustes/memoria'
  const part = /\b(?:mi|la|esta|en la|por la)\s+(?:manana|tarde|noche)\b/
  const day = dayFromText(folded.replace(part, ' '), now)
  const aboutTasks = /\b(?:tengo|tareas?|pendientes?|agenda|hay|toca|libre|ocupad\w*|cargad\w*|organiz\w*|acomod\w*)\b/
  if (day && aboutTasks.test(folded)) return `/dia/${dayKey(day.date)}`
  if (part.test(folded)) return `/dia/${dayKey(now)}`
  if (/\bpendientes?\b/.test(folded)) return '/pendientes'
  if (/\b(?:semana|calendario|saturad\w*|sobrecarg\w*)\b/.test(folded)) return '/semana'
  if (/\b(?:sueno|dorm\w*|desvel\w*)\b/.test(folded)) return '/ajustes/sueno'
  return null
}

export function answerFor(intent: Extract<VoiceIntent, { kind: 'answer' }>, state: AnswerState, now: Date = new Date()): string {
  const date = intent.dateISO ? toDate(`${intent.dateISO}T12:00:00`) : now
  const week = () => {
    const days = Array.from({ length: 7 }, (_, index) =>
      computeDayCapacity(addDays(startOfDay(now), index), state.tasks, state.availability, capacityOptions(state)),
    )
    const sleep = sleepStatus(state.sleepLogs, state.profile, now)
    return { days, summary: weekSummary(days, sleep, unplacedTasks(state.tasks).length, now) }
  }

  switch (intent.topic) {
    case 'quien':
      return 'Soy Aura, tu asistente en AORA. Estoy para organizar tu día y tu semana contigo.'
    case 'ayuda':
      return `${CAN_DO} Prueba: Aura, ¿qué sigue?`
    case 'estado': {
      const { days, summary } = week()
      const worst = days.filter((day) => day.overloaded)
      const line = summary.lines[0]?.text ?? ''
      if (worst.length) {
        return `Vas al ${Math.round(summary.percent)}% de tu semana y ${worst.length === 1 ? 'un día no te cabe' : `${worst.length} días no te caben`}. ${line} Si quieres, abre Sobrecarga y te propongo qué mover.`
      }
      return `Vas al ${Math.round(summary.percent)}% de tu semana. ${spoken(line)}`
    }
    case 'sobrecarga': {
      const { days } = week()
      const over = days.find((day) => day.overloaded)
      const now$ = over ? ` Ahora mismo, ${dayLabel(toDate(`${over.dateISO}T12:00:00`), now).toLowerCase()} vas al ${over.percent}%.` : ' Ahora mismo, tu semana cabe.'
      return `Si te pasas de tu tiempo libre, el aro se pone naranja y te propongo qué mover, qué recortar y qué soltar. Nunca te pongo nada encima de tu sueño.${now$}`
    }
    case 'siguiente': {
      const context = planContextFrom(state, now)
      const [next] = nextUp(now, state.tasks, { ...context, dayConstraints: state.dayConstraints }, 1)
      if (!next) return 'No tienes nada más agendado. Dime qué tienes y te lo acomodo.'
      const at = toDate(next.task.scheduledAt as string)
      const running = at.getTime() <= now.getTime()
      const when = running ? 'ahora' : `${dayLabel(at, now).toLowerCase()} a las ${formatTime(at)}`
      const leave = next.leave && !running ? ` Sal a las ${formatTime(next.leave.atISO)}.` : ''
      return `Sigue ${next.task.title}, ${when}.${leave}`
    }
    case 'dia': {
      const tasks = tasksOfDay(date, state.tasks)
        .filter((task) => task.status !== 'completada' && inPart(task.scheduledAt, intent.part))
        .sort((a, b) => (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''))
      const label = intent.part ? `${dayLabel(date, now)} en la ${PART_LABEL[intent.part]}` : dayLabel(date, now)
      if (!tasks.length) return `${label} no tienes nada agendado.`
      const shown = tasks.slice(0, 3).map((task) => ({ title: task.title, at: task.scheduledAt }))
      const more = tasks.length > 3 ? ` y ${tasks.length - 3} más` : ''
      return `${label} tienes ${tasks.length === 1 ? 'una tarea' : `${tasks.length} tareas`}: ${listTasks(shown)}${more}.`
    }
    case 'libre': {
      const day = computeDayCapacity(date, state.tasks, state.availability, capacityOptions(state))
      const label = dayLabel(date, now)
      if (day.availableMin === 0) return `${label} no tienes horario para acomodar cosas.`
      return day.freeMin > 0
        ? `${label} te ${day.freeMin === 60 ? 'queda una hora libre' : `quedan ${formatDuration(day.freeMin)} libres`}.`
        : `${label} ya no te queda tiempo libre: vas al ${day.percent}%.`
    }
    case 'sueno': {
      const sleep = sleepStatus(state.sleepLogs, state.profile, now)
      const plan = `de ${minutesToClock(state.profile.bedtimeMin)} a ${minutesToClock(state.profile.wakeMin)}`
      if (!sleep || sleep.days === 0) {
        return `Todavía no tengo registros de tu sueño. Tu meta es de ${formatDuration(state.profile.sleepTargetMin)} y protejo ${plan}.`
      }
      const debt = sleep.debtMin > 30 ? ` Te faltan ${formatDuration(sleep.debtMin)} esta semana; hoy conviene dormir temprano.` : ' Vas bien.'
      return `Duermes en promedio ${formatDuration(sleep.averageMin)}, y tu meta es ${formatDuration(sleep.targetMin)}.${debt}`
    }
    case 'pendientes': {
      const pending = unplacedTasks(state.tasks)
      if (!pending.length) return 'No tienes pendientes sin acomodar.'
      const shown = pending.slice(0, 3).map((task) => ({ title: task.title, at: null }))
      return `Tienes ${pending.length === 1 ? 'un pendiente' : `${pending.length} pendientes`} sin acomodar: ${listTasks(shown)}${pending.length > 3 ? ' y más' : ''}.`
    }
    case 'cuando': {
      // "¿Cuándo es el examen de física?", "¿a qué hora es mi cita con el doctor?".
      const query = foldText(intent.text).replace(/^(?:cuando es|a que hora es|a que hora tengo|cuando tengo|a que hora me toca|cuando me toca)\s+(?:mi |el |la |los |las )?/, '')
      const found = findTask(state.tasks.filter((task) => task.status !== 'completada'), query)
      if (!found) return `No encontré «${query}» en tu agenda.`
      if (!found.scheduledAt) return `«${found.title}» está en Pendientes, sin hora todavía.`
      const at = toDate(found.scheduledAt)
      return `«${found.title}» es ${dayLabel(at, now).toLowerCase()} a las ${formatTime(at)}.`
    }
    case 'fecha': {
      const label = now.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })
      return `Hoy es ${label}.`
    }
    case 'cabe': {
      const query = parseAsk(intent.text, now)
      if (!query) return 'Dime qué quieres acomodar y cuándo, por ejemplo: ¿me cabe el cine el jueves?'
      return answerAsk(query, state.tasks, { ...planContextFrom(state, now), now }).answer
    }
    case 'consejo-enfoque':
      return 'Trabaja en bloques: pide bloques de concentración en Preferencias y te acomodo lo difícil en tus mejores horas. Deja el teléfono lejos mientras tanto.'
    case 'consejo-estres':
      return 'Vamos por partes. Dime lo que te preocupa y te digo si cabe; si tu semana pasa del 100%, te propongo qué mover o soltar.'
    case 'consejo-animo':
      return 'Empieza por algo de diez minutos; lo demás se acomoda solo. ¿Quieres saber qué sigue?'
    case 'consejo-descanso':
      return 'Descansar también es parte del plan. Protejo tus horas de sueño; si hoy estás cansado, pospón lo que no sea urgente.'
  }
}
