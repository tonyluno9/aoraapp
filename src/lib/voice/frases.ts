import catalog from './frases.json'

/**
 * Catálogo de frases pregrabadas con la voz de AORA (docs/15-voz.md §4, capa 1).
 * La app sigue llamando a `speak('Aquí está tu semana')`; si ese texto está en el catálogo,
 * suena su mp3 de `public/voz/` y no la voz del navegador.
 */
export interface Frase {
  id: string
  muestra: string
  dice: string[]
  emocion: string
  velocidad: number
}

export const FRASES: Frase[] = catalog.frases

/** Minúsculas, sin acentos, sin comillas ni puntuación: así "Listo, modo día." = "listo modo dia". */
export function normalizeLine(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const BY_TEXT = new Map(FRASES.map((frase) => [normalizeLine(frase.muestra), frase]))

export function findLine(text: string): Frase | null {
  return BY_TEXT.get(normalizeLine(text)) ?? null
}

const lastVariant = new Map<string, number>()

/** Escoge una variante distinta a la última que sonó de esa frase (1, 2…). */
export function pickVariant(frase: Frase, random: () => number = Math.random): number {
  const count = frase.dice.length
  if (count <= 1) return 1
  const last = lastVariant.get(frase.id)
  let next = 1 + Math.floor(random() * count)
  if (next === last) next = (next % count) + 1
  lastVariant.set(frase.id, next)
  return next
}

/** Ruta del mp3 de una variante, respetando la base de la app (GitHub Pages: /aoraapp/). */
export function lineAudioPath(frase: Frase, variant: number, base = import.meta.env.BASE_URL): string {
  return `${base.replace(/\/?$/, '/')}voz/${frase.id}-${variant}.mp3`
}

/** Texto para la voz del navegador: sin gestos "(chuckle)" ni pausas "<#0.2#>". */
export function plainSpeech(text: string): string {
  return text
    .replace(/<#[\d.]+#>/g, ' ')
    .replace(/\((?:laughs|chuckle|inhale|exhale|breath|sighs|gasps|emm)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
