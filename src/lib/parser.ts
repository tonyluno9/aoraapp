import type {
  Attendance,
  Category,
  Place,
  PlaceKind,
  Priority,
  ProfileUpdate,
  RecurrenceRule,
  Resource,
  TransportModeId,
} from './types'
import { addDays, atMinutes, dayKey, differenceInCalendarDays, startOfDay } from './dates'
import { uid } from './id'
import { occursOn } from './recurrence'

export interface ParsedTask {
  id: string
  title: string
  /** Nota para la tarea ("Le puse más tiempo: lo de 'ensayo' te toma 1.5 veces…"). */
  notes?: string
  category: Category
  priority: Priority
  durationMin: number
  /** ISO cuando la frase trae día y hora. */
  scheduledAt: string | null
  /** ISO cuando la frase trae fecha límite o solo un día. */
  deadline: string | null
  /** ISO del día que dijo la persona ("mañana", "el jueves") sin hora: la tarea va ese día. */
  preferredDay: string | null
  /** Fragmento original del que salió la tarea. */
  raw: string
  /** Lugar guardado que se mencionó ("al gimnasio"). */
  placeId?: string
  /**
   * El nombre con que lo dijiste si es otro ("a la Facultad de Ingeniería" → tu Escuela): al
   * guardar la tarea se queda como apodo del lugar y la próxima vez se reconoce directo.
   */
  placeAlias?: string
  /** 'desatendida' cuando una máquina trabaja sola (imprimir, lavadora, render…). */
  attendance?: Attendance
  setupMin?: number
  teardownMin?: number
  /** Recurso guardado que se mencionó ("con Claude", "en la impresora"). */
  resourceId?: string
  /** Repetición que entendió la IA ("cada martes"). */
  recurrenceRule?: RecurrenceRule
  /** "Recuérdame…": avisar estos minutos antes (0 = a la hora). */
  reminderMin?: number
}

/** Quita acentos sin cambiar la longitud del texto, para poder mapear índices. */
function normalize(text: string): string {
  const from = 'áàäâéèëêíìïîóòöôúùüûñÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑ'
  const to = 'aaaaeeeeiiiioooouuuunAAAAEEEEIIIIOOOOUUUUN'
  let result = ''
  for (const char of text.toLowerCase()) {
    const index = from.indexOf(char)
    result += index >= 0 ? to[index] : char
  }
  return result
}

const WEEKDAYS: Record<string, number> = {
  domingo: 0,
  lunes: 1,
  martes: 2,
  miercoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
}

const MONTHS: Record<string, number> = {
  enero: 0,
  febrero: 1,
  marzo: 2,
  abril: 3,
  mayo: 4,
  junio: 5,
  julio: 6,
  agosto: 7,
  septiembre: 8,
  octubre: 9,
  noviembre: 10,
  diciembre: 11,
}

const NUMBER_WORDS: Record<string, number> = {
  una: 1,
  uno: 1,
  un: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
}

const CATEGORY_KEYWORDS: Array<[Category, string[]]> = [
  [
    'escuela',
    [
      'examen',
      'tarea',
      'clase',
      'reporte',
      'practica',
      'ensayo',
      'materia',
      'escuela',
      'universidad',
      'calculo',
      'fisica',
      'quimica',
      'etica',
      'diapositivas',
      'exposicion',
      'tesis',
      'estudiar',
      'apuntes',
      'maestro',
      'profesor',
    ],
  ],
  [
    'trabajo',
    [
      'junta',
      'cliente',
      'turno',
      'trabajo',
      'jefe',
      'oficina',
      'reunion',
      'propuesta',
      'entrevista',
      'chamba',
      'nomina',
      'encargo',
      'pedido',
      'factura',
      'cotizacion',
      // Negocio propio, ventas y dar clases o asesorías (personas de las pruebas nocturnas).
      'negocio',
      'clientes',
      'pedidos',
      'ventas',
      'venta',
      'inventario',
      'proveedor',
      'proveedores',
      'cobrar',
      'cobranza',
      'facturas',
      'empresa',
      'asesoria',
      'asesorias',
      'calificar',
      'alumnos',
      'planeacion',
    ],
  ],
  [
    'salud',
    ['dentista', 'doctor', 'doctora', 'medico', 'cita', 'consulta', 'consultorio', 'clinica', 'hospital', 'analisis', 'terapia', 'psicologo', 'vacuna'],
  ],
  [
    'deporte',
    ['entrenamiento', 'entrenar', 'gimnasio', 'correr', 'natacion', 'futbol', 'bici', 'yoga', 'partido', 'rutina'],
  ],
]

const DURATION_BY_VERB: Array<[string, number]> = [
  ['estudiar', 120],
  ['examen', 120],
  // Eventos que no son de media hora.
  ['boda', 300],
  ['fiesta', 180],
  ['cumpleanos', 180],
  ['concierto', 180],
  ['cine', 150],
  ['partido', 120],
  ['inventario', 120],
  ['comida', 90],
  ['cena', 90],
  ['asesoria', 60],
  ['clase', 60],
  ['entrenamiento', 90],
  ['entrenar', 90],
  ['gimnasio', 90],
  ['natacion', 90],
  ['correr', 60],
  ['terminar', 90],
  ['escribir', 90],
  ['preparar', 60],
  ['revisar', 60],
  ['leer', 60],
  ['junta', 60],
  ['reunion', 60],
  ['cita', 60],
  ['dentista', 60],
  ['doctor', 60],
  ['medico', 60],
  ['renovar', 60],
  ['comprar', 60],
  ['despensa', 60],
  ['entregar', 45],
  ['limpiar', 45],
  ['cocinar', 45],
  ['pagar', 20],
  ['llamar', 15],
  ['hablar', 15],
]

// "Tengo que" y "hay que" son formas normales de hablar en español, no señales de urgencia.
const HIGH_PRIORITY = /\burgente\b|\bsin falta\b|\bimportante\b|\bno puedo faltar\b|\bya mismo\b/
const LOW_PRIORITY = /\bcuando pueda\b|\balgun dia\b|\bsin prisa\b|\bsi me da tiempo\b/
const DEADLINE_PREFIX = /^(del|de la|para el|para la|para|antes del|antes de)$/

interface Span {
  start: number
  end: number
}

class Fragment {
  readonly raw: string
  /** Normalizado completo, para detectar palabras clave. */
  readonly norm: string
  /** Normalizado con los tramos ya interpretados en blanco. */
  private work: string
  private spans: Span[] = []

  constructor(raw: string) {
    // NFC: una "ñ" escrita como n + tilde combinada se vuelve un solo carácter.
    this.raw = raw.normalize('NFC').trim()
    this.norm = normalize(this.raw)
    this.work = this.norm
  }

  consume(match: RegExpMatchArray): void {
    if (match.index === undefined) return
    const start = match.index
    const end = start + match[0].length
    this.spans.push({ start, end })
    this.work =
      this.work.slice(0, start) + ' '.repeat(end - start) + this.work.slice(end)
  }

  /** Texto original sin los tramos ya interpretados. */
  rest(): string {
    if (this.spans.length === 0) return this.raw
    const chars = this.raw.split('')
    for (const span of this.spans) {
      for (let index = span.start; index < span.end; index += 1) chars[index] = ' '
    }
    return chars.join('').replace(/\s+/g, ' ').trim()
  }

  find(pattern: RegExp): RegExpMatchArray | null {
    const match = this.work.match(pattern)
    return match && match.index !== undefined ? match : null
  }
}

function nextWeekday(from: Date, weekday: number, allowToday: boolean): Date {
  const base = startOfDay(from)
  const diff = (weekday - base.getDay() + 7) % 7
  if (diff === 0 && !allowToday) return addDays(base, 7)
  return addDays(base, diff)
}

interface DayResult {
  date: Date
  isDeadline: boolean
}

function extractDay(fragment: Fragment, now: Date): DayResult | null {
  const today = startOfDay(now)

  const pastTomorrow = fragment.find(/\bpasado manana\b/)
  if (pastTomorrow) {
    fragment.consume(pastTomorrow)
    return { date: addDays(today, 2), isDeadline: false }
  }

  const tomorrow = fragment.find(/\bmanana\b/)
  if (tomorrow) {
    fragment.consume(tomorrow)
    return { date: addDays(today, 1), isDeadline: false }
  }

  const todayMatch = fragment.find(/\bhoy\b/)
  if (todayMatch) {
    fragment.consume(todayMatch)
    return { date: today, isDeadline: false }
  }

  const nextWeek = fragment.find(/\b(la proxima semana|la semana que entra|la otra semana)\b/)
  if (nextWeek) {
    fragment.consume(nextWeek)
    return { date: nextWeekday(addDays(today, 1), 1, true), isDeadline: false }
  }

  const explicitDate = fragment.find(
    /\b(?:(del|para el|antes del|el|este|proximo)\s+)?(\d{1,2}) de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/,
  )
  if (explicitDate) {
    fragment.consume(explicitDate)
    const day = Number(explicitDate[2])
    const month = MONTHS[explicitDate[3]]
    let date = new Date(today.getFullYear(), month, day)
    if (date.getTime() < today.getTime()) date = new Date(today.getFullYear() + 1, month, day)
    // "31 de febrero" no existe: no lo convertimos en marzo.
    if (date.getMonth() === month && date.getDate() === day) {
      return { date, isDeadline: DEADLINE_PREFIX.test(explicitDate[1] ?? '') }
    }
  }

  const weekdayMatch = fragment.find(
    /\b(?:(del|de la|para el|para la|para|antes del|antes de|el|este|proximo|la proxima)\s+)?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/,
  )
  if (weekdayMatch) {
    fragment.consume(weekdayMatch)
    const isDeadline = DEADLINE_PREFIX.test(weekdayMatch[1] ?? '')
    // "El viernes" dicho un viernes es el de la próxima semana; "este viernes" sí es hoy.
    return {
      date: nextWeekday(today, WEEKDAYS[weekdayMatch[2]], weekdayMatch[1] === 'este'),
      isDeadline,
    }
  }

  const inDays = fragment.find(/\ben (\d+) dias?\b/)
  if (inDays) {
    fragment.consume(inDays)
    return { date: addDays(today, Number(inDays[1])), isDeadline: false }
  }

  return null
}

