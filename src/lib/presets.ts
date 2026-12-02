import type { Goal, Place, Profile, TransportModeId } from './types'
import { timeFromText } from './parser'
import { bedtimeOfNight } from './science'

/**
 * Presets (docs/19): conversaciones que Aura ya trae aprendidas para un compromiso común. Con
 * "quiero empezar a ir al gimnasio" pregunta lo que falta (hora, en qué vas, qué vas a
 * entrenar, cuántos días), aplica lo que dicen los estudios y arma una meta que avanza sola.
 * Todo sin IA: las preguntas y los consejos están grabados (ids `gym-*` en frases.json).
 */

/** El gimnasio vive aquí; correr, fútbol, idiomas y escuela en presetCatalog.ts. */
export type PresetId = 'gimnasio' | 'correr' | 'futbol' | 'idioma' | 'escuela'
export type GymTraining = 'normal' | 'hipertrofia' | 'fuerza' | 'cardio'
/** Ventana elegida sin hora exacta ("en la tarde"); 'recomienda' = la mejor de tu semana. */
export type TimeWindow = 'recomienda' | 'manana' | 'tarde' | 'noche'

export interface PresetAnswers {
  /** Minutos del día que dijo ("a las 7" → 19:00). */
  timeMin?: number
  window?: TimeWindow
  /** A qué hora come (minutos del día; -1 = sin hora fija). Se pregunta si no sabe sus comidas. */
  lunchMin?: number
  /** En qué va al gimnasio (lo pregunta si el lugar no lo sabe). */
  mode?: TransportModeId
  training?: GymTraining
  /** Presets del catálogo: la variante ("5k", "liga", "clases"…). */
  variant?: string
  /** Escuela: qué hizo con su horario de clases. */
  horario?: 'foto' | 'listo' | 'despues'
  /** Idioma que quiere aprender ("inglés"). */
  language?: string
  perWeek?: number
  /** Días que dijo (0 = domingo). */
  days?: number[]
}

export interface GymSession {
  title: string
  notes: string
}

interface TrainingSpec {
  label: string
  perWeek: number
  sessionMin: number
  /** Pesado: termina 3 h antes de dormir (si no, 2 h). */
  heavy: boolean
  /** Se alternan semana a semana: Torso, Pierna, Torso, Pierna… */
  sessions: GymSession[]
  /** Por qué esos días (se muestra en pantalla). */
  why: string
}

export const GYM_TRAINING: Record<GymTraining, TrainingSpec> = {
  normal: {
    label: 'Normal',
    perWeek: 3,
    sessionMin: 60,
    heavy: false,
    sessions: [
      {
        title: 'Gimnasio · Cuerpo completo',
        notes:
          'Calienta 5–10 min. Un ejercicio por grupo grande (pierna, empuje, jalón y abdomen), 2–3 series de 8–12 repeticiones, y 10–15 min de cardio al final.',
      },
    ],
    why: 'de cuerpo completo: así cubres lo que pide la OMS, fuerza 2 días o más y actividad toda la semana',
  },
  hipertrofia: {
    label: 'Hipertrofia',
    perWeek: 4,
    sessionMin: 75,
    heavy: true,
    sessions: [
      {
        title: 'Gimnasio · Torso',
        notes:
          'Pecho, espalda, hombros y brazos. 3–4 series por ejercicio de 6–12 repeticiones, cerca del fallo. Descansa 1–3 min entre series.',
      },
      {
        title: 'Gimnasio · Pierna',
        notes:
          'Cuádriceps, femoral, glúteo y pantorrilla (sentadilla, peso muerto rumano, prensa, zancadas). 3–4 series de 6–12, cerca del fallo. Descansa 1–3 min.',
      },
    ],
    why: 'dos de torso y dos de pierna: entrenar cada músculo 2 veces por semana lo hace crecer más que 1',
  },
  fuerza: {
    label: 'Fuerza',
    perWeek: 3,
    sessionMin: 75,
    heavy: true,
    sessions: [
      {
        title: 'Gimnasio · Fuerza A',
        notes: 'Sentadilla, press de banca y remo. 3–5 series de 3–6 repeticiones pesadas. Descansa 2–5 min entre series.',
      },
      {
        title: 'Gimnasio · Fuerza B',
        notes: 'Peso muerto, press militar y dominadas. 3–5 series de 3–6 repeticiones pesadas. Descansa 2–5 min entre series.',
      },
    ],
    why: 'con un día de descanso entre cada uno, para que el músculo se recupere 48 h',
  },
  cardio: {
    label: 'Cardio',
    perWeek: 4,
    sessionMin: 45,
    heavy: false,
    sessions: [
      {
        title: 'Gimnasio · Cardio',
        notes: '30–45 min continuos (caminadora, elíptica o bici) a un ritmo en el que todavía puedas hablar.',
      },
      {
        title: 'Gimnasio · Intervalos',
        notes: 'Calienta 10 min; luego 6–10 rondas de 30–60 s fuerte y 1–2 min suave. Enfría 5 min.',
      },
    ],
    why: 'alternando ritmo constante e intervalos: unos 180 minutos a la semana, dentro de los 150 a 300 que recomienda la OMS',
  },
}

