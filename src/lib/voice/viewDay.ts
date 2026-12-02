import { addDays, dayKey, startOfDay } from '../dates'

/**
 * "Muéstrame ayer", "abre el lunes pasado", "ahora enséñame el martes de esta semana", "el 15
 * de diciembre": a qué día se refiere, con la misma lógica que una persona. Un día de la semana
 * solo ("el martes") es el que sigue; "pasado" o "de la semana pasada", el anterior; "de esta
 * semana", el de esta semana (lunes a domingo) aunque ya haya pasado.
 */

const WEEKDAYS: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 }
const MONTHS: Record<string, number> = {
  enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7, septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11,
}
const NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

/** Lunes de la semana de `day` (las semanas de AORA empiezan en lunes). */
function monday(day: Date): Date {
  return addDays(startOfDay(day), -((day.getDay() + 6) % 7))
}

/** El día del que habla (texto ya sin acentos y en minúsculas), o null si no es un día. */
export function resolveDay(folded: string, now: Date): { date: Date; say: string } | null {
  const text = folded
    .replace(/^(?:(?:mi|mis|el|la|los|las|lo)\s+)?(?:(?:dia|agenda|pendientes|tareas|calendario|horario)\s+(?:de|del|para)\s+|de\s+|del\s+|para\s+)?/, '')
    .replace(/^(?:el|la)\s+/, '')
    .trim()
  const today = startOfDay(now)
  const at = (date: Date, say: string) => ({ date, say })
  if (/^(?:hoy|dia de hoy|dia|ahorita)$/.test(text)) return at(today, 'Así va tu día')
  if (/^ayer$/.test(text)) return at(addDays(today, -1), 'Así fue ayer')
  if (/^(?:antier|anteayer|antes de ayer)$/.test(text)) return at(addDays(today, -2), 'Así fue antier')
  if (/^manana$/.test(text)) return at(addDays(today, 1), 'Así va mañana')
  if (/^pasado manana$/.test(text)) return at(addDays(today, 2), 'Así va pasado mañana')

  const iso = /^(?:dia\s+)?(\d{4})[-\s/](\d{1,2})[-\s/](\d{1,2})$/.exec(text)
  if (iso) return at(new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])), 'Así va ese día')

  // "15 de diciembre", "el 3 de enero de 2027": si ya pasó hace más de 2 meses, es el del año que viene.
  const dated = /^(\d{1,2})\s+de\s+([a-z]+)(?:\s+(?:de|del)\s+(\d{4}))?$/.exec(text)
  if (dated && MONTHS[dated[2]] !== undefined) {
    const year = dated[3] ? Number(dated[3]) : now.getFullYear()
    let date = new Date(year, MONTHS[dated[2]], Number(dated[1]))
    if (!dated[3] && date.getTime() < addDays(today, -60).getTime()) date = new Date(year + 1, MONTHS[dated[2]], Number(dated[1]))
    if (date.getDate() !== Number(dated[1])) return null
    return at(date, `Así va el ${dated[1]} de ${dated[2]}`)
  }

  const weekday = /^(lunes|martes|miercoles|jueves|viernes|sabado|domingo)(?:\s+(.+))?$/.exec(text)
  if (weekday) {
    const target = WEEKDAYS[weekday[1]]
    const rest = weekday[2] ?? ''
    const name = NAMES[target]
    const inWeek = (weekStart: Date) => addDays(weekStart, (target + 6) % 7)
    if (/^(?:pasado|anterior)$/.test(rest)) {
      // El más reciente que ya pasó (el lunes pasado dicho en miércoles es antier).
      let date = addDays(today, -1)
      while (date.getDay() !== target) date = addDays(date, -1)
      return at(date, `Así fue el ${name}`)
    }
    if (/^de la semana pasada$/.test(rest)) return at(inWeek(addDays(monday(now), -7)), `Así fue el ${name}`)
    if (/^(?:de )?esta semana$/.test(rest)) return at(inWeek(monday(now)), `Así va el ${name}`)
    if (/^(?:de la (?:proxima|otra|siguiente) semana|de la semana que viene)$/.test(rest)) {
      return at(inWeek(addDays(monday(now), 7)), `Así va el ${name}`)
    }
    if (rest && !/^(?:que viene|proximo|siguiente)$/.test(rest)) return null
    // Solo el día: el que sigue (hoy no cuenta: "el miércoles" dicho en miércoles es el próximo).
    let date = addDays(today, 1)
    while (date.getDay() !== target) date = addDays(date, 1)
    return at(date, `Así va el ${name}`)
  }
  return null
}

/** Verbo de "ver" al inicio, con las muletillas de antes ("ahora", "oye", "a ver"). */
const VIEW_VERB =
  /^(?:(?:ahora|oye|aura|a ver|bueno|porfa|por favor|y|este|pues|ok|va)\s+)*(?:muestrame|muestra|ensename|ensena|abre|abreme|ve a|vete a|llevame a|quiero ver|dejame ver|ver|pon|ponme|mira|revisa)\s+/

/** "Muéstrame ayer" → la ruta del día y qué decir; null si no es pedir ver un día. */
export function viewDayRoute(folded: string, now: Date): { to: string; say: string } | null {
  const verb = VIEW_VERB.exec(folded)
  if (!verb) return null
  const rest = folded.slice(verb[0].length).trim()
  // "La semana pasada", "la próxima semana": la semana de ese día (calendario, ?fecha=).
  const week = /^(?:mi |la )?semana (pasada|anterior|que viene|siguiente)$|^(?:mi |la )?(proxima|siguiente|otra) semana$/.exec(rest)
  if (week) {
    const back = week[1] === 'pasada' || week[1] === 'anterior'
    return { to: `/semana?fecha=${dayKey(addDays(startOfDay(now), back ? -7 : 7))}`, say: back ? 'Así fue tu semana pasada' : 'Así va tu próxima semana' }
  }
  const day = resolveDay(rest, now)
  return day ? { to: `/dia/${dayKey(day.date)}`, say: day.say } : null
}