function extractTime(fragment: Fragment): number | null {
  const digits = fragment.find(
    /\b(?:a|desde) la(?:s)? (\d{1,2})(?::(\d{2}))?(?: y (media|cuarto))?\s*(?:(?:de|por|en) la (manana|tarde|noche)|(am|pm))?/,
  )
  if (digits) {
    const hour = Number(digits[1])
    const minutes = Number(digits[2] ?? 0)
    // "a las 25" no es una hora: se deja en el texto en lugar de inventar una.
    if (hour > 23 || minutes > 59) return null
    fragment.consume(digits)
    const extra = digits[3] === 'media' ? 30 : digits[3] === 'cuarto' ? 15 : 0
    const meridiem = digits[4] ?? digits[5]
    // "a las 07:00" con cero adelante es la hora tal cual (las 7 de la mañana).
    if (!meridiem && digits[1].startsWith('0')) return hour * 60 + minutes + extra
    return resolveHour(hour, minutes + extra, meridiem)
  }

  // "3:00 de la tarde", "15:30", "7:00": el dictado escribe así las horas dichas. Sin "tarde"
  // ni cero adelante, "3:00" se entiende como se diría (de 1 a 7, la tarde); "07:00" es tal cual.
  const clock = fragment.find(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?:\s*(?:(?:de|por|en) la (manana|tarde|noche)|(am|pm)))?/)
  if (clock) {
    fragment.consume(clock)
    const hour = Number(clock[1])
    const minutes = Number(clock[2])
    const meridiem = clock[3] ?? clock[4]
    if (meridiem || (!clock[1].startsWith('0') && hour <= 12)) return resolveHour(hour, minutes, meridiem)
    return hour * 60 + minutes
  }

  const words = fragment.find(
    /\ba la(?:s)? (una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)(?: y (media|cuarto))?\s*(?:(?:de|por|en) la (manana|tarde|noche))?/,
  )
  if (words) {
    fragment.consume(words)
    const minutes = words[2] === 'media' ? 30 : words[2] === 'cuarto' ? 15 : 0
    return resolveHour(NUMBER_WORDS[words[1]], minutes, words[3])
  }

  const noon = fragment.find(/\b(?:al |a )?mediodia\b/)
  if (noon) {
    fragment.consume(noon)
    return 12 * 60
  }

  const vague = fragment.find(/\b(?:por|en|de) la (manana|tarde|noche)\b/)
  if (vague) {
    fragment.consume(vague)
    if (vague[1] === 'manana') return 9 * 60
    if (vague[1] === 'tarde') return 16 * 60
    return 20 * 60
  }

  return null
}

function resolveHour(hour: number, minutes: number, meridiem?: string): number {
  let value = hour % 24
  if (meridiem === 'noche' && value === 12) {
    // "a las 12 de la noche" es medianoche.
    value = 0
  } else if (meridiem === 'tarde' || meridiem === 'noche' || meridiem === 'pm') {
    if (value < 12) value += 12
  } else if (meridiem === 'manana' || meridiem === 'am') {
    if (value === 12) value = 0
  } else if (value >= 1 && value <= 7) {
    // "a las cinco" sin más contexto es la tarde.
    value += 12
  }
  return value * 60 + minutes
}

function extractDuration(fragment: Fragment): number | null {
  // "Viajo a Monterrey todo el día": un día de trabajo entero, no media hora.
  const allDay = fragment.find(/\btodo el dia\b/)
  if (allDay) {
    fragment.consume(allDay)
    return 600
  }

  const halfHour = fragment.find(/\bmedia hora\b/)
  if (halfHour) {
    fragment.consume(halfHour)
    return 30
  }

  const quarter = fragment.find(/\bun cuarto de hora\b/)
  if (quarter) {
    fragment.consume(quarter)
    return 15
  }

  const wordAndHalf = fragment.find(
    /\b(una|un|dos|tres|cuatro|cinco|seis)\s+horas?\s+y\s+media\b/,
  )
  if (wordAndHalf) {
    fragment.consume(wordAndHalf)
    return NUMBER_WORDS[wordAndHalf[1]] * 60 + 30
  }

  const digitAndHalf = fragment.find(/\b(\d+)\s*horas?\s+y\s+media\b/)
  if (digitAndHalf) {
    fragment.consume(digitAndHalf)
    return Number(digitAndHalf[1]) * 60 + 30
  }

  const hourAndHalf = fragment.find(/\b(?:una\s+)?hora y media\b/)
  if (hourAndHalf) {
    fragment.consume(hourAndHalf)
    return 90
  }

  const digitHours = fragment.find(/\b(\d+(?:[.,]\d+)?)\s*(?:h\b|hrs?\b|horas?\b)/)
  if (digitHours) {
    fragment.consume(digitHours)
    return Math.round(Number(digitHours[1].replace(',', '.')) * 60)
  }

  const wordHours = fragment.find(
    /\b(una|un|dos|tres|cuatro|cinco|seis|siete|ocho)\s+horas?\b/,
  )
  if (wordHours) {
    fragment.consume(wordHours)
    return NUMBER_WORDS[wordHours[1]] * 60
  }

  const minutes = fragment.find(/\b(\d+)\s*(?:min\b|mins\b|minutos?\b)/)
  if (minutes) {
    fragment.consume(minutes)
    return Number(minutes[1])
  }

  const wordMinutes = fragment.find(
    /\b(diez|quince|veinte|treinta|cuarenta|cuarenta y cinco|sesenta)\s+minutos?\b/,
  )
  if (wordMinutes) {
    fragment.consume(wordMinutes)
    const table: Record<string, number> = {
      diez: 10,
      quince: 15,
      veinte: 20,
      treinta: 30,
      cuarenta: 40,
      'cuarenta y cinco': 45,
      sesenta: 60,
    }
    return table[wordMinutes[1]]
  }

  return null
}

/** La palabra clave debe empezar una palabra: "cita" y "citas" sí, "felicitar" no. */
function hasWord(norm: string, word: string): boolean {
  return new RegExp(`\\b${word}`).test(norm)
}

/** "agéndame una tarea de…", "ponme un recordatorio para…": el mando no dice de qué es la tarea. */
const COMMAND_META =
  /\b(?:agend\w*|anot\w*|apunt\w*|pon\w*|program\w*|cre\w*|agreg\w*|anad\w*|registr\w*|guard\w*)\s+(?:una?\s+)?(?:tarea|recordatorio|evento|pendiente|actividad|nota)\s+(?:de|para|que diga|sobre)\b/g

function detectCategory(rawNorm: string): Category {
  const norm = rawNorm.replace(COMMAND_META, ' ')
  for (const [category, keywords] of CATEGORY_KEYWORDS) {
    if (keywords.some((word) => hasWord(norm, word))) return category
  }
  return 'personal'
}

function estimateDuration(norm: string): number {
  for (const [word, minutes] of DURATION_BY_VERB) {
    if (hasWord(norm, word)) return minutes
  }
  return 30
}

function detectPriority(norm: string, deadline: Date | null, now: Date): Priority {
  if (HIGH_PRIORITY.test(norm)) return 'alta'
  if (LOW_PRIORITY.test(norm)) return 'baja'
  // Vence hoy o mañana: es de lo primero que hay que hacer.
  if (deadline && differenceInCalendarDays(deadline, now) <= 1) return 'alta'
  return 'media'
}

