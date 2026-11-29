import { describe, expect, it } from 'vitest'
import { bytesToBase64, bytesToHex, hmacSha256 } from './crypto.ts'
import { mercadoPagoToUpdate, verifyMercadoPagoSignature } from './billing.ts'
import { expandRecurrence } from './recurrence.ts'
import {
  type ExternalItem,
  type LinkRow,
  type LocalTask,
  clashesWithProtectedTime,
  decideIncoming,
  findDuplicate,
  mergeIncoming,
  syncHash,
} from './sync.ts'
import { pushOptionsFor, vapidKeysToJwk } from './vapid.ts'
import { verifyGoogleChannelToken, verifyNotionSignature, verifyTodoistSignature } from './webhooks.ts'
import { computeWeeklyStats, mondayOf, templateSummary } from './weekly.ts'

const now = new Date('2026-11-30T14:00:00Z')
const draft = {
  title: 'Junta',
  duration_min: 60,
  scheduled_at: '2026-12-02T16:00:00.000Z',
  deadline: null,
  preferred_day: null,
  locked: false,
  source: 'integracion' as const,
  completed_at: null,
}
const item: ExternalItem = { external_id: 'x', deleted: false, updated_at: '2026-11-30T13:00:00Z', task: draft }
const local: LocalTask = {
  id: 't1',
  title: 'Junta',
  duration_min: 60,
  scheduled_at: '2026-12-02T15:00:00.000Z',
  deadline: null,
  completed_at: null,
  deleted_at: null,
  locked: false,
  category: 'trabajo',
  updated_at: '2026-11-30T10:00:00Z',
  version: 3,
}
const link: LinkRow = {
  id: 'l1',
  task_id: 't1',
  external_id: 'x',
  etag: null,
  external_updated_at: null,
  last_synced_hash: 'viejo',
  direction: 'ambos',
  updated_at: '2026-11-30T11:00:00Z',
  conflict: null,
}

describe('conflictos (docs/05 §1.3)', () => {
  it('sin vínculo → crear', () => {
    expect(decideIncoming({ item, itemHash: 'h', link: null, local: null, now }).kind).toBe('create')
  })
  it('mismo hash → eco ignorado', () => {
    expect(decideIncoming({ item, itemHash: 'viejo', link, local, now }).kind).toBe('ignore_echo')
  })
  it('cambió solo en el proveedor → gana el proveedor', () => {
    expect(decideIncoming({ item, itemHash: 'nuevo', link, local, now }).kind).toBe('update_local')
  })
  it('cambió en ambos → gana el último y se registra el conflicto', () => {
    const changedLocal = { ...local, updated_at: '2026-11-30T12:00:00Z' }
    const remoteWins = decideIncoming({ item, itemHash: 'nuevo', link, local: changedLocal, now })
    expect(remoteWins.kind).toBe('update_local')
    expect(remoteWins.kind === 'update_local' && remoteWins.conflict?.winner).toBe('remote')
    const localNewer = { ...local, updated_at: '2026-11-30T13:30:00Z' }
    const localWins = decideIncoming({ item, itemHash: 'nuevo', link, local: localNewer, now })
    expect(localWins.kind).toBe('keep_local')
  })
  it('evento ajeno: siempre gana el proveedor', () => {
    const locked = { ...local, locked: true, updated_at: '2026-11-30T13:59:00Z' }
    expect(decideIncoming({ item, itemHash: 'nuevo', link, local: locked, now }).kind).toBe('update_local')
  })
  it('borrado en el proveedor: la importada se borra, la de AORAA se desvincula', () => {
    expect(decideIncoming({ item: { ...item, deleted: true }, itemHash: null, link, local: { ...local, locked: true }, now }).kind).toBe('delete_local')
    expect(decideIncoming({ item: { ...item, deleted: true }, itemHash: null, link, local, now }).kind).toBe('unlink')
  })
  it('el cambio externo en el sueño o un bloque fijo se pregunta', () => {
    expect(decideIncoming({ item, itemHash: 'nuevo', link, local, now, clashesWithProtectedTime: true }).kind).toBe('ask')
  })
  it('completado en cualquier lado gana', () => {
    const merged = mergeIncoming({ ...local, completed_at: '2026-11-30T09:00:00Z' }, draft)
    expect(merged.completed_at).toBe('2026-11-30T09:00:00Z')
  })
  it('detecta choque con el sueño (23:00–07:00) y con bloques fijos', () => {
    const time = { timeZone: 'America/Mexico_City', sleepStartMin: 1380, wakeMin: 420, fixedBlocks: [{ days: [1], start_min: 420, end_min: 780 }] }
    expect(clashesWithProtectedTime('2026-12-01T06:00:00Z', 60, time)).toBe(true) // 00:00 local
    expect(clashesWithProtectedTime('2026-11-30T15:00:00Z', 60, time)).toBe(true) // lunes 09:00 en clases
    expect(clashesWithProtectedTime('2026-12-01T22:00:00Z', 60, time)).toBe(false) // martes 16:00
  })
  it('deduplica por título y hora ±15 min', () => {
    const found = findDuplicate({ ...draft, title: 'JUNTA' }, [{ id: 'a', title: 'Junta', scheduled_at: '2026-12-02T16:10:00Z', deadline: null }])
    expect(found?.id).toBe('a')
    expect(findDuplicate(draft, [{ id: 'b', title: 'Junta', scheduled_at: '2026-12-02T17:00:00Z', deadline: null }])).toBeNull()
  })
  it('el hash cambia con la hora y con el completado', async () => {
    const a = await syncHash({ title: 'x', scheduled_at: '2026-12-02T16:00:00Z', duration_min: 30, completed: false })
    const b = await syncHash({ title: 'x', scheduled_at: '2026-12-02T16:30:00Z', duration_min: 30, completed: false })
    const c = await syncHash({ title: 'x', scheduled_at: '2026-12-02T16:00:00Z', duration_min: 30, completed: true })
    expect(new Set([a, b, c]).size).toBe(3)
  })
})

