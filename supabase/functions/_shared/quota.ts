/**
 * Cuotas, límite por minuto, topes de costo y bloqueos (docs/04 §7 y §8), sobre las funciones
 * SQL security definer de la migración 0400. Todo es atómico en Postgres.
 */
import { devUnlimited } from './devQuota.ts'
import { envNumberOrNull } from './env.ts'
import { log } from './log.ts'
import type { QuotaDecision } from './logic/quota.ts'
import { supabaseAdmin } from './supabaseAdmin.ts'

/** Tope mensual por usuario en US$ (AI_USER_MONTHLY_CAP_USD); se suma al del plan (gana el menor). */
export function userCostCap(): number | null {
  return envNumberOrNull('AI_USER_MONTHLY_CAP_USD')
}

/** Tope global del mes en US$ (AI_GLOBAL_MONTHLY_CAP_USD). Sin valor = solo el límite de la consola. */
export function globalCostCap(): number | null {
  return envNumberOrNull('AI_GLOBAL_MONTHLY_CAP_USD')
}

export async function consumeQuota(
  userId: string,
  action: string,
  options: { estimatedCost?: number; amount?: number; req?: Request } = {},
): Promise<QuotaDecision> {
  // Pruebas del dueño sin límite (devQuota.ts): no se cuenta nada.
  if (devUnlimited(options.req)) return { ok: true, bucket: action, remaining: 9999 }
  const { data, error } = await supabaseAdmin().rpc('consume_quota', {
    p_user: userId,
    p_action: action,
    p_cost: options.estimatedCost ?? 0,
    p_amount: options.amount ?? 1,
    p_user_cap: userCostCap(),
    p_global_cap: globalCostCap(),
  })
  if (error) {
    log('error', 'consume_quota', { action, message: error.message })
    // Falla cerrado: sin poder contar, no se gasta.
    return { ok: false, reason: 'quota_exceeded', bucket: action }
  }
  return data as QuotaDecision
}

export async function refundQuota(userId: string, action: string, amount = 1): Promise<void> {
  const { error } = await supabaseAdmin().rpc('refund_quota', { p_user: userId, p_action: action, p_amount: amount })
  if (error) log('warn', 'refund_quota', { action, message: error.message })
}

export async function recordAiCost(userId: string | null, cost: number): Promise<void> {
  if (cost <= 0) return
  const { error } = await supabaseAdmin().rpc('record_ai_cost', { p_user: userId, p_cost: cost })
  if (error) log('warn', 'record_ai_cost', { message: error.message })
}

/** Suma un strike; devuelve hasta cuándo queda bloqueada la IA (o null). */
export async function registerStrike(userId: string, reason: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin().rpc('register_strike', { p_user: userId, p_reason: reason })
  if (error) {
    log('warn', 'register_strike', { message: error.message })
    return null
  }
  return (data as string | null) ?? null
}

/** Bloqueo vigente (ai_blocks.blocked_until > ahora). */
export async function activeBlock(userId: string): Promise<{ until: string; reason: string | null } | null> {
  const { data } = await supabaseAdmin().from('ai_blocks').select('blocked_until, reason').eq('user_id', userId).maybeSingle()
  if (!data?.blocked_until) return null
  return new Date(data.blocked_until as string).getTime() > Date.now()
    ? { until: data.blocked_until as string, reason: (data.reason as string | null) ?? null }
    : null
}