/** Minutos que deben quedar entre que termina y la hora de dormir. */
export function gymBedBuffer(training: GymTraining | undefined): number {
  return training && GYM_TRAINING[training].heavy ? 180 : 120
}

/** Después de comer, cuánto esperar para entrenar (al recomendar la hora). */
export const AFTER_MEAL_MIN = 120

/** Hora ideal por ventana; 'recomienda' usa la de la ciencia (17:30). */
export const WINDOW_IDEAL: Record<TimeWindow, number> = { recomienda: 17 * 60 + 30, manana: 7 * 60, tarde: 17 * 60 + 30, noche: 19 * 60 + 30 }

// ── Reconocer el pedido ──────────────────────────────────────────────────────

export const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[¿?¡!.,;:"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const GYM = '(?:gym|gimnasio|gimnacio|gim|pesas|hacer pesas|entrenar en el gym|entrenar en el gimnasio)'
/** "Quiero empezar a ir al gimnasio", "voy a retomar el gym", "me inscribí al gimnasio", "quiero ir al gym". */
const GYM_START = new RegExp(
  [
    `^(?:(?:oye|aura|bueno|ya)\\s+)*(?:quiero|quisiera|me gustaria|voy a|tengo ganas de|planeo|pienso|ya me decidi a|me quiero poner a)\\s+(?:empezar|comenzar|retomar|volver)\\s+(?:a\\s+)?(?:ir\\s+)?(?:al?\\s+|el\\s+|en\\s+el\\s+)?${GYM}\\b`,
    `^(?:(?:oye|aura|bueno|ya)\\s+)*(?:quiero|quisiera|me gustaria|voy a)\\s+(?:empezar a\\s+)?(?:ir\\s+al?\\s+|meterme\\s+al?\\s+|inscribirme\\s+al?\\s+)${GYM}\\b`,
    `^(?:(?:oye|aura|bueno|ya)\\s+)*(?:me inscribi|me meti|me apunte|entre)\\s+(?:al?\\s+|en el\\s+)${GYM}\\b`,
    `^(?:(?:oye|aura|bueno|ya)\\s+)*(?:quiero|voy a)\\s+(?:empezar|comenzar)\\s+(?:a\\s+)?(?:entrenar|hacer ejercicio en el gym|hacer pesas)\\b`,
  ].join('|'),
)

const TRAINING_WORDS: Array<[GymTraining, RegExp]> = [
  ['hipertrofia', /\b(?:hipertrofia|ganar musculo|masa muscular|crecer|volumen|marcarme|ponerme mamado|musculo)\b/],
  ['fuerza', /\b(?:fuerza|mas fuerte|powerlifting|levantamiento|pesado)\b/],
  ['cardio', /\b(?:cardio|bajar de peso|perder peso|adelgazar|resistencia|condicion|aerobico|quemar grasa)\b/],
  ['normal', /\b(?:normal|general|ponerme en forma|estar en forma|salud|de todo|completo|lo normal|sano)\b/],
]

const WEEKDAY: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 }
const NUMBER: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7 }

function trainingIn(folded: string): GymTraining | undefined {
  return TRAINING_WORDS.find(([, pattern]) => pattern.test(folded))?.[0]
}

