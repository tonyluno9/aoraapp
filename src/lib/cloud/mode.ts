/**
 * Modo local o modo nube (docs/03-arquitectura.md §4).
 *
 * Sin `VITE_SUPABASE_URL` o sin `VITE_SUPABASE_ANON_KEY`, la app funciona igual que siempre:
 * datos en el navegador, intérprete determinista, conexiones simuladas. Con las dos, se
 * activan las cuentas, la sincronización, la IA y las conexiones reales.
 */

const env = import.meta.env as Record<string, string | undefined>

export const SUPABASE_URL = (env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
/** Sirve la "anon key" clásica o la nueva "publishable key" (`sb_publishable_…`). */
export const SUPABASE_ANON_KEY = (env.VITE_SUPABASE_ANON_KEY ?? '').trim()
export const VAPID_PUBLIC_KEY = (env.VITE_VAPID_PUBLIC_KEY ?? '').trim()

export const CLOUD_ENABLED = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

/** URL de una Edge Function: `functionsUrl('ai')` → `https://<ref>.supabase.co/functions/v1/ai`. */
export function functionsUrl(name: string): string {
  return `${SUPABASE_URL}/functions/v1/${name}`
}

/** URL absoluta de una ruta de la app, respetando `BASE_PATH` (GitHub Pages usa /aoraapp/). */
export function appUrl(path: string): string {
  const base = (import.meta.env.BASE_URL ?? '/').replace(/\/$/, '')
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  return `${origin}${base}${path.startsWith('/') ? path : `/${path}`}`
}

/**
 * Pruebas del dueño sin límite de IA (supabase/functions/_shared/devQuota.ts): solo en el servidor
 * de desarrollo y solo si .env.local trae VITE_DEV_QUOTA_TOKEN. En producción no existe.
 */
export function devHeaders(): Record<string, string> {
  const token = import.meta.env.DEV && import.meta.env.MODE !== 'test' ? ((env.VITE_DEV_QUOTA_TOKEN as string | undefined) ?? '').trim() : ''
  return token ? { 'x-aora-dev': token } : {}
}
