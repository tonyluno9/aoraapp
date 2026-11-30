import type { OccupationId } from './onboarding'

/**
 * Respuestas habladas de la bienvenida (sin IA, sin internet): "me llamo Ana", "soy estudiante
 * y trabajo en un restaurante", "ocho horas y media". Sin estado, para poder probarlo.
 */

function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** "Me llamo ana maría" → "Ana María". Vacío si no se entiende un nombre. */
export function parseNameAnswer(raw: string): string {
  const text = raw
    .trim()
    .replace(/[.,!¡¿?]+/g, ' ')
    .replace(
      /^(?:(?:hola|oye|pues|bueno|este|eh|mm+)[\s,]+)*(?:me\s+llamo|mi\s+nombre\s+es|ll[aá]mame|dime|puedes\s+decirme|me\s+puedes\s+decir|me\s+dicen|soy)\s+/i,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim()
  const words = text.split(' ').filter(Boolean).slice(0, 3)
  if (!words.length || words.join('').length > 40) return ''
  return words.map((word) => word.charAt(0).toLocaleUpperCase('es-MX') + word.slice(1).toLocaleLowerCase('es-MX')).join(' ')
}

const OCCUPATION_WORDS: Array<[OccupationId, RegExp]> = [
  ['estudiante', /\b(estudi\w*|escuela|universidad|uni|prepa\w*|preparatoria|carrera|facultad|secundaria|colegio|tesis|maestria|doctorado)\b/],
  ['oficina', /\b(oficina|empleado|empleada|empresa|corporativo|godin\w*|administrativ\w*|contador\w*|recursos humanos|banco)\b/],
  ['independiente', /\b(independiente|freelance\w*|free lance|por mi cuenta|emprend\w*|mi propio negocio|negocio propio|consultor\w*|disenador\w*|programador\w*)\b/],
  ['maquinas', /\b(impres\w*|3d|taller|maquina\w*|cnc|laser|torno|fabrica\w*|manufactura)\b/],
  ['turnos', /\b(turno\w*|enfermer\w*|hospital|guardia\w*|mesero\w*|restaurante|cocinero\w*|velador\w*|seguridad|call center|medico|doctora?)\b/],
  ['entreno', /\b(entren\w*|coach|instructor\w*|doy clases?|maestr[oa]|profesor\w*|docente|gimnasio|gym|yoga|personal trainer)\b/],
  ['casa', /\b(ama de casa|amo de casa|hogar|mama|papa|mis hijos|los ninos|familia|cuido a)\b/],
]

export interface OccupationAnswer {
  ids: OccupationId[]
  /** Lo que dijo, limpio, si no coincide con ninguna opción ("otro"). */
  other: string
}

/**
 * "Soy estudiante y trabajo en un restaurante" → estudiante + turnos. Hasta dos, como en la
 * pantalla. Si no coincide con nada, "otro" con lo que dijo ("Soy veterinaria" → Veterinaria).
 */
export function matchOccupations(raw: string): OccupationAnswer {
  const text = fold(raw)
  if (!text) return { ids: [], other: '' }
  const found = OCCUPATION_WORDS.filter(([, words]) => words.test(text)).map(([id]) => id)
  if (found.length) return { ids: found.slice(0, 2), other: '' }
  const cleaned = raw
    .trim()
    .replace(/[.!¡¿?]+/g, '')
    .replace(/^(?:pues|bueno|este|eh)[\s,]+/i, '')
    .replace(/^(?:me\s+dedico\s+a(?:l)?|trabajo\s+(?:de|como|en)|soy|estoy\s+en)\s+(?:(?:un|una|el|la|los|las)\s+)?/i, '')
    .trim()
    .slice(0, 40)
  return { ids: ['otro'], other: cleaned ? cleaned.charAt(0).toLocaleUpperCase('es-MX') + cleaned.slice(1) : '' }
}

const NUMBERS: Record<string, number> = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
}

/** "Ocho horas y media", "7.5", "como nueve" → minutos (entre 4 y 12 horas), o null. */
export function parseSleepHours(raw: string): number | null {
  const text = fold(raw.replace(',', '.'))
  const digits = /(\d{1,2}(?:\.\d)?)/.exec(raw.replace(',', '.'))
  let hours: number | null = digits ? Number(digits[1]) : null
  if (hours === null) {
    const word = text.split(' ').find((token) => token in NUMBERS)
    hours = word ? NUMBERS[word] : null
  }
  if (hours === null) return null
  if (/\by media\b/.test(text) && hours % 1 === 0) hours += 0.5
  if (/\by cuarto\b/.test(text) && hours % 1 === 0) hours += 0.25
  if (hours < 4 || hours > 12) return null
  return Math.round(hours * 60)
}

/** La opción más cercana de las que muestra la pantalla. */
export function nearestGoal(minutes: number, goals: number[]): number {
  return goals.reduce((best, goal) => (Math.abs(goal - minutes) < Math.abs(best - minutes) ? goal : best), goals[0])
}
