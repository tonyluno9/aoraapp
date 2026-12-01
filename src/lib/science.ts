import type { Task } from './types'

/**
 * Lo que dice la ciencia sobre cuándo hacer las cosas para dormir bien (docs/18). AORA lo aplica
 * sin IA: al acomodar una tarea, la termina con tiempo antes de dormir; si tú pones una hora que
 * va en contra, te avisa (no te prohíbe nada). Cada regla trae su fuente.
 *
 * Importante: la evidencia NO dice que el ejercicio en la noche esté prohibido. Dice que el
 * ejercicio intenso que termina menos de 1–2 h antes de dormir puede retrasar el sueño; el
 * moderado en la noche no lo daña e incluso aumenta el sueño profundo.
 */

export type ActivityKind = 'ejercicio_pesado' | 'ejercicio_intenso' | 'ejercicio_suave' | 'cena' | 'cafeina' | 'preentreno' | 'alcohol' | 'siesta' | 'mental'

export interface ScienceRule {
  kind: ActivityKind
  /** Minutos que deben pasar entre que termina y la hora de dormir. */
  bufferMin: number
  /** true: AORA la acomoda respetándolo; false: solo avisa (citas sociales, horarios ajenos). */
  enforce: boolean
  /** Lo que se le dice a la persona. */
  why: string
  source: string
}

export const SCIENCE_RULES: Record<ActivityKind, ScienceRule> = {
  ejercicio_pesado: {
    kind: 'ejercicio_pesado',
    bufferMin: 180,
    enforce: true,
    why: 'Lo pesado (pesas, hipertrofia, fuerza, intervalos) termina 3 h antes de dormir: los estudios ven efecto en el sueño a menos de 1–2 h, y AORA deja margen.',
    source: 'Stutz et al., Sports Medicine 2019; Frimpong et al., Sleep Medicine Reviews 2021 (margen de AORA, docs/19)',
  },
  ejercicio_intenso: {
    kind: 'ejercicio_intenso',
    bufferMin: 120,
    enforce: true,
    why: 'El ejercicio intenso que termina menos de 2 h antes de dormir puede hacer que tardes más en dormirte; terminando antes, no afecta tu sueño.',
    source: 'Frimpong et al., Sleep Medicine Reviews 2021; Stutz et al., Sports Medicine 2019',
  },
  ejercicio_suave: {
    kind: 'ejercicio_suave',
    bufferMin: 60,
    enforce: true,
    why: 'El ejercicio moderado en la noche no daña el sueño (incluso aumenta el sueño profundo); basta con terminar una hora antes.',
    source: 'Stutz et al., Sports Medicine 2019; metaanálisis en red, Nature and Science of Sleep 2022',
  },
  cena: {
    kind: 'cena',
    bufferMin: 180,
    enforce: true,
    why: 'Cenar 3 h antes de dormir reduce el reflujo y las interrupciones del sueño.',
    source: 'Sleep Foundation; Mayo Clinic; UPMC',
  },
  cafeina: {
    kind: 'cafeina',
    bufferMin: 9 * 60,
    enforce: true,
    why: 'Un café le quita sueño a tu noche si lo tomas menos de unas 9 h antes de dormir.',
    source: 'Gardiner et al., Sleep Medicine Reviews 2023 (café: al menos 8.8 h antes)',
  },
  preentreno: {
    kind: 'preentreno',
    bufferMin: 13 * 60,
    enforce: true,
    why: 'Un preentreno tiene tanta cafeína que conviene tomarlo al menos 13 h antes de dormir.',
    source: 'Gardiner et al., Sleep Medicine Reviews 2023 (preentreno: al menos 13.2 h antes)',
  },
  alcohol: {
    kind: 'alcohol',
    bufferMin: 180,
    enforce: false,
    why: 'El alcohol te duerme más rápido pero corta el sueño REM y te despierta en la segunda mitad de la noche; entre más tarde y más cantidad, peor.',
    source: 'Ebrahim et al., Alcoholism: Clinical & Experimental Research 2013; Gardiner et al. 2025',
  },
  siesta: {
    kind: 'siesta',
    bufferMin: 8 * 60,
    enforce: true,
    why: 'Una siesta de 20 min, antes de las 3 p. m. (8 h antes de dormir), te despeja sin quitarte el sueño de la noche.',
    source: 'Brooks y Lack, Sleep 2006; Sleep Foundation',
  },
  mental: {
    kind: 'mental',
    bufferMin: 120,
    enforce: true,
    why: 'Lo pesado de la escuela o el trabajo termina 2 h antes de dormir, para ir bajando el ritmo.',
    source: 'Recomendación de AORA (rutina para bajar el ritmo antes de dormir)',
  },
}

/** Una siesta dura 20 min si no se dijo cuánto (las de más de 30 min dan modorra). */
export const NAP_MIN = 20
export const NAP_MAX = 30

/** Hora ideal (minutos del día) para recomendar, cuando hay hueco: el rendimiento físico sube por la tarde. */
export const IDEAL_START: Partial<Record<ActivityKind, number>> = {
  ejercicio_pesado: 17 * 60 + 30,
  ejercicio_intenso: 17 * 60 + 30,
  ejercicio_suave: 18 * 60,
  siesta: 14 * 60,
  cena: 19 * 60 + 30,
}

