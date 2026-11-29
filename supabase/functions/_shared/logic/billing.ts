/**
 * Pagos (docs/07 §7 y docs/05 §10): lógica neutral al proveedor + adaptador de Mercado Pago
 * Suscripciones (preapproval). El webhook nunca confía en el cuerpo: verifica la firma y vuelve a
 * leer la suscripción con la llave del proveedor.
 */
import { bytesToHex, hmacSha256, timingSafeEqual } from './crypto.ts'

export type PlanId = 'gratis' | 'pro'

/** Lo que el webhook escribe en profiles (columnas de servicio). */
export interface BillingUpdate {
  userId: string
  planId: PlanId
  renewsAt: string | null
  customerId: string | null
  subscriptionId: string
  provider: string
}

// ── Mercado Pago ────────────────────────────────────────────────────────────

/**
 * Firma de Mercado Pago: encabezado `x-signature: ts=<ts>,v1=<hmac>` y `x-request-id`.
 * Plantilla firmada: `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` con HMAC-SHA256 hex de la
 * clave secreta del webhook. data.id alfanumérico va en minúsculas. Las partes ausentes se omiten.
 */
export async function verifyMercadoPagoSignature(params: {
  xSignature: string | null
  xRequestId: string | null
  dataId: string | null
  secret: string
  /** Tolerancia de reloj en segundos (0 = no revisar). */
  toleranceS?: number
  now?: Date
}): Promise<boolean> {
  if (!params.xSignature || !params.secret) return false
  const parts = Object.fromEntries(
    params.xSignature.split(',').map((part) => {
      const [key, ...rest] = part.split('=')
      return [key.trim(), rest.join('=').trim()]
    }),
  ) as Record<string, string>
  const ts = parts.ts
  const v1 = parts.v1
  if (!ts || !v1) return false
  if (params.toleranceS && params.toleranceS > 0) {
    const tsMs = ts.length > 11 ? Number(ts) : Number(ts) * 1000
    const now = (params.now ?? new Date()).getTime()
    if (!Number.isFinite(tsMs) || Math.abs(now - tsMs) > params.toleranceS * 1000) return false
  }
  const id = params.dataId ? (/^[a-z0-9]+$/i.test(params.dataId) ? params.dataId.toLowerCase() : params.dataId) : null
  let manifest = ''
  if (id) manifest += `id:${id};`
  if (params.xRequestId) manifest += `request-id:${params.xRequestId};`
  manifest += `ts:${ts};`
  const expected = bytesToHex(await hmacSha256(params.secret, manifest))
  return timingSafeEqual(v1.toLowerCase(), expected)
}

/** Suscripción (preapproval) de Mercado Pago, solo lo que se usa. */
export interface MercadoPagoPreapproval {
  id: string
  status: 'pending' | 'authorized' | 'paused' | 'cancelled' | string
  external_reference?: string | null
  payer_id?: number | string | null
  next_payment_date?: string | null
  date_created?: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Preapproval → cambio de plan. `external_reference` debe ser el user_id (lo pone la app al
 * crear el checkout). authorized → Pro hasta el siguiente cobro (+3 días de gracia);
 * paused/cancelled → Gratis. pending → sin cambios.
 */
export function mercadoPagoToUpdate(pre: MercadoPagoPreapproval, now = new Date()): BillingUpdate | null {
  const userId = pre.external_reference ?? ''
  if (!UUID.test(userId)) return null
  const base = {
    userId,
    customerId: pre.payer_id !== undefined && pre.payer_id !== null ? String(pre.payer_id) : null,
    subscriptionId: pre.id,
    provider: 'mercadopago',
  }
  if (pre.status === 'authorized') {
    const next = pre.next_payment_date ? new Date(pre.next_payment_date) : new Date(now.getTime() + 31 * 86_400_000)
    return { ...base, planId: 'pro', renewsAt: new Date(next.getTime() + 3 * 86_400_000).toISOString() }
  }
  if (pre.status === 'paused' || pre.status === 'cancelled') {
    return { ...base, planId: 'gratis', renewsAt: null }
  }
  return null
}
