import type { Category, PlaceKind, Priority, TransportModeId } from '../types'
import type { Meal } from '../meals'
import { transportIn } from '../placesVoice'
import { parseVoiceCommands, type VoiceIntent } from './commands'
import { dayFromText } from '../parser'
import { dayKey } from '../dates'

/**
 * Órdenes de la app que solo escribe Haiku (docs/04 §2c): con ellas Aura controla toda la app
 * además de lo que ya hacían las reglas (mover, borrar, metas…). Tienen una forma fija, así que
 * leerlas es seguro; nunca salen de lo que dice la persona sin pasar por Haiku.
 *
 *   anota: <frase>                           → una tarea o recordatorio nuevo (hoja de captura)
 *   duración de <tarea>: <N> minutos         → cambia cuánto dura
 *   categoría de <tarea>: <categoría>        → escuela, trabajo, salud, personal o deporte
 *   prioridad de <tarea>: <alta|media|baja>
 *   descripción de <tarea>: <texto>          → la descripción (se agrega a la que tenga)
 *   comidas: Desayuno 08:00, Comida 14:30…   → tus comidas de todos los días
 *   sueño: me duermo 23:00, me levanto 07:00 → tu horario de sueño (una o las dos)
 *   horario: de 09:00 a 18:00 los lunes, martes… → tu horario libre para acomodar
 *   pausa|reanuda|borra la meta <nombre>
 *   lugar: <nombre> (<tipo>)                 → un lugar nuevo (casa, escuela, trabajo, gimnasio, tienda, otro)
 *   voy a <lugar> en <medio>                 → en qué vas a ese lugar
 *   dirección de <lugar>: <búsqueda>         → busca la dirección en el mapa y pregunta "¿es este?"
 */
export type AppOrder =
  | { op: 'anota'; text: string }
  | { op: 'tarea'; query: string; patch: { durationMin?: number; category?: Category; priority?: Priority; notes?: string } }
  | { op: 'comidas'; meals: Meal[] }
  | { op: 'sueno'; bedtimeMin?: number; wakeMin?: number }
  | { op: 'horario'; startMin?: number; endMin?: number; days?: number[] }
  | { op: 'meta'; query: string; action: 'pausa' | 'reanuda' | 'borra' }
  | { op: 'lugar'; name: string; kind: PlaceKind }
  | { op: 'viaje'; place: string; mode: TransportModeId }
  /** "dirección de <lugar>: <lo que hay que buscar>": se busca en el mapa y se pregunta "¿es este?". */
  | { op: 'direccion'; place: string; query: string }
  /** La que eligió de lo que encontró el mapa (no la escribe Haiku: sale de la pregunta). */
  | { op: 'direccion-elegida'; placeId: string; suggestionId: string; token: string; text: string }

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const CATEGORIES: Category[] = ['escuela', 'trabajo', 'salud', 'personal', 'deporte']
const PLACE_KINDS: PlaceKind[] = ['casa', 'escuela', 'trabajo', 'gimnasio', 'tienda', 'otro']
const WEEKDAYS: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 }

/** "08:00", "8:30", "20:00" → minutos del día. */
function clock(text: string): number | undefined {
  const match = /^(\d{1,2})(?::(\d{2}))?$/.exec(text.trim())
  if (!match) return undefined
  const minutes = Number(match[1]) * 60 + Number(match[2] ?? 0)
  return minutes >= 0 && minutes < 24 * 60 ? minutes : undefined
}

/** Cuánto dura cada comida si no se dice. */
function mealDuration(label: string): number {
  const folded = fold(label)
  if (/colacion|snack|merienda/.test(folded)) return 15
  if (/desayuno/.test(folded)) return 30
  if (/cena/.test(folded)) return 45
  return 60
}

