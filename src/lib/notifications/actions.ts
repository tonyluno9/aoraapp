/**
 * Lo que pidió la persona desde un botón del aviso. El service worker abre la app con
 * `?accion=<id>` (public/sw.js) y la app hace el cambio. Se aceptan varios nombres para no
 * depender de cómo los mande el servidor ("hecho", "complete", "posponer-15", "+5"…).
 */
export type NotificationAction =
  | { kind: 'completar' }
  | { kind: 'posponer'; minutes: number }
  | { kind: 'abrir' }
  | { kind: 'nada' }
  /** "Reacomódala" (avisos de Aura): al primer hueco libre desde ahora. */
  | { kind: 'reacomodar' }

const COMPLETE = new Set(['hecho', 'hecha', 'completar', 'complete', 'done', 'si', 'sí', 'listo', 'ya'])
const OPEN = new Set(['abrir', 'open', 'ver'])
const NOTHING = new Set(['no', 'todavia', 'todavía', 'despues', 'después', 'ya-sali', 'ya_sali', 'salí', 'sali'])

export function parseNotificationAction(raw: string | null | undefined): NotificationAction | null {
  if (!raw) return null
  const value = raw.trim().toLowerCase()
  if (value.length === 0) return null
  if (COMPLETE.has(value)) return { kind: 'completar' }
  if (/^(?:reacomodar|reacomodala|reacomódala|mover|muevela|muévela)$/.test(value)) return { kind: 'reacomodar' }
  if (OPEN.has(value)) return { kind: 'abrir' }
  if (NOTHING.has(value)) return { kind: 'nada' }
  if (/^(posponer|postpone|snooze|\+)/.test(value)) {
    const minutes = Number(value.match(/(\d+)/)?.[1] ?? 15)
    return { kind: 'posponer', minutes: Math.min(24 * 60, Math.max(1, minutes)) }
  }
  return { kind: 'abrir' }
}
