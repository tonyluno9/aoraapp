/** Salida de `interpret` (docs/04 §5.1) = InterpretResult del contrato. */
import type { InterpretResult } from '../contracts.ts'
import { z } from '../deps.ts'
import { Attendance, Category, Hhmm, IsoDate, Step, assertShape } from './common.ts'

export const InterpretOutput = assertShape<InterpretResult>()(
  z.object({
    tasks: z.array(
      z.object({
        title: z.string().describe('Corto, en infinitivo o sustantivo, sin fecha ni hora'),
        category: Category,
        priority: z.enum(['alta', 'media', 'baja']),
        duration_min: z.number().int().nullable(),
        duration_estimated: z.boolean(),
        day: IsoDate.nullable().describe('Día en que va'),
        time: Hhmm.nullable().describe('Hora fija si la dijo'),
        deadline: z.string().nullable().describe('YYYY-MM-DDTHH:MM hora local'),
        alt_days: z.array(IsoDate).describe('"el jueves o el viernes"'),
        place: z.string().nullable().describe('Código de LUGARES (c, e…) o nombre nuevo'),
        attendance: Attendance,
        resource: z.string().nullable().describe('Código r1 o nombre nuevo ("Impresora 3D")'),
        setup_min: z.number().int().nullable(),
        teardown_min: z.number().int().nullable(),
        after_index: z.number().int().nullable().describe('Va después de la tarea con este índice'),
        steps: z.array(Step),
        reminder_min: z.number().int().optional(),
        recurrence: z
          .object({
            freq: z.enum(['daily', 'weekly', 'monthly']),
            interval: z.number().int(),
            by_day: z.array(z.number().int()),
            by_month_day: z.number().int().nullable(),
            until: IsoDate.nullable(),
          })
          .nullable(),
      }),
    ),
    constraints: z.array(
      z.object({
        kind: z.enum([
          'no_antes_de',
          'no_despues_de',
          'bloqueo',
          'recurso_ventana',
          'ventana_categoria',
          'transporte_no_disponible',
          'transporte_disponible',
        ]),
        subject: z.string().nullable().describe('Recurso, categoría o medio (coche, moto…)'),
        start: Hhmm.nullable(),
        end: Hhmm.nullable(),
        days: z.array(z.number().int()).describe('0 domingo a 6 sábado; vacío = todos'),
        valid_from: IsoDate.nullable(),
        valid_until: IsoDate.nullable(),
      }),
    ),
    clarification: z.string().nullable().describe('UNA pregunta corta si algo es ambiguo'),
    clarification_options: z.array(z.string()).describe('2 a 4 respuestas rápidas'),
    needs_escalation: z.boolean(),
    off_topic: z.boolean(),
  }),
)

/**
 * Esquema que se manda a Claude. La API acepta como máximo 16 campos con uniones (nullable) por
 * esquema y `InterpretOutput` tiene 18. Aquí los textos de las restricciones y el `until` de la
 * repetición son cadenas donde "" significa "no aplica"; `normalizeInterpret` los vuelve null para
 * que el resto del código siga recibiendo exactamente `InterpretResult`.
 */
const NONE = 'Cadena vacía "" si no aplica'
const wireTask = InterpretOutput.shape.tasks.element
export const InterpretWire = z.object({
  tasks: z.array(
    wireTask.extend({
      // Sin unión (nullable): el tope de la API es 16 por esquema.
      reminder_min: z.number().int().describe('Si pide que le recuerdes o avises: minutos antes (0 = a la hora). -1 si no'),
      recurrence: z
        .object({
          freq: z.enum(['daily', 'weekly', 'monthly']),
          interval: z.number().int(),
          by_day: z.array(z.number().int()),
          by_month_day: z.number().int().nullable(),
          until: z.string().describe(`YYYY-MM-DD. ${NONE}`),
        })
        .nullable(),
    }),
  ),
  constraints: z.array(
    z.object({
      kind: InterpretOutput.shape.constraints.element.shape.kind,
      subject: z.string().describe(`Recurso, categoría o medio (coche, moto…). ${NONE}`),
      start: z.string().describe(`HH:MM 24 h. ${NONE}`),
      end: z.string().describe(`HH:MM 24 h. ${NONE}`),
      days: z.array(z.number().int()).describe('0 domingo a 6 sábado; vacío = todos'),
      valid_from: z.string().describe(`YYYY-MM-DD. ${NONE}`),
      valid_until: z.string().describe(`YYYY-MM-DD. ${NONE}`),
    }),
  ),
  clarification: InterpretOutput.shape.clarification,
  clarification_options: InterpretOutput.shape.clarification_options,
  needs_escalation: z.boolean(),
  off_topic: z.boolean(),
})

type InterpretWireResult = z.infer<typeof InterpretWire>

const orNull = (value: string): string | null => (value.trim() === '' ? null : value)

/** Convierte la salida del modelo (cadenas vacías) al contrato (null). */
export function normalizeInterpret(wire: InterpretWireResult): InterpretResult {
  return {
    ...wire,
    tasks: wire.tasks.map((task) => ({
      ...task,
      // El modelo a veces manda "" en vez de null en estos campos; para el contrato es lo mismo.
      day: task.day === null ? null : orNull(task.day),
      time: task.time === null ? null : orNull(task.time),
      deadline: task.deadline === null ? null : orNull(task.deadline),
      place: task.place === null ? null : orNull(task.place),
      resource: task.resource === null ? null : orNull(task.resource),
      recurrence: task.recurrence ? { ...task.recurrence, until: orNull(task.recurrence.until) } : null,
    })),
    constraints: wire.constraints.map((constraint) => ({
      ...constraint,
      subject: orNull(constraint.subject),
      start: orNull(constraint.start),
      end: orNull(constraint.end),
      valid_from: orNull(constraint.valid_from),
      valid_until: orNull(constraint.valid_until),
    })),
  }
}