export function daysIn(folded: string): number[] | undefined {
  const days = Array.from(new Set(Object.entries(WEEKDAY).filter(([name]) => new RegExp(`\\b${name}s?\\b`).test(folded)).map(([, day]) => day)))
  if (/\bentre semana\b/.test(folded)) return [1, 2, 3, 4, 5]
  return days.length ? days.sort((a, b) => a - b) : undefined
}

export function perWeekIn(folded: string, loose = false): number | undefined {
  const match = /\b(\d|un|una|uno|dos|tres|cuatro|cinco|seis|siete)\s+(?:veces|dias|vez)\b/.exec(folded) ?? (loose ? /^(?:solo\s+|nada mas\s+)?(\d|dos|tres|cuatro|cinco|seis)$/.exec(folded) : null)
  if (!match) return undefined
  const value = /^\d$/.test(match[1]) ? Number(match[1]) : NUMBER[match[1]]
  return value >= 1 && value <= 7 ? value : undefined
}

export function windowIn(folded: string): TimeWindow | undefined {
  if (/\b(?:recomiendame|recomienda|tu dime|tu elige|la que sea|cuando quieras|la mejor|no se|como veas|cuando tu digas)\b/.test(folded)) return 'recomienda'
  if (/\b(?:en la manana|por la manana|temprano|en las mananas|antes de la escuela|antes del trabajo)\b/.test(folded)) return 'manana'
  if (/\b(?:en la noche|por la noche|en las noches|de noche)\b/.test(folded)) return 'noche'
  if (/\b(?:en la tarde|por la tarde|en las tardes|despues de la escuela|saliendo del trabajo|despues del trabajo)\b/.test(folded)) return 'tarde'
  return undefined
}

/** La hora que dijo ("a las 7", "7 de la mañana", "a las 18:30"); "7" sin más es de la tarde. */
export function timeIn(original: string, folded: string): number | undefined {
  if (!/\b(?:a las?|alas|a eso de las|tipo|como a las|\d{1,2}:\d{2}|\d{1,2}\s*(?:am|pm)|de la (?:manana|tarde|noche))\b/.test(folded)) return undefined
  const minutes = timeFromText(original)
  return minutes === null ? undefined : minutes
}

/** ¿Es "quiero empezar a ir al gimnasio"? Devuelve lo que ya dijo. */
export function detectPreset(text: string): { preset: PresetId; answers: PresetAnswers } | null {
  const folded = fold(text)
  if (!GYM_START.test(folded)) return null
  // "…recomiéndame una hora", "¿a qué hora puedo?": eso lo contesta el recomendador (docs/18).
  if (/\b(?:recomiendame|recomienda(?:me)?|a que hora (?:puedo|me conviene|es mejor|deberia)|que hora me conviene)\b/.test(folded)) return null
  const answers: PresetAnswers = {}
  const training = trainingIn(folded.replace(GYM_START, ' '))
  if (training) answers.training = training
  const days = daysIn(folded)
  if (days) Object.assign(answers, { days, perWeek: days.length })
  const perWeek = perWeekIn(folded)
  if (perWeek && !days) answers.perWeek = perWeek
  const timeMin = timeIn(text, folded)
  if (timeMin !== undefined) answers.timeMin = timeMin
  else {
    const window = windowIn(folded)
    if (window) answers.window = window
  }
  return { preset: 'gimnasio', answers }
}

// ── Las preguntas ────────────────────────────────────────────────────────────

export type PresetStep = 'hora' | 'comida' | 'viaje' | 'tipo' | 'dias' | 'horario'

export interface PresetQuestion {
  step: PresetStep
  /** En pantalla. */
  text: string
  /** Grabada (frases.json). */
  line: string
  options: Array<{ label: string; patch: PresetAnswers }>
  /** Respuesta dicha o escrita que no es una de las opciones ("a las 7", "lunes y jueves"). */
  parse: (text: string) => PresetAnswers | null
}

/** El gimnasio guardado (uno solo de ese tipo). */
export function gymPlace(places: Place[]): Place | undefined {
  return places.find((place) => place.kind === 'gimnasio')
}

