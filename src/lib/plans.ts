/**
 * Planes y límites (docs/07-modelo-de-negocio.md §1 y §3). Lo que no usa IA es ilimitado en
 * todos los planes; los límites son solo de IA y de traslados calculados con Google Maps.
 */

export type PlanId = 'gratis' | 'pro'
export type QuotaBucket = 'frase' | 'replan' | 'maps'
export type QuotaPeriod = 'día' | 'semana' | 'mes'

export interface BucketLimit {
  limit: number
  period: QuotaPeriod
}

export const PLAN_LIMITS: Record<PlanId, Record<QuotaBucket, BucketLimit>> = {
  gratis: {
    frase: { limit: 40, period: 'día' },
    replan: { limit: 2, period: 'semana' },
    maps: { limit: 10, period: 'mes' },
  },
  pro: {
    frase: { limit: 150, period: 'día' },
    replan: { limit: 10, period: 'día' },
    maps: { limit: 150, period: 'mes' },
  },
}

export const BUCKET_LABEL: Record<QuotaBucket, string> = {
  frase: 'Frases con IA',
  replan: 'Reorganizaciones con IA',
  maps: 'Traslados con Google Maps',
}

export const PERIOD_LABEL: Record<QuotaPeriod, string> = {
  día: 'hoy',
  semana: 'esta semana',
  mes: 'este mes',
}

/** Precios en pesos mexicanos, IVA incluido. */
export const PRICES = {
  pro: { mensual: 99, anual: 899 },
  estudiante: { mensual: 59, anual: 539 },
} as const

export const TRIAL_DAYS = 14

/** El cobro se activa cuando el dueño configure el procesador de pagos. */
export const BILLING_ENABLED =
  ((import.meta.env as Record<string, string | undefined>).VITE_BILLING_ENABLED ?? '') === 'true'

/** "74.92" al mes del pago anual. */
export function monthlyEquivalent(annual: number): string {
  return (annual / 12).toFixed(2)
}

/** Ahorro del pago anual contra 12 meses, en porcentaje entero. */
export function annualSavingsPercent(monthly: number, annual: number): number {
  return Math.round((1 - annual / (monthly * 12)) * 100)
}