/** Lee una orden de Haiku; null si no es de estas (entonces la leen las reglas de siempre). */
export function parseAppOrder(order: string): AppOrder | null {
  const text = order.trim()
  const folded = fold(text)

  const address = /^direcci[oó]n\s+de\s+(.+?)\s*:\s*(.+)$/i.exec(text)
  if (address) return { op: 'direccion', place: address[1].replace(/^(?:la|el|mi)\s+/i, '').trim(), query: address[2].trim() }

  const note = /^anota\s*:\s*(.+)$/i.exec(text)
  if (note) return { op: 'anota', text: note[1].trim() }

  const field = /^(duracion|categoria|prioridad|descripcion)\s+de\s+(.+?)\s*:\s*(.+)$/.exec(folded)
  if (field) {
    // El título y la descripción, con sus acentos: del original.
    const original = /^\S+\s+de\s+(.+?)\s*:\s*(.+)$/i.exec(text)
    const query = original?.[1].trim() ?? field[2]
    const value = field[3].trim()
    if (field[1] === 'duracion') {
      const minutes = /(\d+(?:\.\d+)?)\s*(h|hora|horas|min|minutos)?/.exec(value)
      if (!minutes) return null
      const amount = Number(minutes[1]) * (/^h/.test(minutes[2] ?? '') ? 60 : 1)
      return amount >= 5 && amount <= 16 * 60 ? { op: 'tarea', query, patch: { durationMin: Math.round(amount) } } : null
    }
    if (field[1] === 'categoria') {
      const category = CATEGORIES.find((item) => value.startsWith(item))
      return category ? { op: 'tarea', query, patch: { category } } : null
    }
    if (field[1] === 'prioridad') {
      const priority = (['alta', 'media', 'baja'] as Priority[]).find((item) => value.startsWith(item))
      return priority ? { op: 'tarea', query, patch: { priority } } : null
    }
    const notes = original?.[2].trim() ?? value
    return notes ? { op: 'tarea', query, patch: { notes } } : null
  }

  const meals = /^comidas\s*:\s*(.+)$/i.exec(text)
  if (meals) {
    const list: Meal[] = []
    for (const part of meals[1].split(/\s*,\s*|\s+y\s+/)) {
      const match = /^(.+?)\s+(?:a las\s+)?(\d{1,2}(?::\d{2})?)$/i.exec(part.trim())
      const start = match ? clock(match[2]) : undefined
      if (!match || start === undefined) continue
      const label = match[1].trim().replace(/^\w/, (letter) => letter.toLocaleUpperCase('es-MX'))
      list.push({ label, startMin: start, durationMin: mealDuration(label) })
    }
    return list.length ? { op: 'comidas', meals: list.sort((a, b) => a.startMin - b.startMin) } : null
  }

  const sleep = /^sueno\s*:\s*(.+)$/.exec(folded)
  if (sleep) {
    const bed = /me duermo\s+(?:a las\s+)?(\d{1,2}(?::\d{2})?)/.exec(sleep[1])
    const wake = /me levanto\s+(?:a las\s+)?(\d{1,2}(?::\d{2})?)/.exec(sleep[1])
    const result: AppOrder = { op: 'sueno' }
    if (bed) result.bedtimeMin = clock(bed[1])
    if (wake) result.wakeMin = clock(wake[1])
    return result.bedtimeMin !== undefined || result.wakeMin !== undefined ? result : null
  }

  const schedule = /^horario\s*:\s*(.+)$/.exec(folded)
  if (schedule) {
    const range = /de\s+(\d{1,2}(?::\d{2})?)\s+a\s+(\d{1,2}(?::\d{2})?)/.exec(schedule[1])
    const days = Object.entries(WEEKDAYS)
      .filter(([name]) => new RegExp(`\\b${name}`).test(schedule[1]))
      .map(([, day]) => day)
      .sort((a, b) => a - b)
    const result: AppOrder = { op: 'horario' }
    if (range) Object.assign(result, { startMin: clock(range[1]), endMin: clock(range[2]) })
    if (/\bentre semana\b/.test(schedule[1])) result.days = [1, 2, 3, 4, 5]
    else if (/\btodos los dias\b/.test(schedule[1])) result.days = [0, 1, 2, 3, 4, 5, 6]
    else if (days.length) result.days = days
    const valid = (result.startMin !== undefined && result.endMin !== undefined && result.endMin > result.startMin) || result.days
    return valid ? result : null
  }

  const goal = /^(pausa|reanuda|borra)\s+la\s+meta\s+(?:de\s+)?(.+)$/.exec(folded)
  if (goal) return { op: 'meta', action: goal[1] as 'pausa' | 'reanuda' | 'borra', query: goal[2].trim() }

  const place = /^lugar\s*:\s*(.+?)\s*\((\w+)\)\s*$/i.exec(text)
  if (place) {
    const kind = PLACE_KINDS.find((item) => fold(place[2]) === item) ?? 'otro'
    return { op: 'lugar', name: place[1].trim(), kind }
  }

  const trip = /^voy\s+a\s+(.+?)\s+(?:en|a)\s+(.+)$/i.exec(text)
  if (trip) {
    const mode = transportIn(trip[2])[0] ?? (/\bpie\b|caminando/.test(fold(trip[2])) ? 'pie' : undefined)
    if (mode) return { op: 'viaje', place: trip[1].replace(/^(?:la|el|mi)\s+/i, '').trim(), mode }
  }
  return null
}

const WEEKDAY_INDEX: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, 'miércoles': 3, jueves: 4, viernes: 5, sabado: 6, 'sábado': 6 }
const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/**
 * Haiku a veces escribe solo el nombre del día ("al miércoles") pensando en el más cercano,
 * contando hoy; las reglas lo leerían como el de la otra semana. Se cambia por su fecha
 * ("al 9 de diciembre", o "a hoy"). Una fecha "2026-12-09" también se escribe así.
 */
