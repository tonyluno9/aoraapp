/**
 * Medición de Aura con frases reales (docs/04 §2e). Corre cada frase de evals/aura-frases.json
 * contra Haiku con las MISMAS instrucciones, agenda y formato que producción (función `ai`,
 * acción `aura`), la pasa por la misma lógica de la app (`ordersToIntents`) y revisa que termine
 * haciendo lo esperado. También mide qué harían solo las reglas (sin IA), el respaldo.
 *
 *   npm run evaluar:aura              Necesita ANTHROPIC_API_KEY. ~70 frases ≈ US$0.03 con Haiku 5.5.
 *
 * Sin llave, solo mide las reglas. El resultado queda en evals/resultados/aura-<fecha>.json.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'vitest'
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod/v4'
import { AURA_SYSTEM } from '../supabase/functions/_shared/prompts/aura'
import { buildUserContent } from '../supabase/functions/_shared/logic/userContent'
import { ACTION_BUDGETS } from '../supabase/functions/_shared/logic/budgets'
import { buildContext } from '../src/lib/ai/router'
import { useAppStore } from '../src/store/useAppStore'
import { answerFor } from '../src/lib/voice/answers'
import { ordersToIntents } from '../src/lib/voice/orders'
import { parseVoiceCommands, type VoiceIntent } from '../src/lib/voice/commands'

interface Caso {
  categoria: string
  frase: string
  espera: string[]
  titulo?: string
  contiene?: string[]
}

const MODEL = 'claude-haiku-5-5'
const ROOT = join(__dirname, '..')
const casos = (JSON.parse(readFileSync(join(ROOT, 'evals', 'aura-frases.json'), 'utf8')) as { casos: Caso[] }).casos

// La misma salida que pide producción (supabase/functions/_shared/schemas/others.ts → AuraOutput).
const AuraOutput = z.object({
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
  summary: z.string().nullable().describe('Solo si hay <por_resumir>: <resumen> actualizado; si no, null'),
})

/** Lo que la app termina haciendo, como etiquetas: "move", "app:comidas", "capture"… */
function labels(intents: VoiceIntent[]): string[] {
  // Anotar algo nuevo es lo mismo como tarea o dentro de un comando ("anota:").
  return intents.map((intent) => (intent.kind === 'app' ? (intent.order.op === 'anota' ? 'capture' : `app:${intent.order.op}`) : intent.kind))
}

function grade(caso: Caso, got: string[], text: string): { ok: boolean; why: string } {
  const missing = caso.espera.filter((label) => !got.includes(label))
  if (missing.length) return { ok: false, why: `faltó ${missing.join(', ')}` }
  if (caso.titulo && !new RegExp(caso.titulo, 'i').test(text)) return { ok: false, why: `el texto no trae /${caso.titulo}/` }
  for (const pattern of caso.contiene ?? []) {
    if (!new RegExp(pattern, 'i').test(text)) return { ok: false, why: `el texto no trae /${pattern}/` }
  }
  return { ok: true, why: '' }
}

/** Lo que harían solo las reglas (sin IA). */
function rules(caso: Caso): { got: string[]; text: string } {
  const intents = parseVoiceCommands(caso.frase)
  const got = labels(intents).map((label) => (label === 'ai' ? 'ia' : label === 'answer' ? 'respuesta' : label === 'offtopic' ? 'fuera' : label))
  const text = intents.map((intent) => ('text' in intent && typeof intent.text === 'string' ? intent.text : 'query' in intent ? String(intent.query) : '')).join(' ')
  return { got, text }
}

async function haiku(client: Anthropic, caso: Caso, agenda: string, state: string) {
  const userContent = buildUserContent('aura', { agenda, text: caso.frase, payload: { state } })
  const started = Date.now()
  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: ACTION_BUDGETS.aura.maxTokens,
    thinking: { type: 'disabled' },
    system: [{ type: 'text', text: AURA_SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: userContent }],
    output_config: { format: zodOutputFormat(AuraOutput), effort: 'low' },
  })
  const result = response.parsed_output
  const ms = Date.now() - started
  if (!result) return { got: ['sin-respuesta'], text: '', reply: '', ms, usage: response.usage }
  const got =
    result.kind === 'tarea'
      ? ['capture']
      : result.kind === 'respuesta'
        ? ['respuesta']
        : result.kind === 'fuera_de_tema'
          ? ['fuera']
          : labels(ordersToIntents(result.text ?? ''))
  return { got, text: result.text ?? '', reply: result.reply, ms, usage: response.usage }
}