describe('recurrencia en el servidor', () => {
  const tz = 'America/Mexico_City'
  it('semanal L-M-V a las 07:00', () => {
    const out = expandRecurrence({ freq: 'weekly', interval: 1, by_day: [1, 3, 5], time_min: 420 }, '2026-11-30', '2026-11-30', '2026-12-06', tz)
    expect(out.map((o) => o.occurrence_date)).toEqual(['2026-11-30', '2026-12-02', '2026-12-04'])
    expect(out[0].scheduled_at).toBe('2026-11-30T13:00:00.000Z')
  })
  it('cada 2 semanas', () => {
    const out = expandRecurrence({ freq: 'weekly', interval: 2, by_day: [1] }, '2026-11-30', '2026-11-30', '2026-12-31', tz)
    expect(out.map((o) => o.occurrence_date)).toEqual(['2026-11-30', '2026-12-14', '2026-12-28'])
  })
  it('mensual el 31 omite los meses cortos', () => {
    const out = expandRecurrence({ freq: 'monthly', by_month_day: 31 }, '2026-12-31', '2026-12-01', '2027-03-31', tz)
    expect(out.map((o) => o.occurrence_date)).toEqual(['2026-12-31', '2027-01-31', '2027-03-31'])
  })
  it('respeta until y count', () => {
    expect(expandRecurrence({ freq: 'daily', until: '2026-12-02' }, '2026-11-30', '2026-11-30', '2026-12-10', tz)).toHaveLength(3)
    expect(expandRecurrence({ freq: 'daily', count: 2 }, '2026-11-30', '2026-12-01', '2026-12-10', tz)).toHaveLength(1)
  })
})

