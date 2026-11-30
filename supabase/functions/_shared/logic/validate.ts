/**
 * Validación de rangos que el JSON schema de salida estructurada no puede expresar
 * (docs/04 §4.2 paso 9 y §7.1 "Salida acotada"). Sin zod: se prueba en Node.
 *
 * `checkResult` devuelve los errores encontrados y una versión saneada (campos fuera de rango
 * en null o descartados) que se usa si el reintento tampoco valida.
 */
import type {
  AIAction,
  AnalyzeDayResult,
  AskResult,
  AuraResult,
  EstimateResult,
  InterpretResult,
  ProfileUpdateResult,
  ReplanResult,
} from '../contracts.ts'
import { addDays } from './agenda.ts'
import { URL_PATTERN, charLength, truncate } from './text.ts'

export interface ValidationContext {
  /** Hoy en la zona de la persona, YYYY-MM-DD. */
  today: string
  /** Para analyze_day: texto de <numeros> (las viñetas solo pueden usar esas cifras). */
  numbersText?: string
  /** Para replan: ids válidos de <movibles>. */
  movableIds?: string[]
}

export interface CheckOutcome<T> {
  errors: string[]
  value: T
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const LOCAL_DT = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/

function isRealDate(value: string): boolean {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

class Checker {
  errors: string[] = []
  constructor(private ctx: ValidationContext) {}

  private get min() {
    return addDays(this.ctx.today, -1)
  }
  private get max() {
    return addDays(this.ctx.today, 365)
  }

  date(path: string, value: string | null): string | null {
    if (value === null) return null
    if (!ISO_DATE.test(value) || !isRealDate(value)) return this.fail(path, 'fecha inválida (YYYY-MM-DD)')
    if (value < this.min || value > this.max) return this.fail(path, `fecha fuera de rango (${this.min} a ${this.max})`)
    return value
  }

  localDateTime(path: string, value: string | null): string | null {
    if (value === null) return null
    if (!LOCAL_DT.test(value) || !isRealDate(value)) return this.fail(path, 'fecha y hora inválida (YYYY-MM-DDTHH:MM)')
    const day = value.slice(0, 10)
    if (day < this.min || day > this.max) return this.fail(path, 'fecha fuera de rango')
    return value
  }

  hhmm(path: string, value: string | null): string | null {
    if (value === null) return null
    if (!HHMM.test(value)) return this.fail(path, 'hora inválida (HH:MM 24 h)')
    return value
  }

  int(path: string, value: number | null, min: number, max: number): number | null {
    if (value === null) return null
    if (!Number.isInteger(value) || value < min || value > max) return this.fail(path, `debe ser entero entre ${min} y ${max}`)
    return value
  }

  text(path: string, value: string, max: number, options: { noUrl?: boolean; required?: boolean } = {}): string {
    let out = value
    if (options.required && out.trim().length === 0) this.errors.push(`${path}: vacío`)
    if (charLength(out) > max) {
      this.errors.push(`${path}: máximo ${max} caracteres`)
      out = truncate(out, max)
    }
    if (options.noUrl !== false && URL_PATTERN.test(out)) {
      this.errors.push(`${path}: sin enlaces`)
      out = out.replace(new RegExp(URL_PATTERN.source, 'gi'), '').trim()
    }
    return out
  }

  nullableText(path: string, value: string | null, max: number): string | null {
    return value === null ? null : this.text(path, value, max)
  }

  days(path: string, value: number[]): number[] {
    const valid = value.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    if (valid.length !== value.length) this.errors.push(`${path}: días de 0 (domingo) a 6 (sábado)`)
    return Array.from(new Set(valid)).sort((a, b) => a - b)
  }

  fail(path: string, message: string): null {
    this.errors.push(`${path}: ${message}`)
    return null
  }
}

export function checkInterpret(result: InterpretResult, ctx: ValidationContext): CheckOutcome<InterpretResult> {
  const c = new Checker(ctx)
  const tasks = result.tasks.slice(0, 12).map((task, i) => {
    const p = `tasks[${i}]`
    const title = c.text(`${p}.title`, task.title, 120, { required: true })
    const steps = task.steps.slice(0, 8).map((step, j) => ({
      title: c.text(`${p}.steps[${j}].title`, step.title, 120, { required: true }),
      duration_min: c.int(`${p}.steps[${j}].duration_min`, step.duration_min, 5, 1440) ?? 30,
    }))
    let recurrence = task.recurrence
    if (recurrence) {
      recurrence = {
        freq: recurrence.freq,
        interval: c.int(`${p}.recurrence.interval`, recurrence.interval, 1, 12) ?? 1,
        by_day: c.days(`${p}.recurrence.by_day`, recurrence.by_day),
        by_month_day: c.int(`${p}.recurrence.by_month_day`, recurrence.by_month_day, 1, 31),
        until: c.date(`${p}.recurrence.until`, recurrence.until),
      }
    }
    return {
      ...task,
      title,
      duration_min: c.int(`${p}.duration_min`, task.duration_min, 5, 1440),
      day: c.date(`${p}.day`, task.day),
      time: c.hhmm(`${p}.time`, task.time),
      deadline: c.localDateTime(`${p}.deadline`, task.deadline),
      alt_days: task.alt_days.slice(0, 7).map((day, j) => c.date(`${p}.alt_days[${j}]`, day)).filter((d): d is string => d !== null),
      place: task.place === null ? null : c.text(`${p}.place`, task.place, 80),
      resource: task.resource === null ? null : c.text(`${p}.resource`, task.resource, 80),
      setup_min: c.int(`${p}.setup_min`, task.setup_min, 0, 120),
      teardown_min: c.int(`${p}.teardown_min`, task.teardown_min, 0, 120),
      // Solo puede apuntar a una tarea anterior de la misma respuesta.
      after_index:
        task.after_index === null
          ? null
          : i === 0
            ? c.fail(`${p}.after_index`, 'la primera tarea no puede ir después de otra')
            : c.int(`${p}.after_index`, task.after_index, 0, i - 1),
      steps,
      recurrence,
    }
  })
  if (result.tasks.length > 12) c.errors.push('tasks: máximo 12')
  const constraints = result.constraints.slice(0, 8).map((item, i) => {
    const p = `constraints[${i}]`
    return {
      ...item,
      subject: item.subject === null ? null : c.text(`${p}.subject`, item.subject, 80),
      start: c.hhmm(`${p}.start`, item.start),
      end: c.hhmm(`${p}.end`, item.end),
      days: c.days(`${p}.days`, item.days),
      valid_from: c.date(`${p}.valid_from`, item.valid_from),
      valid_until: c.date(`${p}.valid_until`, item.valid_until),
    }
  })
  const clarification = c.nullableText('clarification', result.clarification, 200)
  const clarification_options = result.clarification_options
    .slice(0, 4)
    .map((option, i) => c.text(`clarification_options[${i}]`, option, 40))
    .filter((option) => option.length > 0)
  return {
    errors: c.errors,
    value: {
      tasks: result.off_topic ? [] : tasks,
      constraints: result.off_topic ? [] : constraints,
      clarification,
      clarification_options,
      needs_escalation: result.needs_escalation,
      off_topic: result.off_topic,
    },
  }
}

export function checkEstimate(result: EstimateResult, ctx: ValidationContext): CheckOutcome<EstimateResult> {
  const c = new Checker(ctx)
  const duration = c.int('duration_min', result.duration_min, 5, 1440) ?? 30
  let min = c.int('min_min', result.min_min, 5, 1440) ?? duration
  let max = c.int('max_min', result.max_min, 5, 1440) ?? duration
  if (min > duration) {
    c.errors.push('min_min: no puede ser mayor que duration_min')
    min = duration
  }
  if (max < duration) {
    c.errors.push('max_min: no puede ser menor que duration_min')
    max = duration
  }
  return {
    errors: c.errors,
    value: {
      duration_min: duration,
      min_min: min,
      max_min: max,
      attendance: result.attendance,
      machine_min: c.int('machine_min', result.machine_min, 5, 1440 * 3),
      steps: result.steps.slice(0, 6).map((step, j) => ({
        title: c.text(`steps[${j}].title`, step.title, 120, { required: true }),
        duration_min: c.int(`steps[${j}].duration_min`, step.duration_min, 5, 1440) ?? 30,
      })),
      off_topic: result.off_topic,
    },
  }
}

/** Cifras (enteros y decimales, con o sin %) que aparecen en un texto. */
export function numbersIn(text: string): string[] {
  return (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(',', '.'))
}

export function checkAnalyzeDay(result: AnalyzeDayResult, ctx: ValidationContext): CheckOutcome<AnalyzeDayResult> {
  const c = new Checker(ctx)
  const allowed = new Set(numbersIn(ctx.numbersText ?? ''))
  const headline = c.text('headline', result.headline, 80, { required: true })
  const bullets = result.bullets.slice(0, 3).map((bullet, i) => c.text(`bullets[${i}]`, bullet, 120))
  if (result.bullets.length > 3) c.errors.push('bullets: máximo 3')
  // Ninguna cifra inventada (docs/04 §5.3).
  const keptBullets = bullets.filter((bullet, i) => {
    const invented = numbersIn(bullet).filter((n) => !allowed.has(n))
    if (invented.length > 0) c.errors.push(`bullets[${i}]: usa cifras que no están en <numeros> (${invented.join(', ')})`)
    return invented.length === 0
  })
  const headlineInvented = numbersIn(headline).filter((n) => !allowed.has(n))
  if (headlineInvented.length > 0) c.errors.push(`headline: usa cifras que no están en <numeros> (${headlineInvented.join(', ')})`)
  const idPattern = /^s\d{1,2}$/
  return {
    errors: c.errors,
    value: {
      headline: headlineInvented.length > 0 ? headline.replace(/\d+(?:[.,]\d+)?\s*%?/g, '').trim() : headline,
      bullets: keptBullets,
      tone: result.tone,
      suggestion_ids: result.suggestion_ids.filter((id) => idPattern.test(id)).slice(0, 3),
      off_topic: result.off_topic,
    },
  }
}

export function checkReplan(result: ReplanResult, ctx: ValidationContext): CheckOutcome<ReplanResult> {
  const c = new Checker(ctx)
  const ids = ctx.movableIds ? new Set(ctx.movableIds) : null
  const rules = result.rules.slice(0, 10).map((rule, i) => ({
    ...rule,
    category: rule.category === null ? null : c.text(`rules[${i}].category`, rule.category, 40),
    days: c.days(`rules[${i}].days`, rule.days),
    start: c.hhmm(`rules[${i}].start`, rule.start),
    end: c.hhmm(`rules[${i}].end`, rule.end),
    value_min: c.int(`rules[${i}].value_min`, rule.value_min, 5, 600),
  }))
  if (result.moves.length > 15) c.errors.push('moves: máximo 15')
  const moves = result.moves
    .slice(0, 15)
    .map((move, i) => {
      if (ids && !ids.has(move.id)) {
        c.errors.push(`moves[${i}].id: no está en <movibles>`)
        return null
      }
      const day = c.date(`moves[${i}].day`, move.day)
      if (day === null) return null
      return { id: move.id, day, time: c.hhmm(`moves[${i}].time`, move.time) }
    })
    .filter((move): move is ReplanResult['moves'][number] => move !== null)
  return {
    errors: c.errors,
    value: {
      rules: result.off_topic ? [] : rules,
      moves: result.off_topic ? [] : moves,
      explanation: c.text('explanation', result.explanation, 200),
      clarification: c.nullableText('clarification', result.clarification, 200),
      needs_escalation: result.needs_escalation,
      off_topic: result.off_topic,
    },
  }
}

export function checkAsk(result: AskResult, ctx: ValidationContext): CheckOutcome<AskResult> {
  const c = new Checker(ctx)
  let proposal = result.proposal
  if (proposal) {
    const day = c.date('proposal.day', proposal.day)
    const duration = c.int('proposal.duration_min', proposal.duration_min, 5, 1440)
    proposal =
      day === null || duration === null
        ? null
        : {
            title: c.text('proposal.title', proposal.title, 120, { required: true }),
            day,
            time: c.hhmm('proposal.time', proposal.time),
            duration_min: duration,
            place: proposal.place === null ? null : c.text('proposal.place', proposal.place, 80),
          }
  }
  return {
    errors: c.errors,
    value: {
      answer: c.text('answer', result.answer, 240, { required: !result.off_topic }),
      fits: result.fits,
      proposal: result.off_topic ? null : proposal,
      needs_more_info: c.nullableText('needs_more_info', result.needs_more_info, 200),
      off_topic: result.off_topic,
    },
  }
}

const PROFILE_KEYS = new Set([
  'age', 'display_name', 'occupation', 'sleep_target_min', 'sleep_start', 'wake', 'shift',
  'transport', 'place', 'fixed_block', 'preferred_window',
])

export function checkProfileUpdate(result: ProfileUpdateResult, ctx: ValidationContext): CheckOutcome<ProfileUpdateResult> {
  const c = new Checker(ctx)
  const facts = result.facts
    .slice(0, 8)
    .filter((fact) => {
      if (PROFILE_KEYS.has(fact.key)) return true
      c.errors.push(`facts: clave no permitida (${String(fact.key)})`)
      return false
    })
    .map((fact, i) => {
      const p = `facts[${i}]`
      let value = c.text(`${p}.value`, fact.value, 120, { required: true })
      if (fact.key === 'age') {
        const age = Number(value)
        if (!Number.isInteger(age) || age < 13 || age > 120) {
          c.errors.push(`${p}.value: edad entre 13 y 120`)
          value = ''
        }
      }
      if ((fact.key === 'sleep_start' || fact.key === 'wake') && !HHMM.test(value)) {
        c.errors.push(`${p}.value: hora HH:MM`)
        value = ''
      }
      if (fact.key === 'sleep_target_min') {
        const minutes = Number(value)
        if (!Number.isInteger(minutes) || minutes < 180 || minutes > 900) {
          c.errors.push(`${p}.value: minutos de sueño entre 180 y 900`)
          value = ''
        }
      }
      return {
        key: fact.key,
        value,
        days: c.days(`${p}.days`, fact.days),
        valid_from: c.date(`${p}.valid_from`, fact.valid_from),
        valid_until: c.date(`${p}.valid_until`, fact.valid_until),
      }
    })
    .filter((fact) => fact.value.length > 0)
  return { errors: c.errors, value: { facts: result.off_topic ? [] : facts, off_topic: result.off_topic } }
}

/** Aura: una frase para decir y, si es tarea u orden, el texto que la app usa. */
export function checkAura(result: AuraResult, ctx: ValidationContext): CheckOutcome<AuraResult> {
  const c = new Checker(ctx)
  const needsText = result.kind === 'tarea' || result.kind === 'comando'
  const text = needsText && result.text !== null ? c.text('text', result.text, 500, { required: true }) : null
  if (needsText && text === null) c.errors.push('text: requerido para tarea o comando')
  // La memoria es un extra: lo que no cumple se descarta sin reintentar (nunca falla la respuesta).
  const memory = result.memory
    ? {
        add: (result.memory.add ?? [])
          .filter((item) => typeof item?.text === 'string' && item.text.trim().length >= 3 && !/https?:\/\//i.test(item.text))
          .slice(0, 3)
          .map((item) => ({ text: item.text.trim().slice(0, 140), kind: item.kind })),
        update: (result.memory.update ?? [])
          .filter((item) => /^n\d{1,2}$/.test(item?.id ?? '') && typeof item.text === 'string' && item.text.trim().length >= 3)
          .slice(0, 3)
          .map((item) => ({ id: item.id, text: item.text.trim().slice(0, 140) })),
        remove: (result.memory.remove ?? []).filter((id) => /^n\d{1,2}$/.test(id)).slice(0, 5),
      }
    : null
  const hasMemory = memory && (memory.add.length || memory.update.length || memory.remove.length)
  const summary = typeof result.summary === 'string' && result.summary.trim().length >= 3 && !/https?:\/\//i.test(result.summary) ? result.summary.trim().slice(0, 600) : null
  return {
    errors: c.errors,
    value: { kind: result.kind, reply: c.text('reply', result.reply, 240, { required: true }), text, memory: hasMemory ? memory : null, summary },
  }
}

/** Valida según la acción. */
export function checkResult(action: AIAction, result: unknown, ctx: ValidationContext): CheckOutcome<unknown> {
  switch (action) {
    case 'interpret':
      return checkInterpret(result as InterpretResult, ctx)
    case 'estimate':
      return checkEstimate(result as EstimateResult, ctx)
    case 'analyze_day':
      return checkAnalyzeDay(result as AnalyzeDayResult, ctx)
    case 'replan':
      return checkReplan(result as ReplanResult, ctx)
    case 'ask':
      return checkAsk(result as AskResult, ctx)
    case 'profile_update':
      return checkProfileUpdate(result as ProfileUpdateResult, ctx)
    case 'aura':
      return checkAura(result as AuraResult, ctx)
  }
}

/** ¿La salida trae algo útil? Si no, la frase no cuenta (docs/04 §8: se devuelve la unidad). */
export function isUseful(action: AIAction, result: unknown): boolean {
  switch (action) {
    case 'interpret': {
      const r = result as InterpretResult
      return r.tasks.length > 0 || r.constraints.length > 0 || Boolean(r.clarification)
    }
    case 'estimate':
      return (result as EstimateResult).duration_min > 0
    case 'analyze_day':
      return (result as AnalyzeDayResult).headline.length > 0
    case 'replan': {
      const r = result as ReplanResult
      return r.rules.length > 0 || r.moves.length > 0 || Boolean(r.clarification)
    }
    case 'ask': {
      const r = result as AskResult
      return r.answer.length > 0 || Boolean(r.needs_more_info)
    }
    case 'profile_update':
      return (result as ProfileUpdateResult).facts.length > 0
    case 'aura':
      return (result as AuraResult).reply.length > 0
  }
}

/** ¿El modelo marcó la salida como fuera de tema? */
export function isOffTopic(result: unknown): boolean {
  return Boolean(result && typeof result === 'object' && (result as { off_topic?: unknown }).off_topic === true)
}

/** ¿Pidió escalar? (solo interpret y replan lo tienen en el schema). */
export function wantsEscalation(result: unknown): boolean {
  return Boolean(result && typeof result === 'object' && (result as { needs_escalation?: unknown }).needs_escalation === true)
}
