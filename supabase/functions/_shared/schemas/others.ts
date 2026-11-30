/**
 * Salidas de estimate, analyze_day, replan, ask, profile_update y weekly_review
 * (docs/04 §5.2–§5.7), con la misma forma que el contrato.
 */
import type { AnalyzeDayResult, AskResult, AuraResult, EstimateResult, ProfileUpdateResult, ReplanResult } from '../contracts.ts'
import { z } from '../deps.ts'
import { Attendance, Hhmm, IsoDate, Step, assertShape } from './common.ts'

export const EstimateOutput = assertShape<EstimateResult>()(
  z.object({
    duration_min: z.number().int(),
    min_min: z.number().int(),
    max_min: z.number().int(),
    attendance: Attendance,
    machine_min: z.number().int().nullable(),
    steps: z.array(Step),
    off_topic: z.boolean(),
  }),
)

export const AnalyzeDayOutput = assertShape<AnalyzeDayResult>()(
  z.object({
    headline: z.string().describe('Máximo 80 caracteres'),
    bullets: z.array(z.string()).describe('Hasta 3, de máximo 120 caracteres'),
    tone: z.enum(['animo', 'neutral', 'alerta']),
    suggestion_ids: z.array(z.string()),
    off_topic: z.boolean(),
  }),
)

export const ReplanOutput = assertShape<ReplanResult>()(
  z.object({
    rules: z.array(
      z.object({
        kind: z.enum(['ventana_categoria', 'no_antes_de', 'no_despues_de', 'liberar_dia', 'agrupar_dia', 'descansos', 'bloque_concentracion']),
        category: z.string().nullable(),
        days: z.array(z.number().int()),
        start: Hhmm.nullable(),
        end: Hhmm.nullable(),
        value_min: z.number().int().nullable(),
      }),
    ),
    moves: z.array(z.object({ id: z.string(), day: IsoDate, time: Hhmm.nullable() })).describe('Máximo 15'),
    explanation: z.string().describe('Máximo 200 caracteres'),
    clarification: z.string().nullable(),
    needs_escalation: z.boolean(),
    off_topic: z.boolean(),
  }),
)

export const AskOutput = assertShape<AskResult>()(
  z.object({
    answer: z.string().describe('Máximo 240 caracteres'),
    fits: z.boolean().nullable(),
    proposal: z
      .object({
        title: z.string(),
        day: IsoDate,
        time: Hhmm.nullable(),
        duration_min: z.number().int(),
        place: z.string().nullable(),
      })
      .nullable(),
    needs_more_info: z.string().nullable(),
    off_topic: z.boolean(),
  }),
)

export const AuraOutput = assertShape<AuraResult>()(
  z.object({
    kind: z.enum(['respuesta', 'tarea', 'comando', 'fuera_de_tema']),
    reply: z.string().describe('Máximo 240 caracteres, para decirse en voz alta'),
    text: z.string().nullable().describe('Tarea: la frase para anotar. Comando: la orden simple. Si no, null'),
    memory: z
      .object({
        add: z.array(
          z.object({
            text: z.string().describe('Dato duradero sobre la persona, en segunda persona, máximo 140 caracteres'),
            kind: z.enum(['preferencia', 'persona', 'lugar', 'proyecto', 'rutina', 'patron', 'meta', 'otro']),
          }),
        ),
        update: z.array(z.object({ id: z.string().describe('Número de la nota en <memoria>, como "n3"'), text: z.string() })),
        remove: z.array(z.string().describe('Número de la nota en <memoria>, como "n3"')),
      })
      .nullable()
      .describe('Solo si dijo algo duradero sobre sí mismo o corrigió una nota; si no, null'),
    summary: z
      .string()
      .nullable()
      .describe('Solo si hay <por_resumir>: <resumen> actualizado con lo importante, máximo 600 caracteres; si no, null'),
  }),
)

/** Repaso nocturno: cambios a la memoria (docs/17 §3.2). */
export const AuraNightlyOutput = z.object({
  memory: z.object({
    add: z.array(
      z.object({
        text: z.string().describe('Algo que notaste, en segunda persona, máximo 140 caracteres'),
        kind: z.enum(['preferencia', 'persona', 'lugar', 'proyecto', 'rutina', 'patron', 'meta', 'otro']),
      }),
    ),
    update: z.array(z.object({ id: z.string().describe('Número de la nota, como "n3"'), text: z.string() })),
    remove: z.array(z.string().describe('Número de la nota repetida u obsoleta, como "n3"')),
  }),
})

export const ProfileUpdateOutput = assertShape<ProfileUpdateResult>()(
  z.object({
    facts: z.array(
      z.object({
        key: z.enum([
          'age',
          'display_name',
          'occupation',
          'sleep_target_min',
          'sleep_start',
          'wake',
          'shift',
          'transport',
          'place',
          'fixed_block',
          'preferred_window',
        ]),
        value: z.string(),
        days: z.array(z.number().int()),
        valid_from: IsoDate.nullable(),
        valid_until: IsoDate.nullable(),
      }),
    ),
    off_topic: z.boolean(),
  }),
)

/** Repaso semanal (solo servidor; no está en el contrato del cliente). */
export const WeeklyReviewOutput = z.object({
  headline: z.string(),
  wins: z.array(z.string()),
  watch: z.array(z.string()),
  next_week_tip: z.string(),
})
export type WeeklyReviewContent = z.infer<typeof WeeklyReviewOutput>