const FILLERS = [
  // Muletillas y cortesía del dictado: "oye", "ahora", "por favor".
  /^(?:oye|aura|ahora|bueno|okay|ok|porfa|por\s+favor|a\s+ver)[,\s]+/i,
  // "Quiero que me agendes…", "necesito que me pongas…": la petición no es parte del título.
  /^(?:quiero|necesito|me\s+gustar[ií]a|podr[ií]as|puedes)\s+(?:que\s+)?(?:me\s+)?/i,
  // Verbos de mando a la app: "agéndame", "anota", "apúntame", "ponme", "agrega", "crea"…
  /^(?:me\s+)?(?:ag[eé]nd(?:a|ame|ar|es|e|eme)|an[oó]t(?:a|ame|ar|es|e)|ap[uú]nt(?:a|ame|ar|es|e)|p[oó]n(?:me|ga|gas)?|pr[oó]gram(?:a|ame|ar|es|e)|cr[eé](?:a|ame|ar|es)|agr[eé]g(?:a|ame|ar|ues|ue)|a[nñ]ad(?:e|eme|ir|as)|registr(?:a|ame|ar|es)|guard(?:a|ame|ar|es)|mete(?:me)?)\s+/i,
  /^en\s+(?:el|mi)\s+(?:calendario|agenda)\s+/i,
  // "agrega a pendientes que…", "pon en mi lista…": a dónde va, no de qué es la tarea.
  /^(?:a|en)\s+(?:mis\s+|los\s+|mi\s+|la\s+|el\s+)?(?:pendientes|lista(?:\s+de\s+(?:pendientes|tareas|cosas))?|tareas|agenda|calendario)[,:\s]+(?:que\s+)?/i,
  // "una tarea de…", "un recordatorio para…", "un evento que diga…", "una tarea que sea…",
  // "una tarea llamada…", "una tarea con el nombre de…".
  /^(?:una?|el|la)\s+(?:nuev[ao]\s+)?(?:tarea|recordatorio|evento|pendiente|actividad|nota)\s+(?:de|para|sobre|que\s+(?:diga|dice|sea|se\s+llame|se\s+titule)|llamad[ao]|titulad[ao]|con\s+(?:el\s+)?(?:nombre|t[ií]tulo)(?:\s+de)?)\s+/i,
  // Artículo suelto al inicio: "una cita de trabajo" → "cita de trabajo".
  /^(?:una?)\s+/i,
  /^tengo que\s+/i,
  /^tengo\s+/i,
  /^necesito\s+/i,
  /^quiero\s+/i,
  /^debo\s+/i,
  /^hay que\s+/i,
  /^me toca\s+/i,
  // Con o sin acento ("recuérdame"): el mando de recordar no es parte del título.
  /^(?:(?:quiero|necesito)\s+)?que\s+me\s+(?:recuerdes|avises)(?:\s+(?:que|de))?\s+/i,
  /^recu[eé]rdame(?:\s+(?:que|de))?\s+/i,
  /^(?:recuerdes|avises)(?:\s+(?:que|de))?\s+/i,
  /^acu[eé]rdame(?:\s+(?:que|de))?\s+/i,
  /^av[ií]same(?:\s+(?:que|de|para))?\s+/i,
  /^(?:que\s+)?no\s+se\s+me\s+olvide(?:\s+(?:que|de))?\s+/i,
  /^no olvidar\s+/i,
  /^que\s+/i,
  /^de\s+/i,
  /^y\s+/i,
]

function cleanTitle(text: string): string {
  let title = text.replace(/\s+/g, ' ').trim()

  title = title
    .replace(/^voy al\b/i, 'ir al')
    .replace(/^voy a la\b/i, 'ir a la')
    .replace(/^voy a\b/i, 'ir a')
    .replace(/^ire al\b/i, 'ir al')
    // "Entrego el ensayo" → "Entregar el ensayo": el título empieza con el verbo en infinitivo.
    .replace(/^(entreg|llev|compr|pag|termin|present|mand|llam|lav|limpi|prepar|cocin|viaj|visit)o\b/i, (_, stem: string) => `${stem}ar`)
    // "Es el festival de mi hija" → "Festival de mi hija".
    .replace(/^es (?:el|la|mi) /i, '')
    .replace(/^recojo\b/i, 'recoger')
    .replace(/^hago\b/i, 'hacer')

  let changed = true
  while (changed) {
    changed = false
    for (const filler of FILLERS) {
      const next = title.replace(filler, '')
      if (next !== title) {
        title = next.trim()
        changed = true
      }
    }
  }

  // Conectores que quedan colgando al final cuando se quitó la hora, el día o la duración
  // ("junta con mi jefe de [una hora]", "el reporte de Cálculo y el").
  // También las muletillas del dictado al final: "Hacer videos para tiktok ah".
  // …y lo que queda de "unas 6 horas antes" cuando se quita la duración ("Estudiar unas antes").
  const TRAILING = /[\s,;.]+$|\s+(?:de|del|por|durante|para|a|al|en|con|la|el|los|las|y|e|o|ah+|eh+|mm+|este|o sea|pues|unas?|unos?|como|antes|aprox|aproximadamente|mas o menos|esta semana|este mes|hoy mismo|cuanto antes|temprano|tempranito|muy temprano)$/i
  // Un "de" que quedó en medio al quitar la duración ("impresión 3D de [8 horas] para Juan").
  title = title.replace(/\s+(?:de|del|durante)\s+(?=(?:para|con|y)\b)/gi, ' ')
  let trimmed = title
  do {
    title = trimmed
    trimmed = title.replace(TRAILING, '').trim()
  } while (trimmed !== title)
  if (title.length === 0) return 'Tarea nueva'
  return title.charAt(0).toUpperCase() + title.slice(1)
}

/** Palabras con las que suele arrancar una tarea nueva después de "y". */
const TASK_STARTERS = new Set([
  'tengo',
  'necesito',
  'quiero',
  'debo',
  'hay',
  'me',
  'voy',
  'ire',
  'recuerdame',
  'acuerdame',
  'no',
  'hoy',
  'manana',
  'pasado',
  'el',
  'este',
  'la',
  'luego',
  'despues',
])

/** Empieza diciendo cuándo: "y el lunes…", "y a las 5…". */
const STARTS_WITH_WHEN = /^(lunes|martes|miercoles|jueves|viernes|sabado|domingo|a las?\b|(?:en|por) la (?:manana|tarde|noche)\b)/

/**
 * ¿El texto después de "y" empieza otra tarea? "y estudiar…", "y el viernes voy…" sí;
 * "y leche mañana a las 3", "y a papá" no: son parte de la misma.
 */
function startsNewTask(piece: string): boolean {
  const norm = normalize(piece.normalize('NFC'))
  const first = norm.split(/\s+/)[0] ?? ''
  if (TASK_STARTERS.has(first)) return true
  if (/(ar|er|ir)$/.test(first) && first.length > 3) return true
  return STARTS_WITH_WHEN.test(norm)
}

/** Verbos con los que arranca una tarea cuando se dicta todo de corrido ("…exponer hacer videos…"). */
const ACTION_VERBS = new Set([
  'hacer', 'entregar', 'llevar', 'comprar', 'llamar', 'estudiar', 'preparar', 'terminar', 'mandar', 'enviar',
  'pagar', 'revisar', 'limpiar', 'lavar', 'recoger', 'exponer', 'grabar', 'editar', 'escribir', 'leer',
  'practicar', 'visitar', 'imprimir', 'cocinar', 'organizar', 'reservar', 'presentar', 'ensayar', 'contestar',
  'responder', 'arreglar', 'investigar', 'repasar', 'ordenar', 'publicar', 'cobrar', 'surtir', 'empacar',
])
/** "tengo que…", "tengo junta…", "hay que…", "debo…": empiezan otra tarea a media frase. */
const NEW_TASK_PHRASE = /^(?:tengo (?:que|junta|cita|examen|clase|reunion|entrega)|hay que|debo|necesito)\b/
/** Antes del verbo, estas palabras lo hacen parte de la misma tarea ("voy a hacer", "para entregar"). */
const BINDS_NEXT = new Set([
  'recuerdes', 'recuerde', 'recuerdame', 'avises', 'avisame', 'acuerdame', 'olvide',
  'que', 'a', 'al', 'de', 'del', 'para', 'por', 'sin', 'con', 'en', 'y', 'e', 'o', 'u', 'me', 'te', 'se', 'le', 'lo',
  'la', 'el', 'los', 'las', 'un', 'una', 'mi', 'mis', 'tu', 'su', 'voy', 'vas', 'va', 'vamos', 'van', 'ir', 'tengo',
  'tienes', 'tiene', 'debo', 'necesito', 'quiero', 'puedo', 'hay', 'antes', 'despues', 'luego', 'hasta', 'como',
  'ademas', 'tambien', 'pues', 'ya', 'no',
  // "Una tarea que sea / que diga / que se llame / llamada… revisar el correo": es su nombre.
  'sea', 'diga', 'dice', 'llame', 'titule', 'llamada', 'llamado', 'titulada', 'titulado', 'nombre', 'titulo',
])