export const TRIP: Array<{ label: string; mode: TransportModeId; words: RegExp }> = [
  { label: 'Caminando', mode: 'pie', words: /\b(?:caminando|a pie|caminar|camino)\b/ },
  { label: 'Coche', mode: 'coche', words: /\b(?:coche|carro|auto|manejando|uber|didi|taxi)\b/ },
  { label: 'Moto', mode: 'moto', words: /\b(?:moto|motocicleta)\b/ },
  { label: 'Transporte', mode: 'transporte', words: /\b(?:transporte|camion|metro|metrobus|combi|micro|pesero|autobus|tren)\b/ },
  { label: 'Bici', mode: 'bici', words: /\b(?:bici|bicicleta)\b/ },
]

/**
 * Lo siguiente que hay que preguntar, o null si ya está todo. `hasMeals`: ya sabe a qué hora
 * comes (si no, y te va a recomendar la hora, lo pregunta antes: entrenar 2 h después de comer).
 */
export function nextStep(answers: PresetAnswers, places: Place[], hasMeals = true): PresetStep | null {
  if (answers.timeMin === undefined && !answers.window) return 'hora'
  if (answers.timeMin === undefined && !hasMeals && answers.lunchMin === undefined) return 'comida'
  const gym = gymPlace(places)
  if (!answers.mode && !gym?.mode) return 'viaje'
  if (!answers.training) return 'tipo'
  if (!answers.perWeek) return 'dias'
  return null
}

export function presetQuestion(step: PresetStep, answers: PresetAnswers): PresetQuestion {
  switch (step) {
    case 'horario':
      // El gimnasio no pregunta por el horario de clases (es del preset de escuela).
      return presetQuestion('tipo', answers)
    case 'hora':
      return {
        step,
        text: '¡Qué buena decisión! ¿A qué hora te gustaría ir? Te recomiendo ir unas 2 horas después de comer y terminar al menos 3 horas antes de dormir si vas a entrenar pesado.',
        line: 'gym-hora',
        options: [
          { label: 'Recomiéndame', patch: { window: 'recomienda' } },
          { label: 'En la mañana', patch: { window: 'manana' } },
          { label: 'En la tarde', patch: { window: 'tarde' } },
          { label: 'En la noche', patch: { window: 'noche' } },
        ],
        parse: (text) => {
          const folded = fold(text)
          const timeMin = timeIn(text, folded) ?? (/^\d{1,2}(?::\d{2})?$/.test(folded) ? timeFromText(`a las ${folded}`) ?? undefined : undefined)
          if (timeMin !== undefined) return { timeMin }
          const window = windowIn(folded)
          return window ? { window } : null
        },
      }
    case 'comida':
      return {
        step,
        text: 'Para recomendarte bien: ¿a qué hora comes normalmente?',
        line: 'gym-comida',
        options: [
          { label: '1:00 p. m.', patch: { lunchMin: 13 * 60 } },
          { label: '2:00 p. m.', patch: { lunchMin: 14 * 60 } },
          { label: '3:00 p. m.', patch: { lunchMin: 15 * 60 } },
          { label: '4:00 p. m.', patch: { lunchMin: 16 * 60 } },
          { label: 'No tengo hora fija', patch: { lunchMin: -1 } },
        ],
        parse: (text) => {
          const folded = fold(text)
          if (/\b(?:no (?:tengo|hay)|depende|cuando puedo|a veces|varia|no se)\b/.test(folded)) return { lunchMin: -1 }
          const bare = /^(?:como a las |a las |tipo |como )?(\d{1,2})(?::(\d{2}))?$/.exec(folded)
          if (bare) {
            const hour = Number(bare[1])
            const minutes = (hour >= 1 && hour <= 7 ? hour + 12 : hour) * 60 + Number(bare[2] ?? 0)
            return minutes < 24 * 60 ? { lunchMin: minutes } : null
          }
          const lunchMin = timeIn(text, folded)
          return lunchMin !== undefined ? { lunchMin } : null
        },
      }
    case 'viaje':
      return {
        step,
        text: '¿En qué vas a ir al gimnasio?',
        line: 'viaje-gimnasio',
        options: TRIP.map((option) => ({ label: option.label, patch: { mode: option.mode } })),
        parse: (text) => {
          const folded = fold(text)
          const found = TRIP.find((option) => option.words.test(folded))
          return found ? { mode: found.mode } : null
        },
      }
    case 'tipo':
      return {
        step,
        text: '¿Qué vas a entrenar? ¿Algo normal, hipertrofia para ganar músculo, fuerza o cardio?',
        line: 'gym-tipo',
        options: (Object.keys(GYM_TRAINING) as GymTraining[]).map((training) => ({ label: GYM_TRAINING[training].label, patch: { training } })),
        parse: (text) => {
          const training = trainingIn(fold(text))
          return training ? { training } : null
        },
      }
    case 'dias': {
      const training = answers.training ?? 'normal'
      const spec = GYM_TRAINING[training]
      const others = [2, 3, 4, 5].filter((count) => count !== spec.perWeek)
      return {
        step,
        text: `Para ${training === 'normal' ? 'empezar' : spec.label.toLowerCase()} te recomiendo ${spec.perWeek} días a la semana, de ${spec.sessionMin} minutos, ${spec.why}. ¿Te lo dejo así?`,
        line: `gym-dias-${training}`,
        options: [
          { label: `Sí, ${spec.perWeek} días`, patch: { perWeek: spec.perWeek } },
          ...others.map((count) => ({ label: `${count} días`, patch: { perWeek: count } })),
        ],
        parse: (text) => {
          const folded = fold(text)
          const days = daysIn(folded)
          if (days) return { days, perWeek: days.length }
          const perWeek = perWeekIn(folded, true)
          if (perWeek) return { perWeek }
          if (/^(?:si|simon|sale|va|ok|okey|dale|asi|asi esta bien|me parece|perfecto|esta bien|lo que me recomiendes|como tu digas)\b/.test(folded)) return { perWeek: spec.perWeek }
          return null
        },
      }
    }
  }
}

