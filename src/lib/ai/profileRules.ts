import type { Place, PlaceKind, ProfileUpdate, LocationTrigger } from '../types'
import { dayKey, addDays, startOfDay } from '../dates'
import { dayFromText, normalizeText } from '../parser'
import { sameName } from '../profile'
import { uid } from '../id'

/**
 * Reglas deterministas de perfil y restricciones (docs/04-ia.md §2.2) que el intérprete no
 * tenía. Se aplican **antes** del intérprete y consumen el texto que reconocen; lo que
 * queda pasa al intérprete de siempre (que ya entiende el coche en el taller, "no puedo
 * después de las 8", la meta de sueño, la hora de despertar, la edad y los límites de un
 * recurso).
 */

export type ProfileRuleCode =
  | 'recordatorio_lugar'
  | 'dia_bloqueado'
  | 'vacaciones'
  | 'no_antes_de'
  | 'no_despues_de'
  | 'sin_transporte_hoy'
  | 'meta_sueno'
  | 'registro_sueno'
  | 'ventana_sueno'
  | 'edad'
  | 'nombre'

export interface ProfileRulesResult {
  updates: ProfileUpdate[]
  /** Lo que no se consumió (va al intérprete). Vacío si todo era de perfil. */
  rest: string
  matched: ProfileRuleCode[]
}

const DAY = '(lunes|martes|miercoles|jueves|viernes|sabado|domingo)'
const HOUR = '(\\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)(?::(\\d{2}))?(?:\\s+y\\s+(media|cuarto))?'
const MERIDIEM = '(?:\\s+(?:de|por|en)\\s+la\\s+(manana|tarde|noche)|\\s*(am|pm))?'
const WORDS: Record<string, number> = {
  una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
}
const MONTHS: Record<string, number> = {
  enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7, septiembre: 8, octubre: 9,
  noviembre: 10, diciembre: 11,
}
const WEEKDAYS: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 }

function hourOf(token: string): number {
  return /^\d+$/.test(token) ? Number(token) : WORDS[token]
}

/** Hora con "de la tarde/noche": sin indicación, 1 a 7 es de la tarde (como el intérprete). */
function clock(hourToken: string, minuteToken?: string, extra?: string, word?: string, ampm?: string, evening = false): number | null {
  let hour = hourOf(hourToken)
  const minutes = Number(minuteToken ?? 0) + (extra === 'media' ? 30 : extra === 'cuarto' ? 15 : 0)
  if (hour > 23 || minutes > 59) return null
  const meridiem = word ?? ampm
  if (meridiem === 'tarde' || meridiem === 'noche' || meridiem === 'pm') {
    if (hour < 12) hour += 12
  } else if (meridiem === 'manana' || meridiem === 'am') {
    if (hour === 12) hour = 0
  } else if (evening) {
    // "Me duermo a las 11" es de noche; "a las 12" es medianoche; "a la 1" es de madrugada.
    if (hour >= 7 && hour < 12) hour += 12
    else if (hour === 12) hour = 0
  } else if (hour >= 1 && hour <= 7) {
    hour += 12
  }
  return (hour % 24) * 60 + minutes
}

const PLACE_WORDS: Array<[PlaceKind, string[]]> = [
  ['gimnasio', ['gimnasio', 'gym', 'alberca']],
  ['escuela', ['escuela', 'universidad', 'uni', 'facultad', 'prepa', 'colegio', 'biblioteca']],
  ['trabajo', ['trabajo', 'oficina', 'chamba']],
  ['casa', ['casa']],
  ['tienda', ['tienda', 'super', 'supermercado', 'mercado', 'panaderia', 'farmacia', 'tortilleria', 'papeleria', 'ferreteria', 'tianguis', 'oxxo']],
]

function kindOf(norm: string): PlaceKind {
  for (const [kind, words] of PLACE_WORDS) if (words.some((word) => new RegExp(`\\b${word}\\b`).test(norm))) return kind
  return 'otro'
}