function withDates(order: string, now: Date): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const spell = (date: Date) => (date.getTime() === today.getTime() ? 'hoy' : `${date.getDate()} de ${MONTH_NAMES[date.getMonth()]}`)
  return order
    .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y: string, m: string, d: string) => spell(new Date(Number(y), Number(m) - 1, Number(d))))
    .replace(
      /\b(al|el|del|para el|hasta el|a)\s+(lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo)\b(?!\s+\d)(?!\s+(?:de la|que viene|pasado|próximo|proximo))/gi,
      (_, prep: string, name: string) => {
        const target = WEEKDAY_INDEX[name.toLowerCase()]
        let date = today
        while (date.getDay() !== target) date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)
        const spelled = spell(date)
        const lower = prep.toLowerCase()
        if (spelled === 'hoy') return lower === 'del' ? 'de hoy' : lower === 'al' || lower === 'a' ? 'a hoy' : 'hoy'
        return `${prep} ${spelled}`
      },
    )
}

const DAY_ABBR: Record<string, string> = { lun: 'lunes', mar: 'martes', mie: 'miércoles', mié: 'miércoles', jue: 'jueves', vie: 'viernes', sab: 'sábado', sáb: 'sábado', dom: 'domingo' }

/**
 * Lo que respondió Haiku como "comando" ("mueve X al jueves a las 17:00 ; anota: comprar pan")
 * en acciones de la app. Cada orden se lee con las mismas reglas de siempre o, si es de las que
 * solo escribe Haiku, con `parseAppOrder`. Lo nuevo ("anota:") va junto y al final. La usan el
 * asistente de voz y la medición con frases reales (evals/aura.eval.ts).
 */
export function ordersToIntents(text: string, now: Date = new Date()): VoiceIntent[] {
  const orders = text
    .split(/\s*;\s*|\n+/)
    .map((order) =>
      // "al vie a las 17:00" → "al viernes…": a veces Haiku abrevia el día.
      order
        .replace(/\b(al|el|del|para el|hasta el)\s+(lun|mar|mie|mié|jue|vie|sab|sáb|dom)\.?(?=\s|$)/gi, (_, prep: string, abbr: string) => `${prep} ${DAY_ABBR[abbr.toLowerCase()]}`)
        .trim(),
    )
    .map((order) => withDates(order, now))
    .filter(Boolean)
  const intents: VoiceIntent[] = []
  const notes: string[] = []
  for (const order of orders) {
    const app = parseAppOrder(order)
    if (app?.op === 'anota') {
      notes.push(app.text)
      continue
    }
    if (app) {
      intents.push({ kind: 'app', order: app })
      continue
    }
    const reorganize = /^reorganiza\s*:?\s*(.+)$/i.exec(order)
    if (reorganize) {
      intents.push({ kind: 'replan', text: reorganize[1], updates: [] })
      continue
    }
    // "el sábado no puedo": ese día libre (así lo escribe Haiku; las reglas lo piden con motivo).
    const blocked = /^((?:el\s+)?(?:hoy|mañana|manana|pasado mañana|lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo|\d{1,2} de [a-z]+))\s+no\s+(?:puedo|podré|podre)(?:\s+nada)?$/i.exec(order)
    const blockedDay = blocked ? dayFromText(blocked[1], now) : null
    if (blockedDay) {
      intents.push({ kind: 'day-change', updates: [{ kind: 'bloqueo-dia', date: dayKey(blockedDay.date) }] })
      continue
    }
    intents.push(...parseVoiceCommands(order, now).filter((item) => item.kind !== 'ai' && item.kind !== 'capture' && item.kind !== 'unknown'))
  }
  // "anota: ir al gimnasio el jueves ; duración de ir al gimnasio: 60 minutos": lo que se le
  // cambia a algo que apenas se va a anotar va dentro de la nota (antes se perdía: la tarea aún
  // no existía cuando se buscaba).
  const merged = intents.filter((intent) => {
    if (intent.kind !== 'app' || intent.order.op !== 'tarea') return true
    const { query, patch } = intent.order
    const index = notes.findIndex((note) => sameThing(note, query))
    if (index < 0) return true
    const extra = [
      patch.durationMin ? `dura ${patch.durationMin} minutos` : null,
      patch.priority ? `prioridad ${patch.priority}` : null,
      patch.category ? `es de ${patch.category}` : null,
      patch.notes ? `descripción: ${patch.notes}` : null,
    ].filter(Boolean)
    notes[index] = `${notes[index]}, ${extra.join(', ')}`
    return false
  })
  if (notes.length) merged.push({ kind: 'app', order: { op: 'anota', text: notes.join('. ') } })
  return merged
}

/** ¿La nota habla de esa tarea? ("ir al gimnasio jueves 18:00" y "ir al gimnasio"). */
function sameThing(note: string, query: string): boolean {
  const words = fold(query)
    .split(' ')
    .filter((word) => word.length > 3)
  const text = fold(note)
  return words.length > 0 && words.every((word) => text.includes(word))
}
