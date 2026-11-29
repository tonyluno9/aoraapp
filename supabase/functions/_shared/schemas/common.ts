/**
 * Piezas comunes de los esquemas de salida (docs/04 §5). El JSON schema de salida estructurada
 * no admite mínimos/máximos ni longitudes: los rangos se revisan en logic/validate.ts.
 */
import { z } from '../deps.ts'

export const Category = z.enum(['escuela', 'trabajo', 'salud', 'personal', 'deporte'])
export const Hhmm = z.string().describe('HH:MM 24 h')
export const IsoDate = z.string().describe('YYYY-MM-DD')
export const Attendance = z.enum(['presente', 'desatendida'])
export const Step = z.object({ title: z.string(), duration_min: z.number().int() })

/** Afirma en tiempo de compilación que el esquema produce el tipo del contrato. */
export function assertShape<Contract>() {
  return <Schema extends z.ZodType<Contract>>(schema: Schema) => schema
}
