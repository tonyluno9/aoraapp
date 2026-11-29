/**
 * Verificación de webhooks (docs/05 y docs/08 T9). Los webhooks solo disparan una
 * sincronización: los datos siempre se vuelven a leer del proveedor con el token.
 */
import { bytesToBase64, bytesToHex, hmacSha256, timingSafeEqual } from './crypto.ts'

/** Todoist: X-Todoist-Hmac-SHA256 = base64(HMAC-SHA256(cuerpo, client_secret)). */
export async function verifyTodoistSignature(body: string, header: string | null, clientSecret: string): Promise<boolean> {
  if (!header || !clientSecret) return false
  const expected = bytesToBase64(await hmacSha256(clientSecret, body))
  return timingSafeEqual(header.trim(), expected)
}

/** Notion: X-Notion-Signature = "sha256=" + hex(HMAC-SHA256(cuerpo, verification_token)). */
export async function verifyNotionSignature(body: string, header: string | null, verificationToken: string): Promise<boolean> {
  if (!header || !verificationToken) return false
  const expected = `sha256=${bytesToHex(await hmacSha256(verificationToken, body))}`
  return timingSafeEqual(header.trim(), expected)
}

/** Google: X-Goog-Channel-Token debe ser GOOGLE_WEBHOOK_TOKEN. */
export function verifyGoogleChannelToken(header: string | null, expected: string): boolean {
  if (!header || !expected) return false
  return timingSafeEqual(header, expected)
}

/** Microsoft Graph: cada notificación trae clientState = MICROSOFT_WEBHOOK_CLIENT_STATE. */
export function verifyGraphClientState(value: unknown, expected: string): boolean {
  return typeof value === 'string' && expected.length > 0 && timingSafeEqual(value, expected)
}
