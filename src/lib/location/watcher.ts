import type { PositionFix } from './arrival'

/**
 * Escucha la ubicación con ahorro de batería (docs/06 §7.1):
 * - Solo si se llama `start()` (la persona activó la ubicación y hay candidatos).
 * - Solo con la página visible: al ocultarse se pausa y al volver se reanuda.
 * - Precisión baja por defecto; alta solo cerca de un candidato y por máximo 10 min.
 * - Como máximo una posición cada 30 s.
 * Las posiciones no se guardan: se pasan a `onFix` y se olvidan.
 */

export const MIN_INTERVAL_MS = 30 * 1000
export const HIGH_ACCURACY_MAX_MS = 10 * 60 * 1000

export interface WatcherOptions {
  /** Pedir una lectura cada tanto: quieto en un lugar, el navegador deja de avisar. */
  pollMs?: () => number | null
  onFix: (fix: PositionFix) => void
  onError?: (message: string) => void
  geolocation?: Geolocation
  doc?: Document
}

const ERRORS: Record<number, string> = {
  1: 'No diste permiso de ubicación.',
  2: 'No pude saber dónde estás.',
  3: 'La ubicación tardó demasiado.',
}

export function createLocationWatcher(options: WatcherOptions) {
  const geo = options.geolocation ?? (typeof navigator !== 'undefined' ? navigator.geolocation : undefined)
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : undefined)
  let watchId: number | null = null
  let running = false
  let high = false
  let highUntil = 0
  let lastFixAt = 0
  let pollTimer: ReturnType<typeof setTimeout> | undefined

  function clear() {
    if (watchId !== null && geo) geo.clearWatch(watchId)
    watchId = null
    clearTimeout(pollTimer)
  }

  const receive = (position: GeolocationPosition) => {
    const now = Date.now()
    if (now - lastFixAt < MIN_INTERVAL_MS) return
    lastFixAt = now
    options.onFix({
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracy: position.coords.accuracy,
      timestamp: position.timestamp,
      speed: position.coords.speed,
    })
    if (high && now > highUntil) setHighAccuracy(false)
  }

  function schedulePoll() {
    clearTimeout(pollTimer)
    const every = options.pollMs?.()
    if (!every) return
    pollTimer = setTimeout(() => {
      if (!running || !geo || (doc && doc.visibilityState !== 'visible')) return
      geo.getCurrentPosition(receive, () => undefined, { enableHighAccuracy: high, maximumAge: 30000, timeout: 30000 })
      schedulePoll()
    }, every)
  }

  function watch() {
    clear()
    if (!geo || !running) return
    if (doc && doc.visibilityState !== 'visible') return
    if (high && Date.now() > highUntil) high = false
    watchId = geo.watchPosition(
      receive,
      (error) => options.onError?.(ERRORS[error.code] ?? 'No pude usar la ubicación.'),
      { enableHighAccuracy: high, maximumAge: 60000, timeout: 30000 },
    )
    schedulePoll()
  }

  const onVisibility = () => watch()

  function setHighAccuracy(value: boolean) {
    if (value === high && (!value || Date.now() < highUntil)) return
    high = value
    highUntil = value ? Date.now() + HIGH_ACCURACY_MAX_MS : 0
    if (running) watch()
  }

  return {
    supported: Boolean(geo),
    start() {
      if (running) return
      running = true
      doc?.addEventListener('visibilitychange', onVisibility)
      watch()
    },
    stop() {
      running = false
      clear()
      doc?.removeEventListener('visibilitychange', onVisibility)
    },
    setHighAccuracy,
    get running() {
      return running
    },
  }
}

/** Pide permiso con una sola lectura (desde un toque de la persona). */
export function requestLocationPermission(geo: Geolocation | undefined = navigator.geolocation): Promise<boolean> {
  return new Promise((resolve) => {
    if (!geo) {
      resolve(false)
      return
    }
    geo.getCurrentPosition(
      () => resolve(true),
      () => resolve(false),
      { enableHighAccuracy: false, maximumAge: 60000, timeout: 20000 },
    )
  })
}