// ── La meta y sus sesiones ───────────────────────────────────────────────────

export interface GymPreset {
  id: 'gimnasio'
  training: GymTraining
}

/** La meta del gimnasio con lo que contestó (la hora la pone quien la crea). */
export function gymGoal(answers: Required<Pick<PresetAnswers, 'training' | 'perWeek'>> & PresetAnswers, preferredMin: number, placeId?: string): Omit<Goal, 'id' | 'createdAt'> {
  const spec = GYM_TRAINING[answers.training]
  return {
    title: answers.training === 'normal' ? 'Ir al gimnasio' : `Gimnasio: ${spec.label.toLowerCase()}`,
    sessionTitle: spec.sessions[0].title,
    category: 'deporte',
    kind: 'habito',
    perWeek: answers.perWeek,
    sessionMin: spec.sessionMin,
    ...(answers.days?.length ? { days: answers.days } : {}),
    preferredMin,
    ...(answers.timeMin !== undefined ? { fixedTime: true } : {}),
    ...(placeId ? { placeId } : {}),
    preset: { id: 'gimnasio', training: answers.training },
    status: 'activa',
  }
}

/** La sesión número `n` de la meta (alterna Torso / Pierna, Fuerza A / B…). */
export function presetSession(goal: Pick<Goal, 'preset' | 'sessionTitle'>, n: number): GymSession | null {
  if (goal.preset?.id !== 'gimnasio') return null
  const sessions = GYM_TRAINING[goal.preset.training]?.sessions
  if (!sessions?.length) return null
  return sessions[n % sessions.length]
}

/** Si la hora elegida termina muy cerca de dormir, el aviso; si no, null. */
export function gymLateWarning(startMin: number, training: GymTraining, profile: Pick<Profile, 'bedtimeMin'>): string | null {
  const end = startMin + GYM_TRAINING[training].sessionMin
  const latest = bedtimeOfNight(profile.bedtimeMin) - gymBedBuffer(training)
  if (end <= latest) return null
  const hours = gymBedBuffer(training) / 60
  const limit = ((latest % (24 * 60)) + 24 * 60) % (24 * 60)
  const hh = String(Math.floor(limit / 60)).padStart(2, '0')
  const mm = String(limit % 60).padStart(2, '0')
  return `Ojo: a esa hora terminas muy cerca de tu hora de dormir. Lo ideal es terminar ${hours} h antes, a las ${hh}:${mm}. Te la dejé así; si puedes, ve más temprano.`
}

/** El consejo final grabado por tipo de entrenamiento. */
export function gymTipLine(training: GymTraining): string {
  return `gym-listo-${training}`
}

/** Comidas del día (para entrenar 2 h después). */
export const MEAL_TITLE = /\b(?:comer|comida|almuerzo|almorzar|lunch|desayuno|desayunar|cena|cenar)\b/i
