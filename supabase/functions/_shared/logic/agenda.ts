/**
 * Ayudas del servidor para la agenda compacta (docs/04 §3). La agenda la arma el cliente; aquí
 * solo se recorta, se escapa y se calcula la entrada del hash de contexto.
 */
import { escapeTags, normalizeText } from './text.ts'

const DAY_LINE = /^(lun|mar|mie|mié|jue|vie|sab|sáb|dom)\s/i
const HEADER_KEEP = /^(HOY|SUEÑO|HORARIO|LUGARES|TRASLADOS|TRANSPORTE|RECURSOS|REGLAS)\b/

/** Limpia la agenda: sin líneas vacías, sin espacios sobrantes y con `<`/`>` escapados. */
export function sanitizeAgenda(agenda: string): string {
  return agenda
    .split(/\r?\n/)
    .map((line) => escapeTags(line.normalize('NFC').replace(/[\t ]+/g, ' ').trim()))
    .filter((line) => line.length > 0)
    .join('\n')
}

/**
 * Recorta la agenda a `maxChars` descartando primero los días lejanos (las últimas líneas de
 * OCUPADO), luego PENDIENTES y al final cortando las líneas de encabezado largas.
 */
export function trimAgenda(agenda: string, maxChars: number): string {
  let lines = sanitizeAgenda(agenda).split('\n')
  const size = () => lines.join('\n').length
  if (size() <= maxChars) return lines.join('\n')

  // 1) Días lejanos: la agenda va en orden cronológico, se quitan de abajo hacia arriba.
  for (let i = lines.length - 1; i >= 0 && size() > maxChars; i--) {
    if (DAY_LINE.test(lines[i])) lines.splice(i, 1)
  }
  // 2) Pendientes.
  if (size() > maxChars) lines = lines.filter((line) => !line.startsWith('PENDIENTES'))
  // 3) Encabezados: se cortan a 200 caracteres y se quitan los no esenciales.
  if (size() > maxChars) lines = lines.map((line) => (line.length > 200 ? `${line.slice(0, 197)}…` : line))
  if (size() > maxChars) lines = lines.filter((line) => HEADER_KEEP.test(line) || line === 'OCUPADO')
  const joined = lines.join('\n')
  return joined.length <= maxChars ? joined : joined.slice(0, maxChars)
}

/**
 * Texto que entra al hash de contexto: todas las líneas, con la hora de la línea HOY redondeada
 * a la media hora (dos llamadas en la misma media hora con la misma agenda comparten caché).
 */
export function contextHashInput(agenda: string): string {
  return sanitizeAgenda(agenda).replace(/\bHORA (\d{2}):(\d{2})\b/, (_m, h: string, m: string) => {
    return `HORA ${h}:${Number(m) < 30 ? '00' : '30'}`
  })
}

/** Fecha de hoy (YYYY-MM-DD) que dice la agenda, o null. */
export function todayFromAgenda(agenda: string): string | null {
  const match = /^HOY (\d{4}-\d{2}-\d{2})\b/m.exec(agenda)
  return match ? match[1] : null
}

/** Fecha local YYYY-MM-DD de un instante en una zona horaria. */
export function localDate(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** Suma días a una fecha YYYY-MM-DD (calendario, sin zona). */
export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + days))
  return date.toISOString().slice(0, 10)
}

/** Texto compacto de una línea para cualquier valor de payload (sin JSON anidado largo). */
export function payloadLine(value: unknown, maxChars: number): string {
  let text: string
  if (typeof value === 'string') text = value
  else if (Array.isArray(value)) text = value.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join('\n')
  else if (value && typeof value === 'object') text = JSON.stringify(value)
  else text = value === undefined || value === null ? '' : String(value)
  return escapeTags(normalizeLines(text)).slice(0, maxChars)
}

function normalizeLines(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => normalizeText(line))
    .filter(Boolean)
    .join('\n')
}
