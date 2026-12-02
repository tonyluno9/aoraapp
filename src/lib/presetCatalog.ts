import type { Category, Goal, Place, PlaceKind } from './types'
import {
  TRIP,
  daysIn,
  fold,
  perWeekIn,
  timeIn,
  windowIn,
  type PresetAnswers,
  type PresetId,
  type PresetQuestion,
  type PresetStep,
} from './presets'
import { timeFromText } from './parser'

/**
 * Más presets (docs/19): correr, fútbol, idiomas y escuela, con la misma idea que el gimnasio
 * (presets.ts): Aura pregunta lo que falta, una cosa a la vez, con frases grabadas, y arma una
 * meta cuyas sesiones alternan nombre y detalle. Lo que dicen los estudios va en cada variante.
 */

export type CatalogId = Exclude<PresetId, 'gimnasio'>

export interface CatalogSession {
  title: string
  notes: string
  /** Si la sesión dura distinto a las demás (el largo de correr, la clase de inglés). */
  durationMin?: number
}

export interface Variant {
  label: string
  perWeek: number
  sessionMin: number
  sessions: CatalogSession[]
  /** Por qué ese ritmo (en pantalla). */
  why: string
  /** Días que conviene (0 = domingo), si importa cuál ("el largo el sábado"). */
  days?: number[]
  /** Hora ideal al recomendar (minutos del día). */
  ideal?: number
  /** No pregunta la hora: se recomienda sola (estudio después de clases). */
  autoTime?: boolean
  /** No pregunta cuántos días (práctica diaria). */
  fixedDays?: boolean
}

export interface CatalogDef {
  id: CatalogId
  /** "tu rutina de correr", "tu plan de inglés". */
  noun: string
  title: (answers: PresetAnswers) => string
  category: Category
  /** Lugar al que vas (pregunta en qué vas): la escuela. */
  placeKind?: PlaceKind
  /** Termina 2 h antes de dormir (ejercicio) o igual que lo mental. */
  bedBufferMin: number
  start: RegExp
  variants: Record<string, Variant>
  /** La pregunta de la variante: texto, frase grabada y cómo se reconoce lo dicho. */
  ask: { text: string; line: string; words: Array<[string, RegExp]> }
  /** Pregunta de la hora (texto y frase grabada). */
  hourText: string
  hourLine: string
}

const W = [1, 2, 3, 4, 5]

