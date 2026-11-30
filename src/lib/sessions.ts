import { addDays, differenceInCalendarDays, startOfDay, toDate } from './dates'
import type { ParsedTask } from './parser'

/**
 * Sesiones (docs/09 §5.2): "estudiar 6 horas para el examen del jueves" no es un bloque de 6
 * horas el lunes, son sesiones de concentración repartidas en los días que quedan. Solo se parte
 * el trabajo que se hace por partes (estudiar, repasar, terminar, escribir, preparar un proyecto…)
 * y que dura más de LONG_MIN; un turno, una fiesta, un viaje o una máquina no se parten.
 */

/** Más de esto, se parte. */
const LONG_MIN = 150
const MIN_SESSION = 45
const DEFAULT_SESSION = 90

const SPLITTABLE =
  /\b(?:estudi\w*|repas\w*|prepar\w*|practic\w*|termin\w*|avanz\w*|escrib\w*|redact\w*|tarea|tareas|proyecto|ensayo|tesis|investig\w*|program\w*|edit\w*|disen\w*|lee\w*|leer|trabaj\w* en|resolver|ejercicios|guia|reporte|informe|presentacion|exposicion)\b/
const STARTS_WITH_WORK = /^(?:estudi\w*|repas\w*|prepar\w*|practic\w*|termin\w*|avanz\w*|escrib\w*|redact\w*|hacer (?:la |el |mi |mis |los |las )?(?:tarea|tareas|proyecto|ensayo|reporte|informe|presentacion|ejercicios)|investig\w*|program\w*|edit\w*|disen\w*|leer)\b/
const NOT_SPLITTABLE = /\b(?:turno|guardia|fiesta|viaje|vuelo|boda|partido|torneo|concierto|jornada|examen|junta|reunion|clase|cita|consulta|evento)\b/

function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function shouldSplit(task: Pick<ParsedTask, 'title' | 'durationMin' | 'scheduledAt' | 'attendance' | 'resourceId'>): boolean {
  if (task.scheduledAt || task.durationMin <= LONG_MIN) return false
  if (task.attendance === 'desatendida' || task.resourceId) return false
  const title = fold(task.title)
  // "Estudiar para el examen" sí se parte (empieza con lo que se hace); "Examen de cálculo" no.
  if (STARTS_WITH_WORK.test(title)) return true
  return SPLITTABLE.test(title) && !NOT_SPLITTABLE.test(title)
}

/**
 * Parte las tareas largas en sesiones con su día sugerido, repartidas entre hoy y el día antes de
 * la fecha límite (o en días seguidos si no hay). Las demás pasan igual.
 */
export function splitLongTasks(tasks: ParsedTask[], now: Date, sessionMin: number = DEFAULT_SESSION): ParsedTask[] {
  const size = Math.max(MIN_SESSION, sessionMin || DEFAULT_SESSION)
  return tasks.flatMap((task) => {
    if (!shouldSplit(task)) return [task]
    const count = Math.ceil(task.durationMin / size)
    const base = Math.floor(task.durationMin / count / 5) * 5
    const extra = task.durationMin - base * count
    const today = startOfDay(now)
    const firstDay = task.preferredDay ? startOfDay(toDate(task.preferredDay)) : today
    const start = firstDay.getTime() > today.getTime() ? firstDay : today
    // Hasta el día anterior a la fecha límite (el día de la entrega o del examen no se estudia).
    const lastDay = task.deadline ? addDays(startOfDay(toDate(task.deadline)), -1) : addDays(start, count - 1)
    const span = Math.max(0, differenceInCalendarDays(lastDay, start))
    return Array.from({ length: count }, (_, index): ParsedTask => {
      const day = addDays(start, count > 1 ? Math.round((index * span) / (count - 1)) : 0)
      return {
        ...task,
        id: `${task.id}-s${index + 1}`,
        title: `${task.title} · sesión ${index + 1} de ${count}`,
        durationMin: base + (index === 0 ? extra : 0),
        preferredDay: day.toISOString(),
      }
    })
  })
}