function fold(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()
}

const PATTERNS: Array<{ kind: ActivityKind; pattern: RegExp }> = [
  { kind: 'preentreno', pattern: /\b(?:pre ?entreno|pre-?workout|bebida energetica|energetica|red bull|monster)\b/ },
  { kind: 'cafeina', pattern: /\b(?:cafe|cafecito|capuchino|cappuccino|latte|espresso|americano|frappe|starbucks|mate|te negro|te verde|matcha)\b/ },
  { kind: 'alcohol', pattern: /\b(?:chelas?|cervezas?|copas?|tragos?|antro|bar|drinks?|vino|mezcal|tequila|peda|fiesta con alcohol)\b/ },
  { kind: 'siesta', pattern: /\b(?:siesta|dormir un rato|tomar una siesta|power nap|nap)\b/ },
  { kind: 'cena', pattern: /\b(?:cena|cenar|cenita)\b/ },
  {
    kind: 'ejercicio_pesado',
    pattern: /\b(?:pesas|hipertrofia|fuerza [ab]|torso|pierna|crossfit|hiit|intervalos|powerlifting|halterofilia)\b/,
  },
  { kind: 'ejercicio_suave', pattern: /\b(?:caminar|caminata|yoga|estiramientos?|estirar|pilates|meditar|paseo)\b/ },
  {
    kind: 'ejercicio_intenso',
    pattern: /\b(?:gym|gimnasio|pesas|crossfit|hiit|correr|carrera|running|spinning|box|boxeo|futbol|partido|basquet|natacion|nadar|entrenar|entreno|entrenamiento|bici|ciclismo|tenis|padel|funcional|ejercicio|rutina de pierna|pierna|cardio)\b/,
  },
]

/** De qué tipo es la tarea para la ciencia del sueño (null si no aplica ninguna regla). */
export function activityKind(task: Pick<Task, 'title' | 'category' | 'durationMin' | 'attendance'>): ActivityKind | null {
  const title = fold(task.title)
  for (const { kind, pattern } of PATTERNS) if (pattern.test(title)) return kind
  if (task.attendance !== 'desatendida' && (task.category === 'escuela' || task.category === 'trabajo') && task.durationMin >= 30) return 'mental'
  return null
}

/** Cuánto antes de dormir debe terminar al acomodarla sola (0 si no hay regla que lo exija). */
export function bedtimeBufferMin(task: Pick<Task, 'title' | 'category' | 'durationMin' | 'attendance'>): number {
  const kind = activityKind(task)
  if (!kind) return 0
  const rule = SCIENCE_RULES[kind]
  return rule.enforce ? rule.bufferMin : 0
}

/** Minutos del día de la hora de dormir que le toca a esa noche (dormir a la 1:00 es de esa noche). */
export function bedtimeOfNight(bedtimeMin: number): number {
  return bedtimeMin < 6 * 60 ? bedtimeMin + 24 * 60 : bedtimeMin
}

/**
 * Si una hora puesta por la persona va contra lo que dice la ciencia, el aviso ("Ojo: …") con la
 * hora a la que debería terminar. null si está bien.
 */
export function scienceWarning(
  task: Pick<Task, 'title' | 'category' | 'durationMin' | 'attendance' | 'scheduledAt'>,
  bedtimeMin: number,
): string | null {
  if (!task.scheduledAt) return null
  const kind = activityKind(task)
  if (!kind) return null
  const rule = SCIENCE_RULES[kind]
  const at = new Date(task.scheduledAt)
  const start = at.getHours() * 60 + at.getMinutes()
  // Lo de la madrugada (antes de las 6) cuenta como de la noche anterior.
  const startOfNight = start < 6 * 60 ? start + 24 * 60 : start
  const end = startOfNight + task.durationMin
  const limit = bedtimeOfNight(bedtimeMin) - rule.bufferMin
  if (end <= limit) return null
  const clock = (minutes: number) => {
    const value = ((minutes % (24 * 60)) + 24 * 60) % (24 * 60)
    return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
  }
  return `Ojo: ${rule.why} Lo ideal es que termine antes de las ${clock(limit)}.`
}

/** Para Haiku: las reglas en una línea cada una (sus consejos siguen lo mismo que el motor). */
export function scienceFacts(): string[] {
  return Object.values(SCIENCE_RULES).map((rule) => `${rule.kind}: terminar ${rule.bufferMin / 60} h antes de dormir${rule.enforce ? '' : ' (solo aviso)'} — ${rule.why} [${rule.source}]`)
}

/** Tareas nuevas: una siesta sin duración dicha dura 20 min (y nunca más de 30 si no se pidió). */
export function applyScienceDefaults<T extends { title: string; category: Task['category']; durationMin: number; raw?: string; attendance?: Task['attendance'] }>(
  tasks: T[],
  hasExplicitDuration: (raw: string) => boolean,
): T[] {
  return tasks.map((task) => {
    if (activityKind(task) !== 'siesta' || (task.raw && hasExplicitDuration(task.raw))) return task
    return { ...task, durationMin: Math.min(NAP_MAX, NAP_MIN) }
  })
}