export const CATALOG: Record<CatalogId, CatalogDef> = {
  correr: {
    id: 'correr',
    noun: 'correr',
    title: (answers) => (answers.variant && answers.variant !== 'salud' ? `Correr: ${CATALOG.correr.variants[answers.variant].label}` : 'Correr'),
    category: 'deporte',
    bedBufferMin: 120,
    start:
      /^(?:(?:oye|aura|bueno|ya)\s+)*(?:quiero|quisiera|me gustaria|voy a|tengo ganas de|planeo)\s+(?:empezar a\s+|comenzar a\s+|volver a\s+|retomar el\s+)?(?:correr|salir a correr|hacer running)\b|\b(?:prepararme para|preparar para|entrenar para|correr)\s+(?:un|el|mi primer)\s+(?:5|10|21|42)\s*(?:k|km|kilometros)\b|\b(?:medio maraton|maraton)\b/,
    variants: {
      salud: {
        label: 'Por salud',
        perWeek: 3,
        sessionMin: 30,
        sessions: [{ title: 'Correr · Suave', notes: '30 min a un ritmo en el que puedas platicar. Si te cansas, alterna 1 min caminando y 2 corriendo. Calienta 5 min caminando.' }],
        why: 'tres días de 30 minutos te acercan a los 150 minutos a la semana que recomienda la OMS',
        ideal: 7 * 60,
      },
      '5k': {
        label: '5K',
        perWeek: 3,
        sessionMin: 40,
        sessions: [
          { title: 'Correr · Suave', notes: 'Ritmo de plática (puedes hablar sin ahogarte). Calienta 5 min caminando.' },
          { title: 'Correr · Intervalos', notes: 'Calienta 10 min suave; luego 6 veces 2 min rápido y 2 min suave. Enfría 5 min.' },
          { title: 'Correr · Largo', notes: 'El más largo de la semana, lento. Súbelo 5 minutos cada semana.', durationMin: 50 },
        ],
        why: 'la mayor parte suave y un día fuerte: así mejoras sin lesionarte; el largo, el sábado',
        days: [2, 4, 6],
        ideal: 7 * 60,
      },
      '10k': {
        label: '10K',
        perWeek: 4,
        sessionMin: 45,
        sessions: [
          { title: 'Correr · Suave', notes: 'Ritmo de plática. Calienta 5 min caminando.' },
          { title: 'Correr · Intervalos', notes: 'Calienta 10 min; 5 veces 3 min rápido y 2 min suave. Enfría 5 min.' },
          { title: 'Correr · Suave', notes: 'Ritmo de plática, sin presionarte.' },
          { title: 'Correr · Largo', notes: 'El más largo, lento. Súbelo 5–10 minutos cada semana.', durationMin: 70 },
        ],
        why: 'tres días suaves y uno de intervalos, con el largo el sábado; sube el total poco a poco',
        days: [1, 3, 5, 6],
        ideal: 7 * 60,
      },
      '21k': {
        label: 'Medio maratón',
        perWeek: 4,
        sessionMin: 50,
        sessions: [
          { title: 'Correr · Suave', notes: 'Ritmo de plática. Calienta 5 min caminando.' },
          { title: 'Correr · Tempo', notes: '10 min suave, 20 min a ritmo cómodamente duro, 5 min suave.' },
          { title: 'Correr · Suave', notes: 'Ritmo de plática, sin presionarte.' },
          { title: 'Correr · Largo', notes: 'El más largo, lento. Súbelo poco a poco hasta 1 h 45 min.', durationMin: 90 },
        ],
        why: 'casi todo suave, un día de tempo y el largo el sábado: es lo que más rinde para distancias largas',
        days: [1, 3, 5, 6],
        ideal: 7 * 60,
      },
    },
    ask: {
      text: '¡Qué bien! ¿Para qué vas a correr? ¿Por salud, para un 5K, un 10K o un medio maratón?',
      line: 'correr-tipo',
      words: [
        ['21k', /\b(?:21|veintiun|medio maraton|media maraton)\b/],
        ['10k', /\b(?:10\s*k|10 kilometros|diez)\b/],
        ['5k', /\b(?:5\s*k|5 kilometros|cinco)\b/],
        ['salud', /\b(?:salud|condicion|bajar de peso|estar en forma|por gusto|normal)\b/],
      ],
    },
    hourText: '¿A qué hora te gustaría correr? Te recomiendo 2 horas después de comer y terminar al menos 2 horas antes de dormir.',
    hourLine: 'correr-hora',
  },
  futbol: {
    id: 'futbol',
    noun: 'fútbol',
    title: () => 'Fútbol',
    category: 'deporte',
    bedBufferMin: 120,
    start:
      /^(?:(?:oye|aura|bueno|ya)\s+)*(?:(?:quiero|quisiera|me gustaria|voy a|tengo ganas de)\s+(?:empezar a\s+|volver a\s+)?jugar\s+(?:futbol|fut|futbolito|soccer|fucho)|me (?:meti|inscribi|apunte) a (?:una liga|un equipo|futbol))\b/,
    variants: {
      liga: {
        label: 'Liga',
        perWeek: 2,
        sessionMin: 90,
        sessions: [
          { title: 'Fútbol · Partido', notes: 'Calienta 15 min (trote, movilidad y pases). Lleva agua y toma cada 15–20 min.' },
          { title: 'Fútbol · Entrenamiento', notes: 'Técnica (control y pase), tiros a gol y carreras cortas. 60–75 min.', durationMin: 75 },
        ],
        why: 'el partido y un entrenamiento entre semana, con un día de descanso entre los dos',
      },
      cascarita: {
        label: 'Cascaritas',
        perWeek: 2,
        sessionMin: 90,
        sessions: [{ title: 'Fútbol · Cascarita', notes: 'Calienta 10 min antes y estira al final. Hidrátate.' }],
        why: 'dos veces por semana, sin días seguidos, para que el cuerpo se recupere',
      },
      tecnica: {
        label: 'Entrenar técnica',
        perWeek: 3,
        sessionMin: 60,
        sessions: [
          { title: 'Fútbol · Técnica', notes: 'Conducción, control y pase con las dos piernas; 20 tiros a gol.' },
          { title: 'Fútbol · Resistencia', notes: 'Calienta 10 min; 8 veces 30 s rápido y 1 min suave; estira.' },
        ],
        why: 'alternando técnica y resistencia, que es lo que más se nota en la cancha',
      },
    },
    ask: {
      text: '¡Va! ¿Cómo vas a jugar? ¿En una liga con partidos, cascaritas con amigos, o entrenando técnica?',
      line: 'futbol-tipo',
      words: [
        ['liga', /\b(?:liga|torneo|equipo|partidos?)\b/],
        ['cascarita', /\b(?:cascaritas?|amigos|reta|retas|cuates)\b/],
        ['tecnica', /\b(?:tecnica|entrenar|entrenando|mejorar|practicar)\b/],
      ],
    },
    hourText: '¿A qué hora juegas o te gustaría jugar? Para que duermas bien, que termine al menos 2 horas antes de dormir.',
    hourLine: 'futbol-hora',
  },
  idioma: {
    id: 'idioma',
    noun: 'idioma',
    title: (answers) => capital(answers.language ?? 'inglés'),
    category: 'escuela',
    bedBufferMin: 60,
    start:
      /^(?:(?:oye|aura|bueno|ya)\s+)*(?:(?:quiero|quisiera|me gustaria|voy a|tengo que|necesito)\s+(?:empezar a\s+|volver a\s+)?(?:aprender|estudiar|practicar|mejorar)\s+(?:el\s+|mi\s+)?|me (?:inscribi|meti|apunte) a (?:clases|un curso) de\s+)(?:ingles|frances|aleman|italiano|portugues|japones|coreano|chino|mandarin)\b/,
    variants: {
      clases: {
        label: 'Clases',
        perWeek: 2,
        sessionMin: 90,
        sessions: [{ title: 'Clase de {idioma}', notes: 'Repasa 5 minutos lo de la clase anterior antes de entrar.' }],
        why: 'tus clases, a la misma hora cada semana',
      },
      solo: {
        label: 'Por mi cuenta',
        perWeek: 6,
        sessionMin: 20,
        sessions: [{ title: '{idioma} · Práctica', notes: '20 min: repasa vocabulario con tarjetas, escucha algo en {idioma} y di en voz alta 5 frases nuevas.' }],
        why: 'un rato corto casi diario rinde más que una sesión larga a la semana',
        fixedDays: true,
        ideal: 8 * 60,
      },
      ambas: {
        label: 'Las dos',
        perWeek: 5,
        sessionMin: 20,
        sessions: [
          { title: 'Clase de {idioma}', notes: 'Repasa 5 minutos lo de la clase anterior antes de entrar.', durationMin: 90 },
          { title: '{idioma} · Práctica', notes: '20 min: vocabulario con tarjetas, escuchar y hablar.' },
          { title: '{idioma} · Práctica', notes: '20 min: repasa lo de la clase y di 5 frases en voz alta.' },
          { title: 'Clase de {idioma}', notes: 'Repasa 5 minutos lo de la clase anterior antes de entrar.', durationMin: 90 },
          { title: '{idioma} · Práctica', notes: '20 min: escucha un podcast o video corto en {idioma}.' },
        ],
        why: 'dos clases y práctica corta los demás días: repasar en varios días es lo que más fija',
      },
    },
    ask: {
      text: '¿Cómo lo vas a aprender? ¿Con clases que tienen horario, por tu cuenta con una app o curso, o las dos?',
      line: 'idioma-tipo',
      words: [
        ['ambas', /\b(?:las dos|ambas|los dos|clases y|y por mi cuenta)\b/],
        ['clases', /\b(?:clases?|escuela|curso presencial|maestro|maestra|instituto)\b/],
        ['solo', /\b(?:solo|sola|por mi cuenta|app|duolingo|aplicacion|en linea|videos|curso en linea)\b/],
      ],
    },
    hourText: '¿A qué hora te acomoda? Lo mejor es a la misma hora todos los días, así se vuelve costumbre.',
    hourLine: 'idioma-hora',
  },
  escuela: {
    id: 'escuela',
    noun: 'estudio',
    title: () => 'Estudiar',
    category: 'escuela',
    placeKind: 'escuela',
    bedBufferMin: 120,
    start:
      /^(?:(?:oye|aura|bueno|ya)\s+)*(?:(?:entre|ya entre|me inscribi|me meti) a la (?:uni|universidad|prepa|escuela|facultad|facu|secundaria)|(?:empiezo|empieza|voy a empezar|ya empece|regreso a|vuelvo a)\s+(?:el\s+|la\s+|las\s+)?(?:semestre|cuatrimestre|clases|uni|universidad|prepa|escuela|facultad))\b/,
    variants: {
      '1h': {
        label: '1 hora',
        perWeek: 5,
        sessionMin: 60,
        sessions: [{ title: 'Estudiar · Repaso', notes: 'Repasa lo que viste hoy y adelanta tareas. Repasar en varios días rinde más que estudiar todo junto.' }],
        why: 'una hora de lunes a viernes, después de clases',
        days: W,
        fixedDays: true,
        autoTime: true,
        ideal: 17 * 60,
      },
      '2h': {
        label: '2 horas',
        perWeek: 5,
        sessionMin: 120,
        sessions: [{ title: 'Estudiar · Repaso y tareas', notes: '50 min de estudio, 10 de descanso, y otra vez. Primero lo más difícil.' }],
        why: 'dos horas de lunes a viernes, después de clases, con un descanso a la mitad',
        days: W,
        fixedDays: true,
        autoTime: true,
        ideal: 17 * 60,
      },
      '3h': {
        label: '3 horas',
        perWeek: 5,
        sessionMin: 180,
        sessions: [{ title: 'Estudiar · Bloque largo', notes: 'Bloques de 50 min con 10 de descanso. Termina 2 horas antes de dormir.' }],
        why: 'tres horas de lunes a viernes, en bloques con descansos',
        days: W,
        fixedDays: true,
        autoTime: true,
        ideal: 16 * 60,
      },
    },
    ask: {
      text: '¿Cuánto quieres estudiar o hacer tarea al día, fuera de clases? ¿1 hora, 2 o 3?',
      line: 'escuela-tipo',
      words: [
        ['3h', /\b(?:3|tres)\b/],
        ['2h', /\b(?:2|dos)\b/],
        ['1h', /\b(?:1|una|uno)\b/],
      ],
    },
    hourText: '',
    hourLine: '',
  },
}

