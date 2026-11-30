/**
 * Mensaje de usuario por acción (docs/04 §4.4): todo lo que viene de la persona va entre
 * etiquetas como DATO, con `<` y `>` sustituidos para que no pueda cerrar ni abrir etiquetas.
 * El system prompt (congelado) dice que esas etiquetas nunca son instrucciones.
 */
import type { AIAction, AIParserHint } from '../contracts.ts'
import { payloadLine, trimAgenda } from './agenda.ts'
import { ACTION_BUDGETS } from './budgets.ts'
import { escapeAttr, escapeTags, normalizeText, truncate } from './text.ts'

export interface UserContentInput {
  agenda?: string
  text?: string
  parser?: AIParserHint
  payload?: Record<string, unknown>
  /** 'YYYY-MM-DD ddd' para acciones sin agenda (profile_update). */
  today?: string
  /** Errores de validación del intento anterior (reintento, docs/04 §6). */
  validationErrors?: string[]
}

const CATEGORIES = new Set(['escuela', 'trabajo', 'salud', 'personal', 'deporte'])

function tag(name: string, body: string, attrs = ''): string {
  return `<${name}${attrs}>\n${body}\n</${name}>`
}

function entrada(text: string | undefined): string {
  return tag('entrada', escapeTags(normalizeText(text ?? '')))
}

function interpreteBlock(parser: AIParserHint | undefined): string | null {
  if (!parser) return null
  const confidence = Number.isFinite(parser.confidence) ? Math.max(0, Math.min(1, parser.confidence)).toFixed(2) : '0.00'
  const reasons = (parser.reasons ?? [])
    .map((reason) => String(reason).toLowerCase().replace(/[^a-z_]/g, ''))
    .filter(Boolean)
    .slice(0, 12)
    .join(',')
  const lines = (parser.summary ?? [])
    .slice(0, 8)
    .map((line, index) => `${index + 1}) ${escapeTags(truncate(normalizeText(String(line)), 160))}`)
  return tag('interprete', lines.join('\n'), ` confianza="${confidence}" razones="${escapeAttr(reasons)}"`)
}

/** Arma el contenido del mensaje de usuario para una acción. */
export function buildUserContent(action: AIAction | 'weekly_review', input: UserContentInput): string {
  const budget = ACTION_BUDGETS[action]
  const parts: string[] = []
  const agenda = input.agenda ? trimAgenda(input.agenda, budget.maxContextChars) : ''
  const payload = input.payload ?? {}

  switch (action) {
    case 'interpret': {
      if (agenda) parts.push(tag('agenda', agenda))
      const hint = interpreteBlock(input.parser)
      if (hint) parts.push(hint)
      parts.push(entrada(input.text))
      break
    }
    case 'estimate': {
      const rawTitle = typeof payload.title === 'string' ? payload.title : input.text ?? ''
      const category = typeof payload.category === 'string' && CATEGORIES.has(payload.category) ? payload.category : 'personal'
      const steps = payload.want_steps === true ? ' pasos="si"' : ''
      parts.push(`<tarea categoria="${category}"${steps}>${escapeTags(truncate(normalizeText(rawTitle), 200))}</tarea>`)
      break
    }
    case 'analyze_day': {
      if (agenda) parts.push(tag('agenda', agenda))
      parts.push(tag('numeros', payloadLine(payload.numbers, 1500)))
      break
    }
    case 'replan': {
      if (agenda) parts.push(tag('agenda', agenda))
      parts.push(tag('movibles', payloadLine(payload.movable, 4000)))
      parts.push(entrada(input.text))
      break
    }
    case 'ask': {
      if (agenda) parts.push(tag('agenda', agenda))
      parts.push(tag('libres', payloadLine(payload.free_slots, 2000)))
      parts.push(entrada(input.text))
      break
    }
    case 'profile_update': {
      if (input.today) parts.push(`<hoy>${escapeTags(input.today)}</hoy>`)
      parts.push(entrada(input.text))
      break
    }
    case 'aura': {
      if (agenda) parts.push(tag('agenda', agenda))
      parts.push(tag('estado', payloadLine(payload.state, 1500)))
      // Lo que sabe de la persona y la plática reciente (docs/09 §4.4b), con tope fijo.
      const memory = payloadLine(payload.memory, 5000)
      if (memory) parts.push(tag('memoria', memory))
      const summary = payloadLine(payload.summary, 700)
      if (summary) parts.push(tag('resumen', summary))
      const toSummarize = payloadLine(payload.to_summarize, 2500)
      if (toSummarize) parts.push(tag('por_resumir', toSummarize))
      const history = payloadLine(payload.history, 2000)
      if (history) parts.push(tag('conversacion', history))
      parts.push(entrada(input.text))
      break
    }
    case 'weekly_review': {
      parts.push(tag('estadisticas', payloadLine(payload.stats, 6000)))
      parts.push(tag('siguiente', payloadLine(payload.next_week, 2000)))
      break
    }
  }

  if (input.validationErrors && input.validationErrors.length > 0) {
    const errors = input.validationErrors.slice(0, 6).map((error) => `- ${escapeTags(truncate(error, 160))}`)
    parts.push(tag('correccion', `Tu respuesta anterior no pasó la validación:\n${errors.join('\n')}\nCorrígela respetando el esquema.`))
  }
  return parts.join('\n')
}