/** Días dichos justo antes de una tarea nueva ("…mañana tengo que…"). */
const DAY_BEFORE = new Set(['hoy', 'manana', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'])

/** Palabras con las que empieza un "cuándo" que va antes de la tarea ("durante esa semana…"). */
const LEAD_IN = new Set(['durante', 'desde', 'hasta', 'en', 'antes', 'despues', 'esta', 'este', 'esa', 'ese', 'cada', 'todos', 'todas'])

/**
 * El dictado casi no pone comas: "…al consejo durante esa semana tengo que exponer hacer videos
 * para tiktok". Se parte antes de un verbo de tarea o de "tengo que…" cuando lo de antes ya dice
 * algo (2 palabras o más) y la palabra anterior no lo amarra ("voy a hacer", "para entregar").
 */
function splitRunOn(piece: string): string[] {
  const words = piece.split(/\s+/).filter(Boolean)
  if (words.length < 4) return [piece]
  const norms = words.map((word) => normalize(word.normalize('NFC')).replace(/[^a-z0-9]/g, ''))
  const result: string[] = []
  let start = 0
  for (let index = 2; index < words.length; index++) {
    if (index - start < 2 || BINDS_NEXT.has(norms[index - 1])) continue
    const next = norms.slice(index, index + 2).join(' ')
    if (!ACTION_VERBS.has(norms[index]) && !NEW_TASK_PHRASE.test(next)) continue
    // "Durante esa semana tengo que exponer": lo de antes solo dice cuándo; no es otra tarea.
    if (index - start <= 4 && LEAD_IN.has(norms[start])) continue
    // "Mañana tengo que ir temprano mañana tengo que hacer…": si lo de antes ya trae su día, el
    // que queda al final es de la tarea que empieza. Si no ("el reporte el viernes tengo que…"),
    // es de la anterior.
    const ownDay = norms.slice(start, index - 1).some((word) => DAY_BEFORE.has(word))
    // "a las 9 de la mañana revisar…": ese "mañana" es la hora del día, no el día de la que sigue.
    const partOfDay = norms[index - 1] === 'manana' && norms[index - 2] === 'la'
    const cut = ownDay && DAY_BEFORE.has(norms[index - 1]) && !partOfDay && index - 1 - start >= 2 ? index - 1 : index
    result.push(words.slice(start, cut).join(' '))
    start = cut
  }
  result.push(words.slice(start).join(' '))
  return result
}

/** Un día dicho en la frase ("el miércoles", "mañana", "hoy"), con su artículo. */
const DAY_PHRASE =
  /\b(?:hoy|pasado\s+ma[nñ]ana|ma[nñ]ana|(?:el\s+|este\s+|el\s+pr[oó]ximo\s+)?(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo))\b/i

function splitFragments(text: string): string[] {
  // Un punto o signo entre palabras cierra una tarea ("trabajo.Desde las 3…", "reporte. tengo
  // junta…"). Los números no se tocan ("1.5 horas", "3.30").
  text = text
    .replace(/([^\s\d])\s*[.!?…]+\s*(?=[¿¡"«]?\p{L})/gu, '$1; ')
    // "…salgo a las 6. Mañana tengo cita": tras un número, el punto cierra la frase si sigue una
    // mayúscula ("1.5 horas" y "3.30" no se tocan).
    .replace(/(\d)\.\s+(?=[¿¡"«]?\p{Lu})/gu, '$1; ')
    .replace(/[¿¡]/g, '')
  // El separador se conserva para saber si fue una coma o una "y". "Dos horas y media"
  // y "a las 3 y cuarto" no se parten.
  const parts = text.split(
    /(\s*[,;]\s*|\s+y\s+(?!media\b|cuarto\b)|\s+tambi[eé]n\s+|\s+adem[aá]s\s+)/i,
  )

  const merged: string[] = []
  for (let index = 0; index < parts.length; index += 2) {
    const piece = parts[index]?.trim() ?? ''
    if (piece.length === 0) continue
    const separator = index > 0 ? parts[index - 1] : ''
    const joinedByY = /^\s+y\s+$/i.test(separator)
    const words = piece.split(/\s+/).length
    if (merged.length > 0 && (words < 2 || (joinedByY && !startsNewTask(piece)))) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} y ${piece}`
      continue
    }
    // "El miércoles mando los pedidos y contesto mensajes": la segunda, sin día propio, es del
    // mismo día que la anterior.
    const previous = merged[merged.length - 1]
    const previousDay = joinedByY && previous ? DAY_PHRASE.exec(previous.replace(/\b(?:de|en|por)\s+la\s+ma[nñ]ana\b/gi, ' ')) : null
    if (previousDay && !DAY_PHRASE.test(piece.replace(/\b(?:de|en|por)\s+la\s+ma[nñ]ana\b/gi, ' '))) {
      merged.push(`${piece} ${previousDay[0]}`)
      continue
    }
    merged.push(piece)
  }
  return merged.flatMap(splitRunOn)
}

/** Un fragmento que solo dice cuándo ("mañana", "a las 5") no es una tarea por sí mismo. */
function isOnlyWhen(raw: string, now: Date): boolean {
  const fragment = new Fragment(raw)
  const recurrence = extractRecurrence(fragment)
  const range = extractRange(fragment)
  const time = range ? range.startMin : extractTime(fragment)
  const day = extractDay(fragment, now)
  if (time === null && day === null && recurrence === null) return false
  return cleanTitle(fragment.rest()) === 'Tarea nueva'
}

/**
 * "Mañana tengo que ir temprano, mañana tengo que hacer mis paquetes": "ir temprano" sin a dónde
 * ni qué no es otra tarea, es cuándo hacer la siguiente. Se le pega como "por la mañana".
 */
const ONLY_EARLY = /^(?:(?:hoy|manana|pasado manana)\s+)?(?:(?:tengo|necesito|debo|quiero)\s+(?:que\s+)?)?(?:ir|irme|salir|llegar|levantarme|despertarme)\s+(?:muy\s+|bien\s+)?(?:temprano|pronto)$/

function attachEarlyHints(pieces: string[]): string[] {
  const result: string[] = []
  for (let index = 0; index < pieces.length; index++) {
    const norm = normalize(pieces[index].normalize('NFC')).replace(/[.,;]+$/, '').trim()
    if (ONLY_EARLY.test(norm) && index + 1 < pieces.length) {
      // El día que dijo ("mañana") ya viene en la siguiente o se le pasa con ella.
      const day = /^(hoy|pasado manana|manana)\b/.exec(norm)?.[1]
      const next = pieces[index + 1]
      const nextHasDay = /^(?:hoy|ma[nñ]ana|pasado)/i.test(next.trim())
      pieces[index + 1] = `${day && !nextHasDay ? `${day} ` : ''}${next} por la mañana`
      continue
    }
    result.push(pieces[index])
  }
  return result
}

/** Pega los fragmentos que solo dicen cuándo a la tarea siguiente (o a la anterior si es el último). */
function attachWhenFragments(pieces: string[], now: Date): string[] {
  const result: string[] = []
  let carry = ''
  for (const piece of pieces) {
    if (isOnlyWhen(piece, now)) {
      carry = carry ? `${carry} ${piece}` : piece
      continue
    }
    result.push(carry ? `${carry} ${piece}` : piece)
    carry = ''
  }
  if (carry) {
    if (result.length > 0) result[result.length - 1] = `${result[result.length - 1]} ${carry}`
    else result.push(carry)
  }
  return result
}

// ---------------------------------------------------------------------------
// Horas sueltas y rangos ("de 9 a 5")
// ---------------------------------------------------------------------------

const HOUR = '(\\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)'
/** Minutos, "y media/cuarto" y "de la tarde/pm" después de una hora. Cinco grupos. */
const CLOCK_TAIL =
  '(?::(\\d{2}))?(?:\\s+y\\s+(media|cuarto))?(?:\\s*(?:(?:de|por|en)\\s+la\\s+(manana|tarde|noche)|(am|pm)))?'

function hourValue(token: string): number {
  return /^\d+$/.test(token) ? Number(token) : NUMBER_WORDS[token]
}

/** Convierte los grupos de HOUR + CLOCK_TAIL a minutos. `defaultMorning`: sin "tarde", es de mañana. */
function clockFromGroups(
  groups: Array<string | undefined>,
  defaultMorning = false,
): number | null {
  const [hourToken, minuteToken, extra, meridiemWord, ampm] = groups
  if (!hourToken) return null
  const hour = hourValue(hourToken)
  const minutes = Number(minuteToken ?? 0) + (extra === 'media' ? 30 : extra === 'cuarto' ? 15 : 0)
  if (hour > 23 || minutes > 59) return null
  const meridiem = meridiemWord ?? ampm
  if (!meridiem && defaultMorning) return (hour % 24) * 60 + minutes
  return resolveHour(hour, minutes, meridiem)
}

interface Range {
  startMin: number
  endMin: number
}

/** "de 9 a 5", "de 3 a 5 de la tarde", "desde las 10 hasta las 12:30". */
interface RecurrenceResult {
  rule: RecurrenceRule
  /** "Todas las tardes": de 6 a 9 son de la tarde, no de la mañana. */
  part: 'manana' | 'tarde' | 'noche' | null
}

const WEEKDAY_WORD = '(lunes|martes|miercoles|jueves|viernes|sabado|domingo)s?'
const WORKDAYS = /\b(?:entre semana|de lunes a viernes)\b/

/**
 * "Todas las tardes", "todos los días", "diario", "entre semana", "todos los lunes y
 * miércoles", "cada martes": la tarea se repite. Sin esto la serie quedaba como una sola vez
 * (y el texto se quedaba en el título).
 */
function extractRecurrence(fragment: Fragment): RecurrenceResult | null {
  const part = fragment.find(/\b(?:todas las|cada|por las) (mananas|tardes|noches)\b/)
  if (part) {
    fragment.consume(part)
    const word = part[1] === 'mananas' ? 'manana' : part[1] === 'tardes' ? 'tarde' : 'noche'
    const workdays = fragment.find(WORKDAYS)
    if (workdays) fragment.consume(workdays)
    return { rule: workdays ? { freq: 'diaria', days: [1, 2, 3, 4, 5] } : { freq: 'diaria' }, part: word }
  }
  const daily = fragment.find(/\b(?:todos los dias|todo los dias|diariamente|a diario|diario|cada dia)\b/)
  if (daily) {
    fragment.consume(daily)
    return { rule: { freq: 'diaria' }, part: null }
  }
  const workdays = fragment.find(WORKDAYS)
  if (workdays) {
    fragment.consume(workdays)
    return { rule: { freq: 'diaria', days: [1, 2, 3, 4, 5] }, part: null }
  }
  const weekly = fragment.find(
    new RegExp(`\\b(?:todos los|cada) ${WEEKDAY_WORD}(?:\\s*(?:(?:,|y|e)\\s*)?(?:los\\s+)?${WEEKDAY_WORD})*`),
  )
  if (weekly) {
    fragment.consume(weekly)
    const names = weekly[0].match(/lunes|martes|miercoles|jueves|viernes|sabado|domingo/g) ?? []
    const days = [...new Set(names.map((name) => WEEKDAYS[name]))].sort((a, b) => a - b)
    return { rule: { freq: 'semanal', days }, part: null }
  }
  return null
}

/** La primera vez que toca una serie, desde hoy (hoy solo si aún no pasa la hora). */
function firstOccurrence(rule: RecurrenceRule, now: Date, time: number | null): Date | null {
  const today = startOfDay(now)
  for (let offset = 0; offset <= 31; offset += 1) {
    const candidate = addDays(today, offset)
    if (!occursOn(rule, candidate, today)) continue
    if (time !== null && atMinutes(candidate, time).getTime() <= now.getTime()) continue
    return candidate
  }
  return null
}

function extractRange(fragment: Fragment): Range | null {
  const match = fragment.find(
    new RegExp(
      `\\b(?:de|desde)\\s+(?:las?\\s+)?${HOUR}(?::(\\d{2}))?\\s*(am|pm)?(?:\\s+(?:de|por|en)\\s+la\\s+(manana|tarde|noche))?\\s+(?:a|hasta)\\s+(?:las?\\s+)?${HOUR}(?::(\\d{2}))?` +
        `(?:\\s*(?:(?:de|por|en)\\s+la\\s+(manana|tarde|noche)|(am|pm)))?(?!\\s*(?:h\\b|hrs?\\b|horas?\\b|min|:|\\d))`,
    ),
  )
  if (!match) return null
  const [, startToken, startMinutes, startAmPm, startWord, endToken, endMinutes, endWord, endAmPm] = match
  const startHour = hourValue(startToken)
  const endHour = hourValue(endToken)
  if (startHour > 23 || endHour > 23 || Number(startMinutes ?? 0) > 59 || Number(endMinutes ?? 0) > 59) {
    return null
  }
  const endMeridiem = endWord ?? endAmPm
  const startMeridiem = startAmPm ?? startWord
  let endMin = resolveHour(endHour, Number(endMinutes ?? 0), endMeridiem)
  let startMin = resolveHour(startHour, Number(startMinutes ?? 0), startMeridiem)
  // "de 8 a 10 de la noche": la tarde/noche también aplica a la primera hora.
  if (!startMeridiem && endMeridiem && endMeridiem !== 'manana' && endMeridiem !== 'am') {
    if (startMin < 12 * 60 && startMin + 12 * 60 < endMin) startMin += 12 * 60
  }
  // "de 7 a 3 de la tarde": la primera, sin más, es de mañana (antes que la tarde dicha).
  if (!startMeridiem && endMeridiem === 'tarde' && startMin > endMin && startMin - 12 * 60 >= 5 * 60) startMin -= 12 * 60
  // "de 11 a 1": la segunda hora es de la tarde.
  if (endMin <= startMin && endMin < 12 * 60 && endMin + 12 * 60 > startMin) endMin += 12 * 60
  // "De 10 de la noche a 6": un turno que cruza la medianoche; el 6 sin más es de la mañana.
  if (startMin >= 18 * 60 && endMin <= startMin) {
    if (!endMeridiem && endHour <= 12) endMin = (endHour % 12) * 60 + Number(endMinutes ?? 0)
    endMin += 24 * 60
  }
  if (endMin <= startMin) return null
  fragment.consume(match)
  return { startMin, endMin }
}

// ---------------------------------------------------------------------------
// Lugares, tareas desatendidas y recursos
// ---------------------------------------------------------------------------

/** Lo que puede tener la frase además de la tarea. */
export interface ParseContext {
  places?: Place[]
  resources?: Resource[]
}

const PLACE_KIND_WORDS: Array<[PlaceKind, string[]]> = [
  ['gimnasio', ['gimnasio', 'gym', 'alberca']],
  ['escuela', ['escuela', 'universidad', 'uni', 'facultad', 'facu', 'prepa', 'preparatoria', 'colegio', 'biblioteca']],
  ['trabajo', ['trabajo', 'oficina', 'chamba']],
  ['casa', ['casa']],
  [
    'tienda',
    [
      'tienda',
      'super',
      'supermercado',
      'mercado',
      'panaderia',
      'farmacia',
      'tortilleria',
      'papeleria',
      'ferreteria',
      'tianguis',
      'oxxo',
    ],
  ],
]

/** Las preposiciones con las que se nombra un lugar: "al gimnasio", "en la escuela", "a casa". */
const PLACE_PREFIX =
  '(?:al|a la|a el|a mi|a|en la|en el|en mi|en|hacia la|hacia el|hasta la|hasta el|para la|para el)'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

interface PlaceMatch {
  placeId?: string
  update?: ProfileUpdate
  alias?: string
}

/** Palabras que cortan el nombre de un lugar: "a la Facultad de Ingeniería | a las 10". */
const PLACE_NAME_STOP = new Set([
  'a', 'al', 'el', 'la', 'las', 'los', 'lo', 'para', 'y', 'e', 'o', 'con', 'en', 'por', 'que', 'hoy', 'manana', 'mi',
  'mis', 'tu', 'su', 'un', 'una', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo', 'temprano',
  'tarde', 'noche', 'antes', 'despues', 'como', 'desde', 'hasta', 'cada', 'todos', 'todas', 'este', 'esta', 'ese', 'esa',
  'porque', 'pero', 'se', 'me', 'te', 'le', 'ahi', 'alla', 'aqui', 'luego', 'ya', 'no', 'si', 'pasado', 'proximo',
])

/**
 * El nombre completo con que se nombró un lugar a partir de su palabra ("facultad de ingeniería",
 * "gimnasio Smart Fit"): hasta 4 palabras más; "de" solo une si sigue un nombre.
 */
function spokenPlaceName(raw: string, start: number): string {
  const words = raw.slice(start).split(/\s+/).filter(Boolean)
  const clean = (word: string) => normalize(word.toLowerCase()).replace(/[^a-z0-9]/g, '')
  const taken = [words[0].replace(/[,.;:]+$/, '')]
  for (let index = 1; index < words.length && taken.length < 5; index++) {
    if (/[,.;:]$/.test(words[index - 1])) break
    const word = clean(words[index])
    if (!word || /^\d/.test(word)) break
    if (word === 'de' || word === 'del') {
      const next = clean(words[index + 1] ?? '')
      if (!next || PLACE_NAME_STOP.has(next) || /^\d/.test(next)) break
      taken.push(words[index])
      continue
    }
    if (PLACE_NAME_STOP.has(word)) break
    taken.push(words[index].replace(/[,.;:]+$/, ''))
  }
  return taken.join(' ')
}

/** "facultad de ingeniería" → "Facultad de Ingeniería". */
function titleCasePlace(name: string): string {
  return name
    .split(' ')
    .map((word, index) =>
      index > 0 && /^(?:de|del|la|las|los|y)$/i.test(word) ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(' ')
}

/**
 * Busca un lugar en el fragmento. Primero los lugares guardados por nombre; luego palabras
 * comunes ("al gimnasio"). Si la palabra no corresponde a un lugar guardado, devuelve una
 * mención de lugar nuevo para que la app pueda preguntar dónde está.
 */
function detectPlace(raw: string, norm: string, ctx: ParseContext): PlaceMatch {
  const places = ctx.places ?? []
  // Por nombre o por apodo; los más largos primero ("Facultad de Ingeniería" antes que "Facultad").
  const names = places
    .flatMap((place) => [place.name, ...(place.aliases ?? [])].map((name) => ({ place, name: normalize(name).trim() })))
    .filter((item) => item.name)
    .sort((a, b) => b.name.length - a.name.length)
  for (const { place, name } of names) {
    // Un nombre de una palabra ("Trabajo") necesita preposición para no confundirse con
    // "entregar el trabajo"; uno de varias ("Smart Fit Coyoacán") se reconoce donde sea.
    const pattern =
      name.split(/\s+/).length >= 2
        ? new RegExp(`\\b${escapeRegExp(name)}\\b`)
        : new RegExp(`\\b${PLACE_PREFIX}\\s+${escapeRegExp(name)}\\b`)
    const found = pattern.exec(norm)
    if (!found) continue
    // "Al gimnasio Smart Fit" con tu lugar "Gimnasio": el nombre completo se queda de apodo.
    if (name.split(/\s+/).length === 1) {
      const spoken = spokenPlaceName(raw, found.index + found[0].length - name.length)
      const known = [place.name, ...(place.aliases ?? [])].map((item) => normalize(item))
      if (spoken.split(' ').length >= 2 && !known.includes(normalize(spoken))) return { placeId: place.id, alias: titleCasePlace(spoken) }
    }
    return { placeId: place.id }
  }

  for (const [kind, words] of PLACE_KIND_WORDS) {
    for (const word of words) {
      const match = norm.match(new RegExp(`\\b${PLACE_PREFIX}\\s+(${word})\\b`))
      if (!match || match.index === undefined) continue
      const byName = places.find((place) => normalize(place.name).trim() === word)
      // Una tienda cualquiera no es "la panadería": en tiendas solo cuenta el nombre.
      const byKind = kind === 'tienda' ? undefined : places.find((place) => place.kind === kind)
      const known = byName ?? byKind
      const start = match.index + match[0].length - word.length
      if (known) {
        // "A la Facultad de Ingeniería" con tu Escuela guardada: se relaciona y el nombre que
        // dijiste se queda como apodo al guardar (solo si es un nombre, no la palabra sola).
        const spoken = spokenPlaceName(raw, start)
        const alias = spoken.split(' ').length >= 2 ? titleCasePlace(spoken) : undefined
        return alias && normalize(alias) !== normalize(known.name) ? { placeId: known.id, alias } : { placeId: known.id }
      }
      const original = raw.slice(start, start + word.length)
      const name = original.charAt(0).toUpperCase() + original.slice(1)
      return { update: { kind: 'lugar', name, placeKind: kind, known: false } }
    }
  }
  return {}
}

/** Palabras que dicen que una máquina trabaja sola. */
const UNATTENDED =
  /\b(?:impresion(?:es)?\s*3d|imprimir|impresion(?:es)?|impresora|lavadora|secadora|horno|hornear|renderizar|render|exportar|cargar\s+(?:el|la|mi)\s+(?:coche|carro|auto|moto|bici|bateria|laptop|celular))\b/

/** Duración por defecto de una tarea desatendida cuando no se dijo. */
const UNATTENDED_DEFAULT_MIN = 120

function detectResource(norm: string, ctx: ParseContext, unattendedWord: string | null): Resource | undefined {
  const resources = ctx.resources ?? []
  const byName = resources.find((resource) => {
    const name = normalize(resource.name).trim()
    return name.length > 0 && new RegExp(`\\b${escapeRegExp(name)}\\b`).test(norm)
  })
  if (byName || !unattendedWord) return byName
  // "impresión 3D" usa la "Impresora 3D" guardada: basta con la raíz de la palabra.
  const stem = unattendedWord.slice(0, 5)
  return resources.find((resource) =>
    normalize(resource.name)
      .split(/\s+/)
      .some((word) => word.startsWith(stem)),
  )
}

// ---------------------------------------------------------------------------
// Datos del perfil dichos en una frase
// ---------------------------------------------------------------------------

const VEHICLE = '(coche|carro|auto|camioneta|moto|motocicleta|bici|bicicleta)'
const VEHICLE_MODE: Record<string, TransportModeId> = {
  coche: 'coche',
  carro: 'coche',
  auto: 'coche',
  camioneta: 'coche',
  moto: 'moto',
  motocicleta: 'moto',
  bici: 'bici',
  bicicleta: 'bici',
}
const OWNER = '(?:mi|el|la)'
const SHOP = '(?:mecanico|taller|servicio|reparacion|agencia|verificacion)'

const VEHICLE_OUT: Array<[RegExp, string]> = [
  [new RegExp(`\\b${OWNER}\\s+${VEHICLE}\\s+(?:ya\\s+)?(?:esta|sigue|se quedo)\\s+en\\s+(?:el\\s+|la\\s+)?${SHOP}`), 'en el taller'],
  [new RegExp(`\\b(?:lleve|deje)\\s+${OWNER}\\s+${VEHICLE}\\s+(?:al|en el|en la|a la)\\s+${SHOP}`), 'en el taller'],
  [new RegExp(`\\bse\\s+(?:me\\s+)?descompuso\\s+${OWNER}\\s+${VEHICLE}`), 'descompuesto'],
  [new RegExp(`\\b${OWNER}\\s+${VEHICLE}\\s+se\\s+(?:me\\s+)?descompuso`), 'descompuesto'],
  [new RegExp(`\\bno\\s+tengo\\s+(?:${OWNER}\\s+)?${VEHICLE}`), 'sin vehículo'],
  [new RegExp(`\\bme\\s+quede\\s+sin\\s+${VEHICLE}`), 'sin vehículo'],
]

const VEHICLE_BACK: RegExp[] = [
  new RegExp(`\\bya\\s+(?:me\\s+)?(?:regresaron|devolvieron|entregaron|arreglaron)\\s+${OWNER}\\s+${VEHICLE}`),
  new RegExp(`\\bya\\s+tengo\\s+(?:${OWNER}\\s+)?${VEHICLE}`),
  new RegExp(`\\b${OWNER}\\s+${VEHICLE}\\s+ya\\s+(?:esta|quedo)\\s+(?:listo|lista|arreglado|arreglada|bien)`),
  new RegExp(`\\bya\\s+(?:salio|saque)\\s+${OWNER}\\s+${VEHICLE}\\s+del\\s+${SHOP}`),
]

const DAY_LIMIT = new RegExp(
  `\\bno\\s+(?:puedo|podre|voy a poder|estoy disponible|estare disponible|tengo tiempo)\\s+(despues de|a partir de|antes de)\\s+(?:las?\\s+)?${HOUR}${CLOCK_TAIL}`,
)
const DAY_LIMIT_ONLY_UNTIL = new RegExp(`\\bsolo\\s+puedo\\s+hasta\\s+(?:las?\\s+)?${HOUR}${CLOCK_TAIL}`)

const SLEEP_HOURS =
  '(\\d{1,2}(?:[.,]\\d)?|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\\s+horas?(\\s+y\\s+media)?'
const SLEEP_TARGET = [
  new RegExp(`\\b(?:quiero|necesito|debo|me gustaria|tengo que)\\s+dormir\\s+(?:unas\\s+)?${SLEEP_HOURS}`),
  new RegExp(`\\bduermo\\s+(?:unas\\s+|como\\s+)?${SLEEP_HOURS}`),
]
/** "Me levanto a las 7"; "me voy a levantar a las 10" (grupo 1: dicho en futuro, es de un día). */
const WAKE = new RegExp(
  `\\b(?:me\\s+(?:levanto|despierto)|(me\\s+voy\\s+a\\s+(?:levantar|despertar)|voy\\s+a\\s+(?:levantarme|despertarme)|me\\s+(?:levantare|despertare)))\\s+(?:como\\s+|hasta\\s+)?a\\s+las?\\s+${HOUR}${CLOCK_TAIL}`,
)
const AGE = /\btengo\s+(\d{1,3})\s+anos\b/

const LIMIT_VERB = '(?:acaba|termina|vence|agota)'
const RESOURCE_LIMIT = [
  new RegExp(
    `\\blimite\\s+de\\s+([a-z0-9][a-z0-9.]*(?:\\s+[a-z0-9][a-z0-9.]*)?)\\s+(?:se\\s+(?:me\\s+)?${LIMIT_VERB}|es|llega|dura)\\s+(?:hasta\\s+)?(?:a\\s+)?las?\\s+${HOUR}${CLOCK_TAIL}`,
  ),
  new RegExp(
    `\\bse\\s+(?:me\\s+)?${LIMIT_VERB}\\s+(?:el|mi)\\s+limite\\s+de\\s+([a-z0-9][a-z0-9.]*)\\s+(?:hasta\\s+)?(?:a\\s+)?las?\\s+${HOUR}${CLOCK_TAIL}`,
  ),
]

/** Día que dice el fragmento ("hoy", "el viernes") o, si no dice, hoy. */
function dayOf(raw: string, now: Date): Date {
  return extractDay(new Fragment(raw), now)?.date ?? startOfDay(now)
}

/** Lo que está en el texto original en la posición del grupo (conserva mayúsculas y acentos). */
function originalGroup(raw: string, match: RegExpMatchArray, group: number): string {
  const value = match[group] ?? ''
  const start = (match.index ?? 0) + match[0].indexOf(value)
  return raw.slice(start, start + value.length)
}

/**
 * Datos del perfil que trae un fragmento. Si trae alguno, el fragmento no es una tarea.
 * El texto que se recibe ya está normalizado (sin acentos, en minúsculas).
 */
function detectProfileUpdates(raw: string, norm: string, now: Date): ProfileUpdate[] {
  const updates: ProfileUpdate[] = []

  for (const [pattern, note] of VEHICLE_OUT) {
    const match = norm.match(pattern)
    if (!match) continue
    const update: ProfileUpdate = { kind: 'transporte', mode: VEHICLE_MODE[match[1]], available: false, note }
    const until = norm.match(/\bhasta\s+.+$/)
    if (until && until.index !== undefined) {
      const day = extractDay(new Fragment(raw.slice(until.index)), now)
      if (day) update.until = startOfDay(day.date).toISOString()
    }
    updates.push(update)
    break
  }
  if (updates.length === 0) {
    for (const pattern of VEHICLE_BACK) {
      const match = norm.match(pattern)
      if (!match) continue
      updates.push({ kind: 'transporte', mode: VEHICLE_MODE[match[1]], available: true })
      break
    }
  }

  const limit = norm.match(DAY_LIMIT)
  if (limit) {
    const isStart = limit[1] === 'antes de'
    // "no puedo después de las 8" sin más contexto es en la noche.
    const minutes = clockFromGroups(limit.slice(2, 7))
    if (minutes !== null) {
      let value = minutes
      if (!isStart && !limit[5] && !limit[6] && value < 12 * 60 && value >= 60) value += 12 * 60
      const date = dayKey(dayOf(raw, now))
      updates.push(isStart ? { kind: 'disponibilidad-dia', date, startMin: value } : { kind: 'disponibilidad-dia', date, endMin: value })
    }
  } else {
    const until = norm.match(DAY_LIMIT_ONLY_UNTIL)
    if (until) {
      let value = clockFromGroups(until.slice(1, 6))
      if (value !== null) {
        if (!until[4] && !until[5] && value < 12 * 60 && value >= 60) value += 12 * 60
        updates.push({ kind: 'disponibilidad-dia', date: dayKey(dayOf(raw, now)), endMin: value })
      }
    }
  }

  for (const pattern of SLEEP_TARGET) {
    const match = norm.match(pattern)
    if (!match) continue
    const hours = /^\d/.test(match[1]) ? Number(match[1].replace(',', '.')) : NUMBER_WORDS[match[1]]
    const minutes = Math.round(hours * 60) + (match[2] ? 30 : 0)
    if (minutes >= 3 * 60 && minutes <= 14 * 60) updates.push({ kind: 'sueno', sleepTargetMin: minutes })
    break
  }

  const wake = norm.match(WAKE)
  if (wake) {
    const minutes = clockFromGroups(wake.slice(2, 7), true)
    // "Hoy me levanto a las 10", "mañana me voy a despertar a las 9": solo ese día (empieza a esa
    // hora y lo de antes se vuelve a acomodar). "Me levanto a las 7", sin día: su hora de siempre.
    const forOneDay =
      Boolean(wake[1]) ||
      /\b(?:hoy|manana|pasado manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.test(norm.replace(/\b(?:de|en|por) la manana\b/g, ' '))
    if (minutes !== null) {
      // "A las 10 de la mañana" no es "mañana" (el día siguiente).
      const date = dayKey(dayOf(raw.replace(/\b(?:de|en|por)\s+la\s+ma[nñ]ana\b/gi, ' '), now))
      updates.push(forOneDay ? { kind: 'disponibilidad-dia', date, startMin: minutes } : { kind: 'despertar', wakeMin: minutes })
    }
  }

  const age = norm.match(AGE)
  if (age) {
    const value = Number(age[1])
    if (value >= 5 && value <= 120) updates.push({ kind: 'edad', age: value })
  }

  for (const pattern of RESOURCE_LIMIT) {
    const match = norm.match(pattern)
    if (!match) continue
    const minutes = clockFromGroups(match.slice(2, 7))
    if (minutes === null) continue
    const name = originalGroup(raw, match, 1).trim()
    updates.push({
      kind: 'limite-recurso',
      resourceName: name.charAt(0).toUpperCase() + name.slice(1),
      untilMin: minutes,
      date: dayKey(dayOf(raw, now)),
    })
    break
  }

  return updates
}

// ---------------------------------------------------------------------------
// Intérprete y nivel de confianza
// ---------------------------------------------------------------------------

export interface PhraseAnalysis {
  tasks: ParsedTask[]
  profileUpdates: ProfileUpdate[]
  /** 0 a 1: qué tan seguro está el intérprete de haber entendido. */
  confidence: number
  /** Por qué bajó la confianza, en palabras para la persona. */
  reasons: string[]
  /** true si conviene pedirle ayuda a la IA. */
  needsAI: boolean
}

/** Palabras que por sí solas ya son un título claro ("Dentista", "Junta"). */
const KNOWN_SINGLE_WORDS = new Set<string>([
  ...CATEGORY_KEYWORDS.flatMap(([, words]) => words),
  ...DURATION_BY_VERB.map(([word]) => word),
  ...PLACE_KIND_WORDS.flatMap(([, words]) => words),
])

function isUnclearTitle(title: string): boolean {
  if (title === 'Tarea nueva') return true
  const words = normalize(title).split(/\s+/).filter(Boolean)
  // "Lo entrego", "Otro para Ana": habla de algo dicho antes; sin contexto no es claro.
  if (/^(?:lo|la|los|las|le|les|eso|esto|otro|otra|otros|otras)$/.test(words[0] ?? '')) return true
  if (words.length >= 2) return false
  const [word = ''] = words
  return ![...KNOWN_SINGLE_WORDS].some((known) => word.startsWith(known))
}

/** Planeación que el intérprete no sabe aplicar: necesita a la IA. */
const VAGUE =
  /\b(?:adelant\w*|reorganiz\w*|reacomod\w*|sin matarme|lo de|algo de|mueve todo|mover todo|acomoda todo|acomodame todo|equilibr\w*|lo mas pronto posible|lo que se pueda)\b/
/** Cantidades y horarios que no se pudieron acomodar ("entre las 3 y las 5", "cada martes"). */
const UNPLACED_PATTERN = /\bentre\s+las?\b|\bcada\s+\w+|\bveces\b|\b\d+\s*(?:semanas?|meses?)\b/
/** Restricciones que el intérprete detecta pero no sabe convertir. */
const UNKNOWN_CONSTRAINT =
  /\b(?:no puedo(?! faltar)|no podre|solo puedo|nada mas puedo|no me da tiempo|mientras|al mismo tiempo|depende|antes de que|despues de que|a menos que|siempre y cuando|tengo que estar|limite)\b/

const LONG_PHRASE = 220

function parseTaskFragment(
  raw: string,
  now: Date,
  ctx: ParseContext,
): { task: ParsedTask; place?: ProfileUpdate; unplaced: boolean; unknownConstraint: boolean; unknownDuration: boolean } {
  const fragment = new Fragment(raw)
  const recurrence = extractRecurrence(fragment)
  const range = extractRange(fragment)
  let time = range ? range.startMin : extractTime(fragment)
  // "Todas las tardes de 6 a 9" son de la tarde; "todas las mañanas a las 7", de la mañana.
  if (time !== null && recurrence?.part) {
    if (recurrence.part !== 'manana' && time >= 60 && time < 12 * 60) time += 12 * 60
    else if (recurrence.part === 'manana' && time >= 13 * 60) time -= 12 * 60
  }
  const day = recurrence ? null : extractDay(fragment, now)
  const duration = range ? range.endMin - range.startMin : extractDuration(fragment)
  const norm = fragment.norm

  const unattendedMatch = norm.match(UNATTENDED)
  const unattended = unattendedMatch !== null
  const durationMin = duration ?? (unattended ? UNATTENDED_DEFAULT_MIN : estimateDuration(norm))

  let scheduledAt: Date | null = null
  let deadline: Date | null = null
  let preferredDay: Date | null = null

  if (day) {
    if (day.isDeadline) {
      deadline = atMinutes(day.date, time ?? 23 * 60 + 59)
    } else if (time !== null) {
      // El día lo dijo la persona: se respeta aunque la hora ya haya pasado ("hoy a las 9"
      // dicho a las 10). Saltar a la semana siguiente la escondía.
      const candidate = atMinutes(day.date, time)
      scheduledAt = candidate
      deadline = atMinutes(candidate, 23 * 60 + 59)
    } else {
      deadline = atMinutes(day.date, 23 * 60 + 59)
      preferredDay = day.date
    }
  } else if (recurrence) {
    // Una serie empieza la primera vez que toca: "todas las tardes de 6 a 9" dicho a mediodía
    // es hoy a las 6; dicho a las 8 de la noche, mañana.
    const first = firstOccurrence(recurrence.rule, now, time)
    if (first && time !== null) {
      scheduledAt = atMinutes(first, time)
      deadline = atMinutes(first, 23 * 60 + 59)
    } else if (first) {
      preferredDay = first
      deadline = atMinutes(first, 23 * 60 + 59)
    }
  } else if (time !== null) {
    let candidate = atMinutes(now, time)
    if (candidate.getTime() < now.getTime()) candidate = addDays(candidate, 1)
    scheduledAt = candidate
    deadline = atMinutes(candidate, 23 * 60 + 59)
  }

  const title = cleanTitle(fragment.rest())
  const place = detectPlace(fragment.raw, norm, ctx)
  const resource = detectResource(norm, ctx, unattendedMatch?.[0] ?? null)

  const task: ParsedTask = {
    id: uid('parsed'),
    title,
    category: detectCategory(norm),
    priority: detectPriority(norm, deadline, now),
    durationMin,
    scheduledAt: scheduledAt ? scheduledAt.toISOString() : null,
    deadline: deadline ? deadline.toISOString() : null,
    preferredDay: preferredDay ? preferredDay.toISOString() : null,
    raw,
  }
  const placeId = place.placeId ?? resource?.placeId
  if (placeId) task.placeId = placeId
  if (place.placeId && place.alias) task.placeAlias = place.alias
  if (resource) task.resourceId = resource.id
  if (unattended) {
    task.attendance = 'desatendida'
    task.setupMin = 15
    task.teardownMin = 15
  }
  if (recurrence) task.recurrenceRule = recurrence.rule

  const titleNorm = normalize(title)
  return {
    task,
    place: place.update,
    // Un número que quedó en el título es una cantidad que no se supo acomodar.
    unplaced: /\b\d+\b/.test(titleNorm) || (!recurrence && UNPLACED_PATTERN.test(norm)),
    unknownConstraint: UNKNOWN_CONSTRAINT.test(norm),
    unknownDuration: unattended && duration === null,
  }
}

/**
 * Intérprete determinista con nivel de confianza. No llama a ningún servicio externo.
 *
 * Reglas de confianza (empieza en 1.0):
 * - −0.3 si alguna tarea quedó sin título claro: "Tarea nueva", una sola palabra que no es
 *   conocida ("Dentista" o "Junta" sí cuentan como claras) o un título que empieza con un
 *   pronombre ("Lo entrego", "Otro para Ana").
 * - −0.2 si ninguna tarea dice día, hora ni fecha límite.
 * - −0.25 si la frase pasa de 220 caracteres.
 * - −0.3 si trae planeación vaga ("adelantar", "reorganiza", "sin matarme", "lo de",
 *   "algo de"…). "Cuando pueda" no cuenta: solo baja la prioridad.
 * - −0.4 si quedan cantidades u horarios sin acomodar (un número en el título, "entre las 3
 *   y las 5", "cada martes", "3 veces"). "De 9 a 5" sí se entiende: hora y duración.
 * needsAI = confianza < 0.8, o hay una restricción que no se supo convertir ("solo puedo
 * mientras…"), o una tarea desatendida no dice cuánto tarda la máquina.
 */
/** Arranques típicos de una frase que solo aclara cuánto dura lo anterior. */
const DURATION_LEAD =
  /^(?:y\s+)?(?:son|es|serian|seran|dura|duran|tarda|tardan|lleva|llevan|toma|toman|como|aproximadamente|aprox|mas o menos|unas?|(?:me|le|nos)\s+(?:falta|faltan|queda|quedan))\b/

/**
 * Si el fragmento solo dice una duración ("son 8 horas de impresión", "dura como 2 horas"),
 * devuelve los minutos; si no, null.
 */
function durationClarification(raw: string, norm: string): number | null {
  if (!DURATION_LEAD.test(norm)) return null
  return extractDuration(new Fragment(raw))
}

/** "Agrega a (mis) pendientes…", "pon en mi lista…", "anota en pendientes…". */
const LIST_TARGET =
  /^(?:(?:oye|aura)\s+)*(?:agreg\w*|anad\w*|anot\w*|apunt\w*|pon\w*|mete\w*|guarda\w*)\s+(?:a|en)\s+(?:mis\s+|los\s+|mi\s+|la\s+)?(?:pendientes|lista|tareas)\b/
const LIST_PREFIX =
  /^(?:(?:oye|aura)[,\s]+)*(?:agr[eé]g\w*|a[nñ]ad\w*|an[oó]t\w*|ap[uú]nt\w*|p[oó]n\w*|m[eé]t\w*|gu[aá]rd\w*)\s+(?:a|en)\s+(?:mis\s+|los\s+|mi\s+|la\s+)?(?:pendientes|lista(?:\s+de\s+(?:pendientes|tareas|cosas))?|tareas)[,:\s]+(?:que\s+)?/i

/** "Recuérdame…", "avísame…", "no se me olvide…", "quiero que me recuerdes…". */
const REMIND = /^(?:(?:oye|aura)\s+)*(?:recuerdame|acuerdame|avisame|(?:que\s+)?no se me olvide|(?:(?:quiero|necesito)\s+)?que me (?:recuerdes|avises))\b/

/** ¿La frase manda la tarea a sus pendientes ("agrega a pendientes que…")? */
export function isListPhrase(text: string): boolean {
  return LIST_TARGET.test(normalize(text.trim().replace(/^(?:(?:oye|ahora|bueno|okay|ok|porfa|por\s+favor|a\s+ver)[,.\s]+)+/i, '')))
}

export function analyzePhrase(text: string, now: Date = new Date(), ctx: ParseContext = {}): PhraseAnalysis {
  // Las muletillas del dictado al inicio ("oye, …", "ahora, …") no son una tarea aparte.
  let clean = text
    .normalize('NFC')
    .trim()
    // "Entro a trabajar a las 10 de la noche y salgo a las 6": un turno con su rango.
    .replace(
      /\b(?:hoy |mañana |manana )?entro (?:a trabajar|al trabajo|a mi turno|a la chamba|a trabajar al \w+) a las? ([^,.;]+?) y salgo a las? (\d{1,2}(?::\d{2})?(?: de la (?:mañana|manana|tarde|noche))?)/gi,
      (whole, start: string, end: string) => `${/^\s*(?:hoy|mañana|manana)/i.exec(whole)?.[0]?.trim() ?? ''} turno de trabajo de ${start.trim()} a ${end.trim()}`.trim(),
    )
    .replace(/^(?:(?:oye|ahora|bueno|okay|ok|porfa|por\s+favor|a\s+ver)[,.\s]+)+/i, '')
    .trim()
  // "Agrega a pendientes que…": a dónde va no es parte de la tarea (ni la parte en dos).
  const listed = LIST_TARGET.test(normalize(clean))
  // "Recuérdame…", "avísame…", "que no se me olvide…": es un recordatorio (te avisa a la hora).
  const remind = REMIND.test(normalize(clean))
  if (listed) clean = clean.replace(LIST_PREFIX, '').trim()
  if (clean.length === 0) {
    return { tasks: [], profileUpdates: [], confidence: 0, reasons: ['No hay nada que interpretar.'], needsAI: false }
  }

  const tasks: ParsedTask[] = []
  const profileUpdates: ProfileUpdate[] = []
  let unplaced = false
  let unknownConstraint = false
  // Duración desconocida por tarea: una aclaración como "son 8 horas" la resuelve después.
  const unknownDurationByTask: boolean[] = []

  for (const raw of attachWhenFragments(attachEarlyHints(splitFragments(clean)), now)) {
    const norm = normalize(raw.normalize('NFC'))
    const updates = detectProfileUpdates(raw, norm, now)
    if (updates.length > 0) {
      profileUpdates.push(...updates)
      continue
    }
    // "…, son 8 horas de impresión" no es otra tarea: es la duración de la anterior.
    const extraDuration = tasks.length > 0 ? durationClarification(raw, norm) : null
    if (extraDuration !== null) {
      const last = tasks.length - 1
      // El fragmento original incluye la aclaración, para que la confianza la vea.
      tasks[last] = { ...tasks[last], durationMin: extraDuration, raw: `${tasks[last].raw}, ${raw}` }
      unknownDurationByTask[last] = false
      continue
    }
    const parsed = parseTaskFragment(raw, now, ctx)
    tasks.push(parsed.task)
    unknownDurationByTask.push(parsed.unknownDuration)
    const place = parsed.place
    if (place?.kind === 'lugar' && !profileUpdates.some((item) => item.kind === 'lugar' && item.name === place.name)) {
      profileUpdates.push(place)
    }
    unplaced ||= parsed.unplaced
    unknownConstraint ||= parsed.unknownConstraint
  }
  // "Agrega a pendientes que tengo que…" sin día: va a esta semana (docs/02 §3). Con fecha límite
  // el domingo, el motor le da una hora en la semana; en fin de semana, la que sigue.
  if (listed) {
    const sunday = addDays(startOfDay(now), now.getDay() === 0 ? 7 : now.getDay() === 6 ? 8 : 7 - now.getDay())
    for (const [index, task] of tasks.entries()) {
      if (task.scheduledAt || task.deadline || task.preferredDay) continue
      tasks[index] = { ...task, deadline: atMinutes(sunday, 23 * 60 + 59).toISOString() }
    }
  }
  if (remind) {
    for (const [index, task] of tasks.entries()) if (task.reminderMin === undefined) tasks[index] = { ...task, reminderMin: 0 }
  }
  const unknownDuration = unknownDurationByTask.some(Boolean)

  let confidence = 1
  const reasons: string[] = []
  if (tasks.some((task) => isUnclearTitle(task.title))) {
    confidence -= 0.3
    reasons.push('Una de las tareas no tiene un título claro.')
  }
  if (tasks.length > 0 && !tasks.some((task) => task.scheduledAt || task.deadline || task.preferredDay)) {
    confidence -= 0.2
    reasons.push('No dijiste día, hora ni fecha límite.')
  }
  if (clean.length > LONG_PHRASE) {
    confidence -= 0.25
    reasons.push('La frase es muy larga.')
  }
  if (VAGUE.test(normalize(clean))) {
    confidence -= 0.3
    reasons.push('Pides reacomodar o priorizar de una forma que no sé aplicar solo.')
  }
  if (unplaced) {
    confidence -= 0.4
    reasons.push('Hay cantidades u horarios que no supe acomodar.')
  }
  if (unknownConstraint) reasons.push('Hay una condición que no sé convertir en regla.')
  if (unknownDuration) reasons.push('No dijiste cuánto tarda la máquina.')

  confidence = Math.max(0, Math.min(1, Math.round(confidence * 100) / 100))
  return {
    tasks,
    profileUpdates,
    confidence,
    reasons,
    needsAI: confidence < 0.8 || unknownConstraint || unknownDuration,
  }
}

/**
 * Intérprete determinista: convierte una frase en español en tareas estructuradas.
 * No llama a ningún servicio externo. Los datos del perfil que traiga la frase se ignoran
 * aquí; para obtenerlos, usa `analyzePhrase`.
 */
export function parsePhrase(text: string, now: Date = new Date(), ctx: ParseContext = {}): ParsedTask[] {
  return analyzePhrase(text, now, ctx).tasks
}

// ---------------------------------------------------------------------------
// Ayudas para el enrutador de IA (src/lib/ai/confidence.ts)
// ---------------------------------------------------------------------------

/** Texto en minúsculas, sin acentos y en NFC: así se comparan las reglas. */
export function normalizeText(text: string): string {
  return normalize(text.normalize('NFC'))
}

/** ¿La tabla de duraciones del intérprete conoce alguna palabra del texto normalizado? */
export function hasKnownDuration(norm: string): boolean {
  return DURATION_BY_VERB.some(([word]) => hasWord(norm, word))
}

/** ¿Alguna palabra clave decidió la categoría? (Si no, cayó en "personal" por defecto.) */
export function hasCategoryKeyword(norm: string): boolean {
  return CATEGORY_KEYWORDS.some(([, words]) => words.some((word) => hasWord(norm, word)))
}

/** ¿El texto dice una duración explícita ("2 horas", "media hora", "de 9 a 5")? */
export function hasExplicitDuration(raw: string): boolean {
  const fragment = new Fragment(raw)
  if (extractRange(fragment)) return true
  return extractDuration(new Fragment(raw)) !== null
}

/** Duración de la tabla del intérprete para una actividad (o null si no la conoce). */
export function durationForActivity(text: string): number | null {
  const norm = normalizeText(text)
  for (const [word, minutes] of DURATION_BY_VERB) if (hasWord(norm, word)) return minutes
  return null
}

/** Día que dice un texto ("el jueves", "mañana"), o null. */
export function dayFromText(text: string, now: Date): { date: Date; isDeadline: boolean } | null {
  return extractDay(new Fragment(text), now)
}

/** Hora que dice un texto ("a las 8", "en la noche" = 20:00), o null. */
export function timeFromText(text: string): number | null {
  return extractTime(new Fragment(text))
}
