/**
 * Edge Function `billing-webhook` (docs/05 §10, docs/07 §7; verify_jwt = false).
 * Neutral al proveedor: cada adaptador verifica la firma, vuelve a leer el objeto con la llave
 * del proveedor (nunca confía en el cuerpo) y devuelve un BillingUpdate. Hoy: Mercado Pago
 * Suscripciones (BILLING_PROVIDER = mercadopago). Escribe plan_id, plan_renews_at y
 * billing_customer_id con la llave de servicio (el cliente no puede).
 */
import { env } from '../_shared/env.ts'
import { errorInfo, log } from '../_shared/log.ts'
import { type BillingUpdate, type MercadoPagoPreapproval, mercadoPagoToUpdate, verifyMercadoPagoSignature } from '../_shared/logic/billing.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'
import { firstTime, ok } from '../_shared/webhooks.ts'

interface BillingAdapter {
  name: string
  /** null = firma inválida; [] = evento que no cambia el plan. */
  handle(req: Request, body: string): Promise<BillingUpdate[] | null>
}

const mercadoPago: BillingAdapter = {
  name: 'mercadopago',
  async handle(req, body) {
    const url = new URL(req.url)
    let parsed: { type?: string; topic?: string; data?: { id?: string | number } } = {}
    try {
      parsed = body ? JSON.parse(body) : {}
    } catch {
      return null
    }
    const dataId = url.searchParams.get('data.id') ?? (parsed.data?.id !== undefined ? String(parsed.data.id) : null)
    const valid = await verifyMercadoPagoSignature({
      xSignature: req.headers.get('x-signature'),
      xRequestId: req.headers.get('x-request-id'),
      dataId,
      secret: env('BILLING_WEBHOOK_SECRET') ?? '',
      toleranceS: 600,
    })
    if (!valid) return null
    if (!(await firstTime('mercadopago', req.headers.get('x-request-id')))) return []
    const type = url.searchParams.get('type') ?? parsed.type ?? parsed.topic ?? ''
    if (type !== 'subscription_preapproval' || !dataId) return []
    const key = env('BILLING_SECRET_KEY')
    if (!key) return []
    const response = await fetch(`https://api.mercadopago.com/preapproval/${encodeURIComponent(dataId)}`, {
      headers: { Authorization: `Bearer ${key}` },
    })
    if (!response.ok) throw new Error(`Mercado Pago ${response.status}`)
    const update = mercadoPagoToUpdate((await response.json()) as MercadoPagoPreapproval)
    return update ? [update] : []
  },
}

const ADAPTERS: Record<string, BillingAdapter> = { mercadopago: mercadoPago }

Deno.serve(async (req) => {
  if (req.method !== 'POST') return ok(405)
  const adapter = ADAPTERS[env('BILLING_PROVIDER') ?? 'mercadopago']
  if (!adapter || !env('BILLING_WEBHOOK_SECRET')) return ok(503)
  const body = await req.text()
  if (body.length > 64 * 1024) return ok(413)
  try {
    const updates = await adapter.handle(req, body)
    if (updates === null) return ok(401)
    for (const update of updates) {
      const { error } = await supabaseAdmin()
        .from('profiles')
        .update({
          plan_id: update.planId,
          plan_renews_at: update.renewsAt,
          billing_provider: update.provider,
          billing_customer_id: update.customerId,
          billing_subscription_id: update.planId === 'pro' ? update.subscriptionId : null,
        })
        .eq('id', update.userId)
      if (error) throw new Error(`profiles: ${error.message}`)
    }
    return ok()
  } catch (error) {
    // 500 para que el proveedor reintente.
    log('error', 'billing_webhook', errorInfo(error))
    return ok(500)
  }
})
