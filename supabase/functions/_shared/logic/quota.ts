/**
 * Matemática de cuotas (docs/04 §8), espejo de las funciones SQL quota_bucket /
 * quota_period_start / quota_period_end. La fuente de verdad del conteo es consume_quota() en
 * Postgres; esto sirve para mensajes, pruebas y para interpretar su respuesta.
 */
import type { AIAction } from '../contracts.ts'

export type QuotaBucket =
  | 'frase'
  | 'replan'
  | 'analyze_day'
  | 'escalation'
  | 'weekly_review'
  | 'travel'
  | 'travel_traffic'
  | 'voz'
  | 'horario'
  | 'aura'

export type QuotaPeriod = 'minuto' | 'dia' | 'semana' | 'mes'

export const QUOTA_TIMEZONE = 'America/Mexico_City'

/** Acción → bolsa (varias acciones comparten 'frase'). */
export function bucketFor(action: AIAction | QuotaBucket | 'escalamiento'): QuotaBucket {
  switch (action) {
    case 'interpret':
    case 'estimate':
    case 'ask':
    case 'profile_update':
    case 'frase':
      return 'frase'
    case 'escalamiento':
    case 'escalation':
      return 'escalation'
    default:
      return action
  }
}

/** Partes de la fecha/hora local en la zona dada. */
function zonedParts(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
  }).formatToParts(at)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: weekdays[get('weekday')] ?? 0,
  }
}

/** Diferencia (ms) entre la hora local de la zona y UTC en ese instante. */
export function zoneOffsetMs(at: Date, timeZone: string): number {
  const p = zonedParts(at, timeZone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - Math.floor(at.getTime() / 1000) * 1000
}

/** Instante UTC de una hora local de pared (año, mes 1–12, día, hora, minuto) en la zona. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
  second = 0,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second)
  let offset = zoneOffsetMs(new Date(guess), timeZone)
  let result = guess - offset
  // Segunda pasada por si el desfase cambia entre la suposición y el resultado (horario de verano).
  const offset2 = zoneOffsetMs(new Date(result), timeZone)
  if (offset2 !== offset) {
    offset = offset2
    result = guess - offset
  }
  return new Date(result)
}

/** Inicio del periodo de cuota que contiene `at`. */
export function periodStart(period: QuotaPeriod, at: Date, timeZone = QUOTA_TIMEZONE): Date {
  if (period === 'minuto') return new Date(Math.floor(at.getTime() / 60_000) * 60_000)
  const p = zonedParts(at, timeZone)
  if (period === 'dia') return zonedTimeToUtc(p.year, p.month, p.day, 0, 0, timeZone)
  if (period === 'semana') {
    const back = (p.weekday + 6) % 7 // lunes = 0
    const monday = new Date(Date.UTC(p.year, p.month - 1, p.day - back))
    return zonedTimeToUtc(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate(), 0, 0, timeZone)
  }
  return zonedTimeToUtc(p.year, p.month, 1, 0, 0, timeZone)
}

/** Fin del periodo (= inicio del siguiente): cuándo se renueva. */
export function periodEnd(period: QuotaPeriod, at: Date, timeZone = QUOTA_TIMEZONE): Date {
  const start = periodStart(period, at, timeZone)
  if (period === 'minuto') return new Date(start.getTime() + 60_000)
  const p = zonedParts(start, timeZone)
  if (period === 'dia') {
    const next = new Date(Date.UTC(p.year, p.month - 1, p.day + 1))
    return zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timeZone)
  }
  if (period === 'semana') {
    const next = new Date(Date.UTC(p.year, p.month - 1, p.day + 7))
    return zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timeZone)
  }
  const next = new Date(Date.UTC(p.year, p.month, 1))
  return zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, 1, 0, 0, timeZone)
}

/** Lo que devuelve consume_quota() (jsonb). */
export interface QuotaDecision {
  ok: boolean
  reason?: 'quota_exceeded' | 'rate_limited' | 'cost_cap' | 'not_in_plan' | 'no_profile'
  bucket?: string
  remaining?: number | null
  resets_at?: string | null
  retry_after_s?: number | null
  period?: QuotaPeriod
  limit?: number
}

/** Código de error del contrato y estado HTTP para una decisión negativa. */
export function quotaFailure(decision: QuotaDecision): {
  error: 'quota_exceeded' | 'rate_limited' | 'cost_cap'
  status: 429
  message_es: string
} {
  switch (decision.reason) {
    case 'rate_limited':
      return { error: 'rate_limited', status: 429, message_es: 'Vas muy rápido. Espera unos segundos y vuelve a intentar.' }
    case 'cost_cap':
      return { error: 'cost_cap', status: 429, message_es: 'Llegaste al límite de uso de IA de este mes. La app sigue funcionando sin IA.' }
    default:
      return { error: 'quota_exceeded', status: 429, message_es: quotaMessage(decision.bucket, decision.period, decision.resets_at) }
  }
}

const BUCKET_LABEL: Record<string, string> = {
  frase: 'frases con IA',
  replan: 'reorganizaciones con IA',
  analyze_day: 'explicaciones del día con IA',
  escalation: 'análisis avanzados',
  weekly_review: 'repasos con IA',
  travel: 'traslados con Google Maps',
  travel_traffic: 'traslados con tráfico',
}

const PERIOD_LABEL: Record<string, string> = {
  minuto: 'este minuto',
  dia: 'hoy',
  semana: 'esta semana',
  mes: 'este mes',
}

/** "Ya usaste tus frases con IA de hoy. Se renuevan a las 00:00." */
export function quotaMessage(bucket?: string, period?: string, resetsAt?: string | null, timeZone = QUOTA_TIMEZONE): string {
  const what = BUCKET_LABEL[bucket ?? ''] ?? 'usos con IA'
  const when = PERIOD_LABEL[period ?? ''] ?? 'por ahora'
  let renew = ''
  if (resetsAt) {
    const date = new Date(resetsAt)
    if (!Number.isNaN(date.getTime())) {
      const label = new Intl.DateTimeFormat('es-MX', {
        timeZone,
        weekday: period === 'dia' || period === 'minuto' ? undefined : 'long',
        day: period === 'mes' ? 'numeric' : undefined,
        month: period === 'mes' ? 'long' : undefined,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(date)
      renew = ` Se renuevan ${period === 'dia' ? 'a las' : 'el'} ${label}.`
    }
  }
  return `Ya usaste tus ${what} de ${when}.${renew} Lo demás sigue funcionando sin IA.`
}
