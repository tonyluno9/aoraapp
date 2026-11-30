import { CLOUD_ENABLED, VAPID_PUBLIC_KEY } from '../cloud/mode'
import { getSupabase, getUserId } from '../cloud/supabase'
import { rowId } from '../cloud/ids'
import type { PlannedNotification } from './schedule'

/**
 * Web Push (docs/05-integraciones.md §9). Necesita modo nube, sesión, el service worker y
 * `VITE_VAPID_PUBLIC_KEY`. Sin eso, la app se queda con los avisos locales.
 */

export function pushAvailable(): boolean {
  return (
    CLOUD_ENABLED &&
    VAPID_PUBLIC_KEY.length > 0 &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    typeof window !== 'undefined' &&
    'PushManager' in window
  )
}

/** La llave VAPID viene en base64url; `subscribe` la quiere en bytes. */
export function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(raw.length)
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index)
  return bytes
}

export type PushResult = { ok: true } | { ok: false; message: string }

/** Suscribe este dispositivo (desde un toque de la persona) y lo guarda en `push_subscriptions`. */
export async function subscribeToPush(): Promise<PushResult> {
  if (!pushAvailable()) return { ok: false, message: 'Notificaciones: solo con la app abierta.' }
  const registration = await navigator.serviceWorker.getRegistration()
  if (!registration) return { ok: false, message: 'La app instalable todavía no está lista; recarga la página.' }
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return { ok: false, message: 'No diste permiso de notificaciones.' }
  try {
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
      }))
    const json = subscription.toJSON()
    const client = await getSupabase()
    const userId = await getUserId()
    if (!client || !userId) return { ok: false, message: 'Inicia sesión para recibir avisos con la app cerrada.' }
    const { error } = await client.from('push_subscriptions').upsert(
      {
        user_id: userId,
        endpoint: json.endpoint,
        p256dh: json.keys?.p256dh,
        auth: json.keys?.auth,
        user_agent: navigator.userAgent.slice(0, 200),
      },
      { onConflict: 'endpoint' },
    )
    return error ? { ok: false, message: 'No pude guardar la suscripción.' } : { ok: true }
  } catch {
    return { ok: false, message: 'Este navegador no aceptó las notificaciones push.' }
  }
}

export async function unsubscribeFromPush(): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  if (!subscription) return
  const endpoint = subscription.endpoint
  await subscription.unsubscribe().catch(() => false)
  const client = await getSupabase()
  await client?.from('push_subscriptions').delete().eq('endpoint', endpoint)
}

export async function hasPushSubscription(): Promise<boolean> {
  if (!pushAvailable()) return false
  const registration = await navigator.serviceWorker.getRegistration()
  return Boolean(await registration?.pushManager.getSubscription())
}

/**
 * Modo nube con push: deja en `notifications` los avisos de las próximas horas (por
 * `dedupe_key`) para que `notify` los mande aunque la app esté cerrada. Los que ya no
 * aplican (tarea movida, completada o borrada) se cancelan.
 */
export async function syncServerNotifications(items: PlannedNotification[], previousKeys: string[]): Promise<string[]> {
  const client = await getSupabase()
  const userId = await getUserId()
  if (!client || !userId) return previousKeys
  const base = (import.meta.env.BASE_URL ?? '/').replace(/\/$/, '')
  // '<task_id>:sal_ahora' con el id de fila de la tarea (único por persona en la tabla).
  const dedupe = (key: string) => {
    // Los avisos de Aura sin tarea ("aura:sobrecarga_manana:2026-12-01") van tal cual.
    if (key.startsWith('aura:')) return key.slice(0, 200)
    const [taskId, kind] = key.split(':')
    return `${rowId(userId, taskId)}:${kind}`
  }
  const rows = items.map((item) => ({
    id: rowId(userId, `notif:${item.key}`),
    user_id: userId,
    task_id: item.taskId ? rowId(userId, item.taskId) : null,
    kind: item.kind,
    send_at: new Date(item.at).toISOString(),
    canceled_at: null,
    payload: { title: item.title, body: item.body, url: `${base}${item.url}`, ...(item.actions ? { actions: item.actions } : {}) },
    dedupe_key: dedupe(item.key),
  }))
  if (rows.length > 0) {
    const { error } = await client.from('notifications').upsert(rows, { onConflict: 'user_id,dedupe_key' })
    if (error) return previousKeys
  }
  const current = new Set(items.map((item) => item.key))
  const gone = previousKeys.filter((key) => !current.has(key)).map(dedupe)
  if (gone.length > 0) {
    await client
      .from('notifications')
      .update({ canceled_at: new Date().toISOString() })
      .in('dedupe_key', gone)
      .is('sent_at', null)
  }
  return [...current]
}
