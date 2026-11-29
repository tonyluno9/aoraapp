import { describe, expect, it } from 'vitest'
import {
  base64ToBytes,
  bytesToBase64,
  decryptSecret,
  encryptSecret,
  fromPgBytea,
  keyringFrom,
  pkceChallenge,
  randomBytes,
  sha256Hex,
  timingSafeEqual,
  toPgBytea,
} from './crypto.ts'
import { createSignedState, returnRedirect, safeAppRedirect, safeReturnUrl, verifySignedState } from './oauth.ts'

const KEY = bytesToBase64(new Uint8Array(32).map((_, i) => i + 1))
const KEY2 = bytesToBase64(new Uint8Array(32).map((_, i) => 200 - i))

describe('AES-256-GCM para tokens (docs/08 §4)', () => {
  it('cifra y descifra (ida y vuelta) con el formato version | iv | ct | tag', async () => {
    const keyring = keyringFrom(KEY, undefined)!
    const blob = await encryptSecret('ya29.token-secreto', keyring, 'integracion-1')
    expect(blob[0]).toBe(1)
    expect(blob.length).toBe(1 + 12 + 'ya29.token-secreto'.length + 16)
    const { plain, version } = await decryptSecret(blob, keyring, 'integracion-1')
    expect(plain).toBe('ya29.token-secreto')
    expect(version).toBe(1)
  })

  it('el IV es distinto en cada cifrado', async () => {
    const keyring = keyringFrom(KEY, undefined)!
    const a = await encryptSecret('x', keyring, 'i')
    const b = await encryptSecret('x', keyring, 'i')
    expect(bytesToBase64(a)).not.toBe(bytesToBase64(b))
  })

  it('un token copiado a otra integración no descifra (AAD)', async () => {
    const keyring = keyringFrom(KEY, undefined)!
    const blob = await encryptSecret('secreto', keyring, 'integracion-1')
    await expect(decryptSecret(blob, keyring, 'integracion-2')).rejects.toThrow()
  })

  it('un byte alterado no descifra', async () => {
    const keyring = keyringFrom(KEY, undefined)!
    const blob = await encryptSecret('secreto', keyring, 'i')
    blob[blob.length - 1] ^= 0xff
    await expect(decryptSecret(blob, keyring, 'i')).rejects.toThrow()
  })

  it('rotación: la versión 2 descifra lo cifrado con la anterior', async () => {
    const old = keyringFrom(KEY, undefined, 1)!
    const blob = await encryptSecret('viejo', old, 'i')
    const rotated = keyringFrom(KEY2, KEY, 2)!
    expect((await decryptSecret(blob, rotated, 'i')).plain).toBe('viejo')
    const fresh = await encryptSecret('nuevo', rotated, 'i')
    expect(fresh[0]).toBe(2)
  })

  it('rechaza llaves que no son de 32 bytes', async () => {
    await expect(encryptSecret('x', { current: 1, keys: { 1: bytesToBase64(new Uint8Array(16)) } }, 'i')).rejects.toThrow(/32 bytes/)
  })

  it('bytea de PostgREST ida y vuelta', () => {
    const bytes = randomBytes(40)
    expect(Array.from(fromPgBytea(toPgBytea(bytes))!)).toEqual(Array.from(bytes))
  })
})

describe('hashes, PKCE y state', () => {
  it('sha256 conocido', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
  it('PKCE S256 del ejemplo del RFC 7636', async () => {
    expect(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  })
  it('base64 / base64url', () => {
    expect(Array.from(base64ToBytes('AQID'))).toEqual([1, 2, 3])
    expect(Array.from(base64ToBytes('-_8'))).toEqual([251, 255])
  })
  it('comparación en tiempo constante', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true)
    expect(timingSafeEqual('abc', 'abd')).toBe(false)
    expect(timingSafeEqual('abc', 'abcd')).toBe(false)
  })
  it('state firmado: válido con el secreto, inválido alterado o con otro secreto', async () => {
    const state = await createSignedState('secreto')
    expect(await verifySignedState(state, 'secreto')).toBe(true)
    expect(await verifySignedState(state, 'otro')).toBe(false)
    expect(await verifySignedState(`${state}x`, 'secreto')).toBe(false)
    expect(await verifySignedState('basura', 'secreto')).toBe(false)
  })
  it('las redirecciones nunca salen de APP_URL', () => {
    const app = 'https://tonyluno9.github.io/aoraapp'
    expect(safeAppRedirect(app, '/conexiones', { ok: 'google_calendar' })).toBe('https://tonyluno9.github.io/aoraapp/conexiones?ok=google_calendar')
    expect(safeAppRedirect(app, 'https://malo.com', { error: 'x' })).toBe('https://tonyluno9.github.io/aoraapp/conexiones?error=x')
    expect(safeAppRedirect(`${app}/`, '//malo.com', {})).toBe('https://tonyluno9.github.io/aoraapp/conexiones')
  })
})

describe('safeReturnUrl', () => {
  const APP = 'https://tonyluno9.github.io/aoraapp'
  const ALLOWED = ['https://tonyluno9.github.io', 'http://localhost:5173', 'http://localhost:5180']

  it('regresa a la app local desde la que se conectó', () => {
    expect(safeReturnUrl('http://localhost:5180/conexiones', APP, ALLOWED)).toBe('http://localhost:5180/conexiones')
  })

  it('acepta la app publicada con su ruta base', () => {
    expect(safeReturnUrl('https://tonyluno9.github.io/aoraapp/conexiones', APP, ALLOWED)).toBe(
      'https://tonyluno9.github.io/aoraapp/conexiones',
    )
  })

  it('rechaza otros sitios, otras rutas y direcciones raras', () => {
    expect(safeReturnUrl('https://malo.example/conexiones', APP, ALLOWED)).toBeNull()
    expect(safeReturnUrl('http://localhost:5180/tarea/123', APP, ALLOWED)).toBeNull()
    expect(safeReturnUrl('javascript:alert(1)', APP, ALLOWED)).toBeNull()
    expect(safeReturnUrl('http://usuario:clave@localhost:5180/conexiones', APP, ALLOWED)).toBeNull()
    expect(safeReturnUrl('/conexiones', APP, ALLOWED)).toBeNull()
  })

  it('arma la redirección con los parámetros', () => {
    expect(returnRedirect('http://localhost:5180/conexiones', { ok: 'google_calendar' })).toBe(
      'http://localhost:5180/conexiones?ok=google_calendar',
    )
  })
})
