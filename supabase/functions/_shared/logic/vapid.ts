/**
 * Llaves VAPID: se generan con `npx web-push generate-vapid-keys --json` (base64url: pública
 * de 65 bytes sin comprimir y privada de 32 bytes). La librería de envío (jsr:@negrel/webpush)
 * las importa en formato JWK; aquí se convierten.
 */
import { base64ToBytes, bytesToBase64Url } from './crypto.ts'

export interface VapidJwkPair {
  publicKey: JsonWebKey
  privateKey: JsonWebKey
}

export function vapidKeysToJwk(publicKeyB64Url: string, privateKeyB64Url: string): VapidJwkPair {
  const pub = base64ToBytes(publicKeyB64Url)
  const priv = base64ToBytes(privateKeyB64Url)
  if (pub.length !== 65 || pub[0] !== 0x04) throw new Error('VAPID_PUBLIC_KEY debe ser un punto P-256 sin comprimir (65 bytes)')
  if (priv.length !== 32) throw new Error('VAPID_PRIVATE_KEY debe ser de 32 bytes')
  const x = bytesToBase64Url(pub.subarray(1, 33))
  const y = bytesToBase64Url(pub.subarray(33, 65))
  const d = bytesToBase64Url(priv)
  return {
    publicKey: { kty: 'EC', crv: 'P-256', x, y, ext: true, key_ops: ['verify'] },
    privateKey: { kty: 'EC', crv: 'P-256', x, y, d, ext: true, key_ops: ['sign'] },
  }
}

/** Cuerpo del push que lee public/sw.js. */
export interface PushPayload {
  title: string
  body?: string
  url?: string
  tag?: string
  kind?: string
  task_id?: string | null
  actions?: Array<{ action: string; title: string }>
}

/** TTL y urgencia por tipo de aviso (docs/05 §9). */
export function pushOptionsFor(kind: string): { ttl: number; urgency: 'high' | 'normal' | 'low' } {
  if (kind === 'sal_ahora' || kind === 'sal_pronto') return { ttl: 600, urgency: 'high' }
  if (kind === 'recordatorio' || kind === 'llegada' || kind === 'cercania') return { ttl: 3600, urgency: 'normal' }
  return { ttl: 86_400, urgency: 'low' }
}

/** Topic por tarea (máx. 32 caracteres base64url) para que un aviso nuevo reemplace al viejo. */
export function pushTopic(dedupeKey: string): string {
  return dedupeKey.replace(/[^A-Za-z0-9_-]/g, '').slice(-32) || 'aoraa'
}