function capital(text: string): string {
  return text.charAt(0).toLocaleUpperCase('es-MX') + text.slice(1)
}

const LANGUAGES: Record<string, string> = {
  ingles: 'inglés', frances: 'francés', aleman: 'alemán', italiano: 'italiano', portugues: 'portugués',
  japones: 'japonés', coreano: 'coreano', chino: 'chino', mandarin: 'mandarín',
}

// ── Reconocer el pedido ──────────────────────────────────────────────────────

/** "Quiero empezar a correr", "me metí a una liga", "quiero aprender inglés", "entré a la uni". */
export function detectCatalog(text: string): { preset: CatalogId; answers: PresetAnswers } | null {
  const folded = fold(text)
  if (/\b(?:recomiendame|recomienda(?:me)?|a que hora (?:puedo|me conviene|es mejor|deberia))\b/.test(folded)) return null
  const def = (Object.values(CATALOG) as CatalogDef[]).find((item) => item.start.test(folded))
  if (!def) return null
  const answers: PresetAnswers = {}
  const variant = def.ask.words.find(([, pattern]) => pattern.test(folded.replace(def.start, ' ')))?.[0]
  if (variant && def.id !== 'escuela') answers.variant = variant
  if (def.id === 'correr') {
    const distance = /\b(5|10|21|42)\s*(?:k|km|kilometros)\b/.exec(folded) ?? (/\bmedio maraton\b/.test(folded) ? ['', '21'] : null)
    if (distance) answers.variant = distance[1] === '42' ? '21k' : `${distance[1]}k`
  }
  if (def.id === 'idioma') {
    const language = Object.keys(LANGUAGES).find((key) => new RegExp(`\\b${key}\\b`).test(folded))
    answers.language = language ? LANGUAGES[language] : 'inglés'
  }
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
  return { preset: def.id, answers }
}