/** Quita artículos y pone mayúscula: "la panadería" → "Panadería". */
function placeName(raw: string): string {
  const clean = raw
    .replace(/^(el|la|los|las|mi|mis|un|una)\s+/i, '')
    .replace(/[.,;!?¡¿]+$/, '')
    .trim()
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

function cleanReminder(raw: string): string {
  return raw.replace(/^(que\s+)/i, '').replace(/[.,;!?¡¿]+$/, '').trim()
}

const TRIGGER_VERB = '(pase\\s+(?:cerca\\s+de(?:l)?|por(?:\\s+(?:el|la))?)|llegue\\s+(?:a(?:l)?)|este\\s+en|vaya\\s+(?:para|a(?:l)?|hacia))'

/** Fin de la cláusula: final, punto, o coma / "y" seguidos de otra tarea ("y mañana voy…"). */
const NEXT_TASK = '(?:manana|hoy|pasado|el\\s|este\\s|voy|tengo|necesito|luego|despues|tambien)'
const CLAUSE_END = `(?=\\s*(?:$|[.;]|,\\s*(?:y\\s+)?${NEXT_TASK}|\\s+y\\s+${NEXT_TASK}))`

function triggerOf(verb: string): LocationTrigger {
  if (verb.startsWith('pase')) return 'cerca'
  if (verb.startsWith('vaya')) return 'en_ruta'
  return 'en'
}

/** Busca un lugar guardado por nombre o por tipo (una tienda cualquiera no es "la panadería"). */
function findPlace(places: Place[], name: string, kind: PlaceKind): Place | undefined {
  const byName = places.find((place) => sameName(place.name, name))
  if (byName) return byName
  if (kind === 'tienda' || kind === 'otro') return undefined
  const norm = normalizeText(name)
  return places.find((place) => place.kind === kind && norm === kind)
}

interface Consumer {
  text: string
  norm: string
  consume(start: number, end: number): void
}

function consumer(text: string): Consumer {
  const state = { text, norm: normalizeText(text) }
  return {
    get text() {
      return state.text
    },
    get norm() {
      return state.norm
    },
    consume(start, end) {
      const blank = ' '.repeat(end - start)
      state.text = state.text.slice(0, start) + blank + state.text.slice(end)
      state.norm = state.norm.slice(0, start) + blank + state.norm.slice(end)
    },
  }
}

/** Fecha de "el 20 de diciembre" (o del mismo mes que `fallbackMonth`). */
function dateOf(day: number, month: number | undefined, now: Date): Date | null {
  const today = startOfDay(now)
  const value = month ?? today.getMonth()
  let date = new Date(today.getFullYear(), value, day)
  if (date.getTime() < today.getTime()) date = new Date(today.getFullYear() + 1, value, day)
  return date.getMonth() === value ? date : null
}

/** Días de "los fines de semana", "los lunes y miércoles", "entre semana". */
function daysOf(norm: string): number[] | null {
  if (/fines? de semana/.test(norm)) return [0, 6]
  if (/entre semana/.test(norm)) return [1, 2, 3, 4, 5]
  const found = [...norm.matchAll(new RegExp(`\\b${DAY}\\b`, 'g'))].map((match) => WEEKDAYS[match[1]])
  return found.length > 0 ? [...new Set(found)] : null
}

/** Fechas de los próximos `horizon` días que caen en `days`. */
function upcoming(days: number[], now: Date, horizon = 28): string[] {
  const out: string[] = []
  for (let offset = 0; offset < horizon; offset += 1) {
    const date = addDays(startOfDay(now), offset)
    if (days.includes(date.getDay())) out.push(dayKey(date))
  }
  return out
}

export function applyProfileRules(text: string, now: Date = new Date(), places: Place[] = []): ProfileRulesResult {
  const input = consumer(text.normalize('NFC'))
  const updates: ProfileUpdate[] = []
  const matched: ProfileRuleCode[] = []

  // recordatorio_lugar: "recuérdame el pan cuando pase cerca de la panadería" (y al revés).
  const reminderPatterns: Array<{ regex: RegExp; textGroup: number; verbGroup: number; placeGroup: number }> = [
    {
      regex: new RegExp(`\\b(?:recuerdame|acuerdame de|avisame de)\\s+(.+?),?\\s+(?:cuando|al)\\s+${TRIGGER_VERB}\\s+(.+?)${CLAUSE_END}`),
      textGroup: 1,
      verbGroup: 2,
      placeGroup: 3,
    },
    {
      regex: new RegExp(`\\b(?:cuando|al)\\s+${TRIGGER_VERB}\\s+(.+?),?\\s+(?:recuerdame|acuerdame de|avisame de)\\s+(.+?)${CLAUSE_END}`),
      textGroup: 3,
      verbGroup: 1,
      placeGroup: 2,
    },
  ]
  for (const pattern of reminderPatterns) {
    const match = input.norm.match(pattern.regex)
    if (!match || match.index === undefined) continue
    const original = (group: number) => {
      const value = match[group]
      const start = match.index! + match[0].indexOf(value)
      return input.text.slice(start, start + value.length)
    }
    const name = placeName(original(pattern.placeGroup))
    const reminder = cleanReminder(original(pattern.textGroup))
    if (!name || !reminder) continue
    const kind = kindOf(normalizeText(name))
    const known = findPlace(places, name, kind)
    updates.push({
      kind: 'recordatorio-lugar',
      text: reminder.charAt(0).toUpperCase() + reminder.slice(1),
      placeName: known?.name ?? name,
      placeKind: known?.kind ?? kind,
      trigger: triggerOf(match[pattern.verbGroup]),
      placeId: known?.id ?? uid('place'),
    })
    matched.push('recordatorio_lugar')
    input.consume(match.index, match.index + match[0].length)
    break
  }

  // vacaciones: "del 20 al 24 de diciembre me voy de vacaciones, no planees nada".
  const range = input.norm.match(
    /\bdel\s+(\d{1,2})(?:\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre))?\s+al\s+(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b[^.]*?(?:vacaciones|no planees nada|no me pongas nada|no puedo|no voy a estar|estoy fuera)(?:[,\s]+(?:no planees nada|no me pongas nada))?/,
  )
  if (range && range.index !== undefined) {
    const endMonth = MONTHS[range[4]]
    const startMonth = range[2] ? MONTHS[range[2]] : endMonth
    const start = dateOf(Number(range[1]), startMonth, now)
    const end = dateOf(Number(range[3]), endMonth, now)
    if (start && end && end.getTime() >= start.getTime()) {
      for (let date = start; date.getTime() <= end.getTime() && updates.length < 60; date = addDays(date, 1)) {
        updates.push({ kind: 'bloqueo-dia', date: dayKey(date) })
      }
      matched.push('vacaciones')
      input.consume(range.index, range.index + range[0].length)
    }
  }

  // dia_bloqueado: "el sábado no puedo", "mañana no puedo nada".
  const blocked = input.norm.match(
    new RegExp(`(?:^|[,.;]\\s*|\\by\\s+)((?:el\\s+|este\\s+)?${DAY}|pasado manana|manana|hoy)\\s+no\\s+(?:puedo|podre|voy a poder)(?:\\s+nada)?\\s*(?=$|[,.;]|\\by\\b)`),
  )
  if (blocked && blocked.index !== undefined) {
    const day = dayFromText(blocked[1], now)
    if (day) {
      updates.push({ kind: 'bloqueo-dia', date: dayKey(day.date) })
      matched.push('dia_bloqueado')
      input.consume(blocked.index, blocked.index + blocked[0].length)
    }
  }

  // no_antes_de / no_despues_de con días: "nada antes de las 10 los fines de semana".
  const window = input.norm.match(
    new RegExp(`\\b(?:no me pongas |no planees )?nada\\s+(antes|despues)\\s+de\\s+las?\\s+${HOUR}${MERIDIEM}((?:\\s+(?:esta semana|los?\\s+[a-z ]+?|entre semana))?)\\s*(?=$|[,.;])`),
  )
  if (window && window.index !== undefined) {
    const before = window[1] === 'antes'
    const minutes = clock(window[2], window[3], window[4], window[5], window[6], !before)
    if (minutes !== null) {
      const tail = window[7] ?? ''
      const days = daysOf(tail)
      const dates = days ? upcoming(days, now) : /esta semana/.test(tail) ? upcoming([0, 1, 2, 3, 4, 5, 6], now, 7) : [dayKey(now)]
      for (const date of dates) {
        updates.push(before ? { kind: 'disponibilidad-dia', date, startMin: minutes } : { kind: 'disponibilidad-dia', date, endMin: minutes })
      }
      matched.push(before ? 'no_antes_de' : 'no_despues_de')
      input.consume(window.index, window.index + window[0].length)
    }
  }

  // sin_transporte_hoy: "hoy no tengo coche".
  const noCar = input.norm.match(/\bhoy\s+no\s+tengo\s+(coche|carro|auto|moto|bici)\b/)
  if (noCar && noCar.index !== undefined) {
    const mode = noCar[1] === 'moto' ? 'moto' : noCar[1] === 'bici' ? 'bici' : 'coche'
    updates.push({
      kind: 'transporte',
      mode,
      available: false,
      until: startOfDay(addDays(now, 1)).toISOString(),
      note: 'hoy no',
    })
    matched.push('sin_transporte_hoy')
    input.consume(noCar.index, noCar.index + noCar[0].length)
  }

  // Sueño: "quiero dormir 8 horas" (meta) y "duermo como 6 horas" (registro de anoche).
  const hours = '(\\d{1,2}(?:[.,]\\d)?|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\\s*(?:horas?)?(\\s+y\\s+media)?'
  const toMinutes = (token: string, half?: string) =>
    Math.round((/^\d/.test(token) ? Number(token.replace(',', '.')) : WORDS[token]) * 60) + (half ? 30 : 0)
  const target = input.norm.match(new RegExp(`\\b(?:pero\\s+)?(?:quiero|necesito|debo|me gustaria)\\s+dormir\\s+(?:unas\\s+|como\\s+)?${hours}`))
  if (target && target.index !== undefined) {
    const minutes = toMinutes(target[1], target[2])
    if (minutes >= 180 && minutes <= 840) {
      updates.push({ kind: 'sueno', sleepTargetMin: minutes })
      matched.push('meta_sueno')
      input.consume(target.index, target.index + target[0].length)
    }
  }
  const slept = input.norm.match(new RegExp(`\\b(?:duermo|dormi|he dormido)\\s+(?:unas\\s+|como\\s+|solo\\s+)?${hours}`))
  if (slept && slept.index !== undefined) {
    const minutes = toMinutes(slept[1], slept[2])
    if (minutes >= 60 && minutes <= 840) {
      updates.push({ kind: 'registro-sueno', date: dayKey(now), minutes })
      matched.push('registro_sueno')
      input.consume(slept.index, slept.index + slept[0].length)
    }
  }

  // ventana_sueno: "me duermo a las 11" (de noche).
  const bed = input.norm.match(new RegExp(`\\bme\\s+(?:duermo|acuesto|voy a dormir)\\s+(?:como\\s+)?a\\s+las?\\s+${HOUR}${MERIDIEM}`))
  if (bed && bed.index !== undefined) {
    const minutes = clock(bed[1], bed[2], bed[3], bed[4], bed[5], true)
    if (minutes !== null) {
      updates.push({ kind: 'dormir', bedtimeMin: minutes })
      matched.push('ventana_sueno')
      input.consume(bed.index, bed.index + bed[0].length)
    }
  }

  // edad: "tengo 22 años" (13 a 120, docs §2.2).
  const age = input.norm.match(/\btengo\s+(\d{1,3})\s+anos\b/)
  if (age && age.index !== undefined) {
    const value = Number(age[1])
    if (value >= 13 && value <= 120) updates.push({ kind: 'edad', age: value })
    matched.push('edad')
    input.consume(age.index, age.index + age[0].length)
  }

  // nombre: "me llamo Ana Sofía" (una o dos palabras con mayúscula, en el texto original).
  const name = input.text.match(/\b(?:[Mm]e llamo|[Mm]i nombre es)\s+(\p{Lu}[\p{Ll}]+(?:\s+\p{Lu}[\p{Ll}]+)?)/u)
  if (name && name.index !== undefined) {
    updates.push({ kind: 'nombre', name: name[1] })
    matched.push('nombre')
    input.consume(name.index, name.index + name[0].length)
  }

  // Lo que queda: sin conectores sueltos ni puntuación.
  const rest = input.text
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;.y]+|[\s,;.]+$/g, '')
    .replace(/^(?:pero|y|e|tambien|ademas|ah|ok)\s+/i, '')
    .replace(/(?:^|\s)(?:pero|y|e)\s*$/i, '')
    .trim()
  const meaningful = normalizeText(rest).replace(/\b(pero|y|e|que|tambien|ademas|porfa|por favor|gracias)\b/g, '').replace(/[^a-z0-9ñ]/g, '')
  return { updates, rest: meaningful.length >= 3 ? rest : '', matched }
}
