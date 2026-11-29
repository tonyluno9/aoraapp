/**
 * Utilidades de texto puras (sin Deno ni npm): se prueban con Vitest y las usan las funciones.
 */

/** NFC, espacios colapsados y sin espacios al inicio ni al final (docs/04 §4.1). */
export function normalizeText(text: string): string {
  return text.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

/** Minúsculas y sin acentos, para comparar con patrones (la ñ se conserva). */
export function foldText(text: string): string {
  return normalizeText(text)
    .toLowerCase()
    .replace(/ñ/g, '\u0000')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\u0000/g, 'ñ')
}

/**
 * Convierte texto de la persona en dato seguro para el mensaje: `<` y `>` pasan a `‹` y `›`
 * para que nadie pueda cerrar ni abrir etiquetas (docs/04 §4.4).
 */
export function escapeTags(text: string): string {
  return text.replace(/</g, '‹').replace(/>/g, '›')
}

/** Valor seguro para un atributo entre comillas dobles. */
export function escapeAttr(text: string): string {
  return escapeTags(text).replace(/"/g, "'").replace(/[\r\n]+/g, ' ')
}

/** Recorta a `max` caracteres (por puntos de código) sin partir pares sustitutos. */
export function truncate(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length <= max ? text : chars.slice(0, max).join('')
}

/** Longitud en puntos de código (lo que la persona ve como caracteres). */
export function charLength(text: string): number {
  return Array.from(text).length
}

export const URL_PATTERN = /\b(?:https?:\/\/|www\.)\S+/i