// ── Las preguntas ────────────────────────────────────────────────────────────

export function catalogPlace(def: CatalogDef, places: Place[]): Place | undefined {
  return def.placeKind ? places.find((place) => place.kind === def.placeKind) : undefined
}

/** Lo siguiente que hay que preguntar (o null si ya está todo). */
export function nextCatalogStep(id: CatalogId, answers: PresetAnswers, places: Place[], hasMeals = true): PresetStep | null {
  const def = CATALOG[id]
  if (id === 'escuela' && !answers.horario) return 'horario'
  if (!answers.variant) return 'tipo'
  const variant = def.variants[answers.variant]
  if (!variant.autoTime && answers.timeMin === undefined && !answers.window) return 'hora'
  if ((variant.autoTime || answers.window) && answers.timeMin === undefined && !hasMeals && answers.lunchMin === undefined) return 'comida'
  const place = catalogPlace(def, places)
  if (def.placeKind && !answers.mode && !place?.mode) return 'viaje'
  if (!variant.fixedDays && !answers.perWeek) return 'dias'
  return null
}

const ORDINAL = ['', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete']

export function catalogQuestion(id: CatalogId, step: PresetStep, answers: PresetAnswers): PresetQuestion {
  const def = CATALOG[id]
  switch (step) {
    case 'horario':
      return {
        step,
        text: '¡Mucho éxito este semestre! ¿Ya tienes tu horario de clases? Si me mandas una foto, lo leo y lo pongo en tu semana.',
        line: 'escuela-horario',
        options: [
          { label: 'Subir foto del horario', patch: { horario: 'foto' } },
          { label: 'Ya lo tengo puesto', patch: { horario: 'listo' } },
          { label: 'Después', patch: { horario: 'despues' } },
        ],
        parse: (text) => {
          const folded = fold(text)
          if (/\b(?:foto|subir|mandar|imagen|captura|pdf)\b/.test(folded)) return { horario: 'foto' }
          if (/\b(?:ya|listo|puesto|lo tengo)\b/.test(folded)) return { horario: 'listo' }
          if (/\b(?:despues|luego|ahorita no|no)\b/.test(folded)) return { horario: 'despues' }
          return null
        },
      }
    case 'tipo':
      return {
        step,
        text: id === 'idioma' ? def.ask.text.replace('lo vas a aprender', `vas a aprender ${answers.language ?? 'inglés'}`) : def.ask.text,
        line: def.ask.line,
        options: Object.entries(def.variants).map(([key, variant]) => ({ label: variant.label, patch: { variant: key } })),
        parse: (text) => {
          const folded = fold(text)
          const found = def.ask.words.find(([, pattern]) => pattern.test(folded))?.[0]
          return found ? { variant: found } : null
        },
      }
    case 'hora':
      return {
        step,
        text: def.hourText,
        line: def.hourLine,
        options: [
          { label: 'Recomiéndame', patch: { window: 'recomienda' } },
          { label: 'En la mañana', patch: { window: 'manana' } },
          { label: 'En la tarde', patch: { window: 'tarde' } },
          { label: 'En la noche', patch: { window: 'noche' } },
        ],
        parse: (text) => {
          const folded = fold(text)
          const timeMin = timeIn(text, folded) ?? (/^\d{1,2}(?::\d{2})?$/.test(folded) ? (timeFromText(`a las ${folded}`) ?? undefined) : undefined)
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
          if (/\b(?:no (?:tengo|hay)|depende|a veces|varia|no se)\b/.test(folded)) return { lunchMin: -1 }
          const bare = /^(?:como a las |a las |tipo |como )?(\d{1,2})(?::(\d{2}))?$/.exec(folded)
          if (bare) {
            const hour = Number(bare[1])
            return { lunchMin: (hour >= 1 && hour <= 7 ? hour + 12 : hour) * 60 + Number(bare[2] ?? 0) }
          }
          const lunchMin = timeIn(text, folded)
          return lunchMin !== undefined ? { lunchMin } : null
        },
      }
    case 'viaje':
      return {
        step,
        text: '¿En qué vas a ir a la escuela?',
        line: 'viaje-escuela',
        options: TRIP.map((option) => ({ label: option.label, patch: { mode: option.mode } })),
        parse: (text) => {
          const found = TRIP.find((option) => option.words.test(fold(text)))
          return found ? { mode: found.mode } : null
        },
      }
    case 'dias': {
      const variant = def.variants[answers.variant ?? Object.keys(def.variants)[0]]
      const others = [2, 3, 4, 5].filter((count) => count !== variant.perWeek)
      return {
        step,
        text:
          id === 'idioma' && answers.variant === 'clases'
            ? '¿Cuántos días a la semana son tus clases? Si son dos, te lo dejo así (o dime cuáles: «martes y jueves»).'
            : `Te recomiendo ${ORDINAL[variant.perWeek] ?? variant.perWeek} días a la semana: ${variant.why}. ¿Te lo dejo así?`,
        line: `${id}-dias-${answers.variant}`,
        options: [
          { label: `Sí, ${variant.perWeek} días`, patch: { perWeek: variant.perWeek } },
          ...others.map((count) => ({ label: `${count} días`, patch: { perWeek: count } })),
        ],
        parse: (text) => {
          const folded = fold(text)
          const days = daysIn(folded)
          if (days) return { days, perWeek: days.length }
          const perWeek = perWeekIn(folded, true)
          if (perWeek) return { perWeek }
          if (/^(?:si|simon|sale|va|ok|okey|dale|asi|me parece|perfecto|esta bien|lo que me recomiendes|como tu digas)\b/.test(folded)) {
            return { perWeek: variant.perWeek }
          }
          return null
        },
      }
    }
  }
}

// ── La meta y sus sesiones ───────────────────────────────────────────────────

const withLanguage = (text: string, language: string) => text.split('{idioma}').join(language)

/** La meta del preset (la hora la pone quien la crea). */
export function catalogGoal(id: CatalogId, answers: PresetAnswers, preferredMin: number, placeId?: string): Omit<Goal, 'id' | 'createdAt'> {
  const def = CATALOG[id]
  const key = answers.variant ?? Object.keys(def.variants)[0]
  const variant = def.variants[key]
  const language = answers.language ?? 'inglés'
  const perWeek = answers.perWeek ?? variant.perWeek
  const days = answers.days?.length ? answers.days : variant.days && perWeek === variant.perWeek ? variant.days : undefined
  return {
    title: id === 'idioma' ? capital(language) : def.title(answers),
    sessionTitle: capital(withLanguage(variant.sessions[0].title, language)),
    category: def.category,
    kind: 'habito',
    perWeek,
    sessionMin: variant.sessionMin,
    ...(days ? { days } : {}),
    preferredMin,
    ...(answers.timeMin !== undefined ? { fixedTime: true } : {}),
    ...(placeId ? { placeId } : {}),
    preset: { id, training: id === 'idioma' ? `${key}:${language}` : key },
    status: 'activa',
  }
}

/** La sesión número `n` de una meta del catálogo (alterna Suave / Intervalos / Largo…). */
export function catalogSession(goal: Pick<Goal, 'preset'>, n: number): CatalogSession | null {
  const preset = goal.preset
  if (!preset || preset.id === 'gimnasio') return null
  const def = CATALOG[preset.id as CatalogId]
  if (!def) return null
  const [key, language = 'inglés'] = preset.training.split(':')
  const variant = def.variants[key]
  if (!variant?.sessions.length) return null
  const session = variant.sessions[n % variant.sessions.length]
  return { ...session, title: capital(withLanguage(session.title, language)), notes: withLanguage(session.notes, language) }
}

/** La variante elegida (para el recomendador y el resumen). */
export function catalogVariant(id: CatalogId, answers: PresetAnswers): Variant {
  const def = CATALOG[id]
  return def.variants[answers.variant ?? Object.keys(def.variants)[0]]
}

/** Frase grabada del cierre. */
export function catalogTipLine(id: CatalogId, answers: PresetAnswers): string {
  return `${id}-listo-${answers.variant ?? Object.keys(CATALOG[id].variants)[0]}`
}
