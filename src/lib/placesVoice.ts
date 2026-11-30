import type { PlaceKind, TransportModeId } from './types'
import type { ProfileUpdateResult } from '../../supabase/functions/_shared/contracts.ts'
import { callAI } from './ai/client'

/**
 * "Me muevo de mi casa a la escuela y al gym; a veces en camión, a veces en coche o en moto" →
 * lugares y medios de transporte, para la bienvenida (docs/09 §4.5). Primero reglas (sin IA);
 * luego, si hay nube, la acción `profile_update` (Haiku, ya publicada) para nombres propios
 * ("la Ibero", "el Oxxo de la esquina"). Nunca lanza.
 */

export interface PlacesAnswer {
  places: Array<{ name: string; kind: PlaceKind }>
  transport: TransportModeId[]
}

function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const TRANSPORT_WORDS: Array<[TransportModeId, RegExp]> = [
  ['transporte', /\b(camion|camiones|metro|metrobus|micro|microbus|pesero|combi|transporte|autobus|bus|tren|tren ligero|cablebus|trolebus|mexibus)\b/],
  ['coche', /\b(coche|carro|auto|automovil|uber|didi|taxi|camioneta|manejando)\b/],
  ['moto', /\b(moto|motocicleta|motoneta)\b/],
  ['bici', /\b(bici|bicicleta|ecobici|patineta|scooter)\b/],
  ['pie', /\b(caminando|a pie|camino|caminar)\b/],
]

/** Lugares que se dicen sin nombre propio, con su tipo y cómo se ven escritos. */
const PLACE_WORDS: Array<[RegExp, string, PlaceKind]> = [
  [/\bcasa de mi ([a-zñ]+)\b/, 'Casa de mi $1', 'otro'],
  [/\b(mi casa|casa)\b/, 'Casa', 'casa'],
  [/\b(universidad|uni|facultad)\b/, 'Universidad', 'escuela'],
  [/\b(prepa|preparatoria|bachillerato)\b/, 'Prepa', 'escuela'],
  [/\b(escuela|colegio|secundaria|primaria)\b/, 'Escuela', 'escuela'],
  [/\b(trabajo|oficina|chamba|empresa)\b/, 'Trabajo', 'trabajo'],
  [/\b(taller)\b/, 'Taller', 'trabajo'],
  [/\b(gimnasio|gym)\b/, 'Gimnasio', 'gimnasio'],
  [/\b(super|supermercado|mercado)\b/, 'Súper', 'tienda'],
  [/\b(biblioteca)\b/, 'Biblioteca', 'otro'],
  [/\b(hospital|clinica)\b/, 'Hospital', 'trabajo'],
  [/\b(iglesia)\b/, 'Iglesia', 'otro'],
  [/\b(parque)\b/, 'Parque', 'otro'],
]

export function transportIn(text: string): TransportModeId[] {
  const folded = fold(text)
  return TRANSPORT_WORDS.filter(([, words]) => words.test(folded)).map(([mode]) => mode)
}

function placeKindOf(name: string): PlaceKind {
  const folded = fold(name)
  return PLACE_WORDS.find(([words]) => words.test(folded))?.[2] ?? 'otro'
}

/** Solo reglas: lo que se reconoce sin IA. */
export function parsePlacesLocal(text: string): PlacesAnswer {
  const folded = fold(text)
  const places: PlacesAnswer['places'] = []
  let rest = folded
  for (const [pattern, label, kind] of PLACE_WORDS) {
    const match = pattern.exec(rest)
    if (!match) continue
    const name = label.replace('$1', match[1] ? match[1].charAt(0).toUpperCase() + match[1].slice(1) : '')
    if (!places.some((place) => place.name === name)) places.push({ name, kind })
    // "Casa de mi abuela" no debe contar también como "Casa".
    rest = rest.replace(match[0], ' ')
  }
  return { places, transport: transportIn(text) }
}

function merge(a: PlacesAnswer, b: PlacesAnswer): PlacesAnswer {
  const places = [...a.places]
  for (const place of b.places) {
    if (!places.some((item) => fold(item.name) === fold(place.name))) places.push(place)
  }
  return { places, transport: Array.from(new Set([...a.transport, ...b.transport])) }
}

/** Reglas y, si se puede, Haiku. */
export async function parsePlacesAnswer(text: string): Promise<PlacesAnswer> {
  const local = parsePlacesLocal(text)
  const response = await callAI({
    action: 'profile_update',
    text,
    context: { agenda: '', now: new Date().toISOString(), tz: 'America/Mexico_City', locale: 'es-MX' },
  })
  if (!response.ok) return local
  const result = response.result as ProfileUpdateResult
  const fromAI: PlacesAnswer = { places: [], transport: [] }
  for (const fact of result.facts) {
    if (fact.key === 'transport') fromAI.transport.push(...transportIn(fact.value))
    if (fact.key === 'place') {
      // "casa: Coyoacán" o "Universidad Iberoamericana": el nombre es lo que va antes de ":".
      const name = fact.value.split(/[:,(]/)[0].trim().slice(0, 40)
      if (name) fromAI.places.push({ name: name.charAt(0).toLocaleUpperCase('es-MX') + name.slice(1), kind: placeKindOf(name) })
    }
  }
  return merge(local, fromAI)
}
