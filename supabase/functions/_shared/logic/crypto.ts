/**
 * Criptografía con WebCrypto (Deno y Node la tienen en globalThis.crypto), sin dependencias.
 *
 * Tokens de terceros (docs/05 §1 y docs/08 §4): AES-256-GCM, IV aleatorio de 12 bytes,
 * AAD = integration_id (un token copiado a otra fila no descifra).
 * Formato: key_version (1 byte) | iv (12) | ciphertext | tag (16).
 */

const encoder = new TextEncoder()
const decoder = new TextDecoder()

// ── Base64 / base64url / hex ────────────────────────────────────────────────

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export function base64ToBytes(value: string): Uint8Array {
  const clean = value.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  return out
}

/** bytea para PostgREST: se escribe como '\x<hex>'. */
export function toPgBytea(bytes: Uint8Array): string {
  return `\\x${bytesToHex(bytes)}`
}

/** bytea leído de PostgREST ('\x<hex>') a bytes. */
export function fromPgBytea(value: string | null | undefined): Uint8Array | null {
  if (!value) return null
  if (value.startsWith('\\x')) return hexToBytes(value.slice(2))
  return base64ToBytes(value)
}

// ── Aleatorios y hashes ─────────────────────────────────────────────────────

export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length)
  crypto.getRandomValues(out)
  return out
}

/** Token aleatorio en base64url (32 bytes = 256 bits por defecto). */
export function randomToken(length = 32): string {
  return bytesToBase64Url(randomBytes(length))
}

export async function sha256Bytes(data: string | Uint8Array): Promise<Uint8Array> {
  const input = typeof data === 'string' ? encoder.encode(data) : data
  return new Uint8Array(await crypto.subtle.digest('SHA-256', input as BufferSource))
}

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  return bytesToHex(await sha256Bytes(data))
}

export async function hmacSha256(key: string | Uint8Array, data: string | Uint8Array): Promise<Uint8Array> {
  const rawKey = typeof key === 'string' ? encoder.encode(key) : key
  const cryptoKey = await crypto.subtle.importKey('raw', rawKey as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const input = typeof data === 'string' ? encoder.encode(data) : data
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, input as BufferSource))
}

/** Comparación en tiempo constante (para firmas y hashes). */
export function timingSafeEqual(a: string | Uint8Array, b: string | Uint8Array): boolean {
  const x = typeof a === 'string' ? encoder.encode(a) : a
  const y = typeof b === 'string' ? encoder.encode(b) : b
  let diff = x.length ^ y.length
  const length = Math.max(x.length, y.length)
  for (let i = 0; i < length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

/** PKCE S256: base64url(sha256(verifier)). */
export async function pkceChallenge(verifier: string): Promise<string> {
  return bytesToBase64Url(await sha256Bytes(verifier))
}

// ── AES-256-GCM para tokens ─────────────────────────────────────────────────

export interface TokenKeyring {
  /** Versión con la que se cifra lo nuevo. */
  current: number
  /** Llaves por versión (base64 de 32 bytes). */
  keys: Record<number, string>
}

const keyCache = new Map<string, Promise<CryptoKey>>()

export function importAesKey(base64Key: string): Promise<CryptoKey> {
  const cached = keyCache.get(base64Key)
  if (cached) return cached
  const raw = base64ToBytes(base64Key)
  if (raw.length !== 32) {
    return Promise.reject(new Error('TOKEN_ENCRYPTION_KEY debe ser de 32 bytes en base64'))
  }
  const promise = crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
  keyCache.set(base64Key, promise)
  return promise
}

/** Cifra un secreto. AAD = integration_id. */
export async function encryptSecret(plain: string, keyring: TokenKeyring, aad: string): Promise<Uint8Array> {
  const version = keyring.current
  const base64Key = keyring.keys[version]
  if (!base64Key) throw new Error(`No hay llave para la versión ${version}`)
  if (version < 1 || version > 255) throw new Error('key_version fuera de rango')
  const key = await importAesKey(base64Key)
  const iv = randomBytes(12)
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: encoder.encode(aad) as BufferSource, tagLength: 128 },
      key,
      encoder.encode(plain) as BufferSource,
    ),
  )
  const out = new Uint8Array(1 + iv.length + sealed.length)
  out[0] = version
  out.set(iv, 1)
  out.set(sealed, 1 + iv.length)
  return out
}

/** Descifra. Lanza si la llave, el AAD o los datos no cuadran. */
export async function decryptSecret(blob: Uint8Array, keyring: TokenKeyring, aad: string): Promise<{ plain: string; version: number }> {
  if (blob.length < 1 + 12 + 16) throw new Error('Secreto cifrado demasiado corto')
  const version = blob[0]
  const base64Key = keyring.keys[version]
  if (!base64Key) throw new Error(`No hay llave para la versión ${version}`)
  const key = await importAesKey(base64Key)
  const iv = blob.subarray(1, 13)
  const sealed = blob.subarray(13)
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: encoder.encode(aad) as BufferSource, tagLength: 128 },
    key,
    sealed as BufferSource,
  )
  return { plain: decoder.decode(plain), version }
}

/**
 * Llavero a partir de las variables: TOKEN_ENCRYPTION_KEY (actual) y, durante una rotación,
 * TOKEN_ENCRYPTION_KEY_PREV. La versión actual se fija con TOKEN_ENCRYPTION_KEY_VERSION (1 por
 * defecto); la anterior es la actual − 1.
 */
export function keyringFrom(current: string | undefined, previous: string | undefined, version = 1): TokenKeyring | null {
  if (!current) return null
  const keys: Record<number, string> = { [version]: current }
  if (previous && version > 1) keys[version - 1] = previous
  return { current: version, keys }
}