async function pool<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) {
        const index = next++
        out[index] = await work(items[index])
      }
    }),
  )
  return out
}

describe('medición de Aura con frases reales', () => {
  it('corre las frases', async () => {
    const now = new Date()
    const app = useAppStore.getState()
    const { context } = buildContext(app, now, 'aura')
    const state = [
      answerFor({ kind: 'answer', topic: 'estado', text: '' }, app, now),
      answerFor({ kind: 'answer', topic: 'siguiente', text: '' }, app, now),
      answerFor({ kind: 'answer', topic: 'sueno', text: '' }, app, now),
    ].join(' ')

    const ruleRows = casos.map((caso) => {
      const result = rules(caso)
      return { ...caso, reglas: result, reglasOk: grade(caso, result.got, result.text) }
    })

    const key = process.env.ANTHROPIC_API_KEY
    let rows: Array<Record<string, unknown>> = ruleRows
    let cost = 0
    if (key) {
      const client = new Anthropic({ apiKey: key })
      const results = await pool(casos, 5, async (caso) => {
        try {
          return await haiku(client, caso, context.agenda, state)
        } catch (error) {
          return { got: ['error'], text: String(error).slice(0, 200), reply: '', ms: 0, usage: null }
        }
      })
      rows = ruleRows.map((row, index) => {
        const result = results[index]
        const usage = result.usage as { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } | null
        // Haiku 5.5: $0.10 / $0.50 por millón (lectura de caché a una décima).
        cost += ((usage?.input_tokens ?? 0) * 0.1 + (usage?.cache_read_input_tokens ?? 0) * 0.01 + (usage?.output_tokens ?? 0) * 0.5) / 1e6
        return { ...row, haiku: result, haikuOk: grade(row as Caso, result.got, result.text) }
      })
    }

    // Resumen por categoría.
    const byCategory = new Map<string, { total: number; reglas: number; haiku: number }>()
    for (const row of rows) {
      const entry = byCategory.get(row.categoria as string) ?? { total: 0, reglas: 0, haiku: 0 }
      entry.total += 1
      if ((row.reglasOk as { ok: boolean }).ok) entry.reglas += 1
      if ((row.haikuOk as { ok: boolean } | undefined)?.ok) entry.haiku += 1
      byCategory.set(row.categoria as string, entry)
    }
    const pct = (part: number, total: number) => `${Math.round((part / total) * 100)}%`
    const totalReglas = rows.filter((row) => (row.reglasOk as { ok: boolean }).ok).length
    const totalHaiku = rows.filter((row) => (row.haikuOk as { ok: boolean } | undefined)?.ok).length
    const lines = [
      `Aura con frases reales — ${rows.length} frases (${now.toISOString().slice(0, 10)})`,
      `Solo reglas: ${totalReglas}/${rows.length} (${pct(totalReglas, rows.length)})`,
      key ? `Con Haiku:   ${totalHaiku}/${rows.length} (${pct(totalHaiku, rows.length)}) · costo ≈ US$${cost.toFixed(4)}` : 'Con Haiku:   no se corrió (falta ANTHROPIC_API_KEY)',
      '',
      'Por categoría (reglas · Haiku):',
      ...[...byCategory.entries()].map(([name, entry]) => `  ${name.padEnd(18)} ${pct(entry.reglas, entry.total).padStart(4)} · ${key ? pct(entry.haiku, entry.total) : '—'}  (${entry.total})`),
      '',
      key ? 'Fallas con Haiku:' : 'Fallas de las reglas:',
      ...rows
        .filter((row) => !((key ? row.haikuOk : row.reglasOk) as { ok: boolean }).ok)
        .map((row) => {
          const result = (key ? row.haiku : row.reglas) as { got: string[]; text: string }
          const why = ((key ? row.haikuOk : row.reglasOk) as { why: string }).why
          return `  · «${row.frase}» → [${result.got.join(', ')}] «${result.text}» — ${why}`
        }),
    ]
    console.log(lines.join('\n'))
    mkdirSync(join(ROOT, 'evals', 'resultados'), { recursive: true })
    writeFileSync(
      join(ROOT, 'evals', 'resultados', `aura-${now.toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`),
      JSON.stringify({ fecha: now.toISOString(), modelo: key ? MODEL : null, costoUsd: key ? cost : 0, filas: rows }, null, 2),
    )
  })
})
