/**
 * Leer un horario (foto o PDF) con la IA: esquema de salida, instrucciones y validación.
 * Sin APIs de Deno: se prueba con Vitest. La función está en supabase/functions/horario.
 */

/** Tipos de archivo que acepta Claude: imágenes y PDF. */
export const HORARIO_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'] as const
export type HorarioMediaType = (typeof HORARIO_MEDIA_TYPES)[number]

/** Tamaño máximo del archivo ya en base64 (la app reduce las fotos antes de mandarlas). */
export const HORARIO_MAX_BASE64 = 6 * 1024 * 1024

export interface HorarioBlock {
  /** "Cálculo", "Turno", "Trabajo". */
  label: string
  /** 0 domingo a 6 sábado. */
  days: number[]
  /** 'HH:MM' 24 h. */
  start: string
  end: string
}

export interface HorarioResult {
  /** false si la imagen no parece un horario o no se alcanza a leer. */
  legible: boolean
  blocks: HorarioBlock[]
}

export const HORARIO_SYSTEM = `Lees horarios de escuela o de trabajo (fotos, capturas o PDF) y devuelves sus bloques fijos.

Reglas:
- Un bloque por materia, turno o actividad que se repite, con los días de la semana en que ocurre (0 domingo, 1 lunes … 6 sábado) y su hora de inicio y fin en formato 24 h "HH:MM".
- Si la misma materia está a la misma hora en varios días, júntala en un solo bloque con todos esos días. Si cambia de hora según el día, haz un bloque por horario.
- "label": el nombre corto como aparece (materia, "Turno", "Trabajo"), sin códigos de grupo ni salón, máximo 40 caracteres.
- Si una hora dice "7" sin minutos es "07:00". Horas de la tarde sin "pm" en tablas de 1 a 12: usa el orden de la tabla para decidir.
- Ignora recesos, encabezados, nombres de maestros y salones.
- Si no es un horario o no se alcanza a leer, "legible": false y "blocks" vacío.`

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/

function toMinutes(value: string): number | null {
  const match = HHMM.exec(value)
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

/**
 * Limpia lo que devolvió el modelo: horas válidas, fin después del inicio, días 0–6 sin
 * repetir, etiquetas cortas, y como mucho 30 bloques.
 */
export function cleanHorario(result: HorarioResult): HorarioResult {
  const blocks: HorarioBlock[] = []
  for (const block of result.blocks ?? []) {
    const start = toMinutes(block.start)
    const end = toMinutes(block.end)
    const days = Array.from(new Set((block.days ?? []).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))).sort((a, b) => a - b)
    const label = (block.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)
    if (start === null || end === null || end <= start || !days.length || !label) continue
    blocks.push({ label, days, start: block.start, end: block.end })
    if (blocks.length >= 30) break
  }
  return { legible: Boolean(result.legible) && blocks.length > 0, blocks }
}
