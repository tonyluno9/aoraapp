import type { PlannedNotification } from './schedule'

/**
 * Avisos locales con la API de notificaciones del navegador. Funcionan con la app abierta
 * (o en segundo plano mientras la pestaña viva). Con el service worker registrado se usa
 * `registration.showNotification` (así el clic abre la app); si no, `new Notification`.
 * Mismo `tag` que el push: si llegan los dos, el sistema muestra uno solo.
 */

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  return notificationsSupported() ? Notification.permission : 'unsupported'
}

/** Pide permiso (desde un toque de la persona). */
export async function requestNotificationPermission(): Promise<boolean> {
  if (!notificationsSupported()) return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  return (await Notification.requestPermission()) === 'granted'
}

function appPath(url: string): string {
  const base = (import.meta.env.BASE_URL ?? '/').replace(/\/$/, '')
  return `${base}${url}`
}

export async function showLocalNotification(input: {
  title: string
  body: string
  tag?: string
  url?: string
  /** Botones del aviso (solo con service worker); el clic abre la app con `?accion=`. */
  actions?: Array<{ action: string; title: string }>
}): Promise<void> {
  if (!notificationsSupported() || Notification.permission !== 'granted') return
  const options: NotificationOptions = {
    body: input.body,
    tag: input.tag,
    icon: appPath('/icons/icon-192.png'),
    badge: appPath('/icons/icon-192.png'),
    data: { url: appPath(input.url ?? '/hoy') },
  }
  try {
    const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined
    if (registration) {
      // Los botones solo existen en avisos del service worker.
      const withActions = input.actions?.length ? { ...options, actions: input.actions.slice(0, 2) } : options
      await registration.showNotification(input.title, withActions as NotificationOptions)
      return
    }
    const notification = new Notification(input.title, options)
    notification.onclick = () => {
      window.focus()
      if (input.url) window.location.assign(appPath(input.url))
    }
  } catch {
    // Algunos navegadores (Android sin SW) no permiten `new Notification`: se ignora.
  }
}

/** Máximo de espera de un temporizador (los navegadores fallan con más de ~24.8 días). */
const MAX_TIMER_MS = 12 * 60 * 60 * 1000

/**
 * Programa los avisos de las próximas 12 h con temporizadores. Devuelve la función para
 * cancelarlos (se vuelve a llamar cada vez que cambian las tareas).
 */
export function scheduleLocalNotifications(items: PlannedNotification[], now = Date.now()): () => void {
  const timers: number[] = []
  const fired = new Set<string>()
  for (const item of items) {
    const delay = item.at - now
    if (delay <= 0 || delay > MAX_TIMER_MS) continue
    timers.push(
      window.setTimeout(() => {
        if (fired.has(item.key)) return
        fired.add(item.key)
        void showLocalNotification({ title: item.title, body: item.body, tag: item.key, url: item.url, actions: item.actions })
      }, delay),
    )
  }
  return () => timers.forEach((timer) => window.clearTimeout(timer))
}
