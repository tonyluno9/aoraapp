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