describe('firmas de webhooks y pagos', () => {
  it('Todoist: base64(HMAC-SHA256(cuerpo, client_secret))', async () => {
    const body = '{"event_name":"item:added"}'
    const signature = bytesToBase64(await hmacSha256('secreto', body))
    expect(await verifyTodoistSignature(body, signature, 'secreto')).toBe(true)
    expect(await verifyTodoistSignature(`${body} `, signature, 'secreto')).toBe(false)
    expect(await verifyTodoistSignature(body, null, 'secreto')).toBe(false)
  })
  it('Notion: sha256=hex(HMAC)', async () => {
    const body = '{"type":"page.created"}'
    const signature = `sha256=${bytesToHex(await hmacSha256('verif', body))}`
    expect(await verifyNotionSignature(body, signature, 'verif')).toBe(true)
    expect(await verifyNotionSignature(body, signature, 'otro')).toBe(false)
  })
  it('Google: token del canal', () => {
    expect(verifyGoogleChannelToken('abc', 'abc')).toBe(true)
    expect(verifyGoogleChannelToken('abd', 'abc')).toBe(false)
  })
  it('Mercado Pago: id;request-id;ts', async () => {
    const manifest = 'id:123456;request-id:req-1;ts:1764500000;'
    const v1 = bytesToHex(await hmacSha256('mp-secret', manifest))
    const ok = await verifyMercadoPagoSignature({ xSignature: `ts=1764500000,v1=${v1}`, xRequestId: 'req-1', dataId: '123456', secret: 'mp-secret' })
    expect(ok).toBe(true)
    const bad = await verifyMercadoPagoSignature({ xSignature: `ts=1764500001,v1=${v1}`, xRequestId: 'req-1', dataId: '123456', secret: 'mp-secret' })
    expect(bad).toBe(false)
    const stale = await verifyMercadoPagoSignature({
      xSignature: `ts=1764500000,v1=${v1}`, xRequestId: 'req-1', dataId: '123456', secret: 'mp-secret', toleranceS: 300, now: new Date(1764500000 * 1000 + 3_600_000),
    })
    expect(stale).toBe(false)
  })
  it('suscripción autorizada → Pro; cancelada → Gratis; sin usuario → nada', () => {
    const user = '11111111-1111-4111-8111-111111111111'
    expect(mercadoPagoToUpdate({ id: 'pre1', status: 'authorized', external_reference: user, next_payment_date: '2026-12-30T00:00:00Z' })).toMatchObject({
      planId: 'pro',
      renewsAt: '2027-01-02T00:00:00.000Z',
    })
    expect(mercadoPagoToUpdate({ id: 'pre1', status: 'cancelled', external_reference: user })?.planId).toBe('gratis')
    expect(mercadoPagoToUpdate({ id: 'pre1', status: 'authorized', external_reference: 'no-uuid' })).toBeNull()
    expect(mercadoPagoToUpdate({ id: 'pre1', status: 'pending', external_reference: user })).toBeNull()
  })
})

describe('Web Push', () => {
  it('convierte llaves VAPID de web-push a JWK', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
    const toB64Url = (bytes: Uint8Array) => bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const converted = vapidKeysToJwk(toB64Url(raw), jwk.d!)
    expect(converted.privateKey.x).toBe(jwk.x)
    expect(converted.privateKey.y).toBe(jwk.y)
    const key = await crypto.subtle.importKey('jwk', converted.privateKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
    expect(key.type).toBe('private')
  })
  it('sal ahora: TTL corto y urgencia alta', () => {
    expect(pushOptionsFor('sal_ahora')).toEqual({ ttl: 600, urgency: 'high' })
    expect(pushOptionsFor('resumen').ttl).toBe(86_400)
  })
})

describe('repaso semanal', () => {
  it('calcula cumplimiento, vencidas y sueño, y arma la plantilla', () => {
    const stats = computeWeeklyStats({
      weekStart: '2026-11-23',
      timeZone: 'America/Mexico_City',
      now,
      sleepTargetMin: 480,
      tasks: [
        { title: 'a', category: 'escuela', duration_min: 60, scheduled_at: '2026-11-24T16:00:00Z', deadline: null, completed_at: '2026-11-24T17:00:00Z', locked: false },
        { title: 'b', category: 'trabajo', duration_min: 30, scheduled_at: '2026-11-25T16:00:00Z', deadline: null, completed_at: null, locked: false },
        { title: 'c', category: 'personal', duration_min: 30, scheduled_at: '2026-12-01T16:00:00Z', deadline: null, completed_at: null, locked: false },
      ],
      sleep: [{ night_of: '2026-11-24', duration_min: 360 }, { night_of: '2026-11-25', duration_min: 420 }],
    })
    expect(stats).toMatchObject({ planned: 2, completed: 1, completion_pct: 50, overdue: 1, sleep_avg_min: 390 })
    expect(stats.next_week).toEqual([{ day: 'mar', count: 1, minutes: 30 }])
    expect(templateSummary(stats)).toContain('Cumpliste 1 de 2 tareas (50%)')
    expect(mondayOf(now, 'America/Mexico_City')).toBe('2026-11-30')
  })
})
