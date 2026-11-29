/**
 * Cifrado de tokens con las llaves de entorno (docs/08 §4):
 *   TOKEN_ENCRYPTION_KEY          32 bytes en base64 (openssl rand -base64 32)
 *   TOKEN_ENCRYPTION_KEY_VERSION  versión de esa llave (1 por defecto; súbela al rotar)
 *   TOKEN_ENCRYPTION_KEY_PREV     la llave anterior durante una rotación
 */
import { envNumber, env } from './env.ts'
import { HttpError, MESSAGES } from './errors.ts'
import { type TokenKeyring, decryptSecret, encryptSecret, fromPgBytea, keyringFrom, toPgBytea } from './logic/crypto.ts'

export function tokenKeyring(): TokenKeyring {
  const keyring = keyringFrom(env('TOKEN_ENCRYPTION_KEY'), env('TOKEN_ENCRYPTION_KEY_PREV'), envNumber('TOKEN_ENCRYPTION_KEY_VERSION', 1))
  if (!keyring) throw new HttpError(503, 'not_configured', MESSAGES.not_configured)
  return keyring
}

/** Cifra para guardar en una columna bytea (formato '\x…' de PostgREST). */
export async function sealForDb(plain: string, integrationId: string): Promise<string> {
  return toPgBytea(await encryptSecret(plain, tokenKeyring(), integrationId))
}

/** Descifra una columna bytea. `stale` = se cifró con una llave anterior (re-cifrar). */
export async function openFromDb(value: string | null | undefined, integrationId: string): Promise<{ plain: string; stale: boolean } | null> {
  const bytes = fromPgBytea(value)
  if (!bytes) return null
  const keyring = tokenKeyring()
  const { plain, version } = await decryptSecret(bytes, keyring, integrationId)
  return { plain, stale: version !== keyring.current }
}
