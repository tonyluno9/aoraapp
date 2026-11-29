/* Service worker de AORAA Task: caché del cascarón de la app, Web Push y clic en avisos.
 * Vive en la raíz de la app (respeta BASE_PATH: en GitHub Pages es /aoraapp/sw.js) y su
 * alcance es esa carpeta. Nunca guarda en caché llamadas a Supabase ni a otros dominios. */

const VERSION = 'aoraa-v1'
const SHELL_CACHE = `${VERSION}-shell`
const ASSET_CACHE = `${VERSION}-assets`
const SCOPE = new URL(self.registration.scope)
const BASE = SCOPE.pathname // "/" o "/aoraapp/"

const SHELL = [BASE, `${BASE}index.html`, `${BASE}manifest.webmanifest`, `${BASE}favicon.svg`, `${BASE}icons/icon-192.png`]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  // Solo lo de la propia app; Supabase, fuentes y demás van directo a la red.
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return

  // Navegación: red primero (siempre la versión nueva) y, sin red, el index guardado.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(SHELL_CACHE).then((cache) => cache.put(`${BASE}index.html`, copy)).catch(() => undefined)
          return response
        })
        .catch(() => caches.match(`${BASE}index.html`).then((cached) => cached || caches.match(BASE))),
    )
    return
  }

  // Archivos con hash de Vite y estáticos: de la caché, y se actualizan en segundo plano.
  event.respondWith(
    caches.open(ASSET_CACHE).then((cache) =>
      cache.match(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response.ok && response.type === 'basic') cache.put(request, response.clone())
            return response
          })
          .catch(() => cached)
        return cached || network
      }),
    ),
  )
})

// ── Web Push ────────────────────────────────────────────────────────────────

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { title: 'AORAA', body: event.data ? event.data.text() : '' }
  }
  const title = data.title || 'AORAA'
  const options = {
    body: data.body || '',
    tag: data.tag || undefined,
    renotify: Boolean(data.tag),
    icon: `${BASE}icons/icon-192.png`,
    badge: `${BASE}icons/icon-192.png`,
    data: { url: data.url || `${BASE}hoy`, taskId: data.task_id || null },
    actions: Array.isArray(data.actions) ? data.actions.slice(0, 2) : [],
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const raw = (event.notification.data && event.notification.data.url) || `${BASE}hoy`
  const target = new URL(raw, self.location.origin)
  // Las acciones ("Hecho", "+15 min") abren la app en la tarea; la app hace el cambio.
  if (event.action) target.searchParams.set('accion', event.action)
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if (new URL(client.url).pathname.startsWith(BASE) && 'focus' in client) {
          client.navigate(target.href).catch(() => undefined)
          return client.focus()
        }
      }
      return self.clients.openWindow(target.href)
    }),
  )
})
