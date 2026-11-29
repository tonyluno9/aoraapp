/**
 * Variables de entorno (secretos de Edge Functions, docs/10 §12). Una variable vacía apaga la
 * capacidad que depende de ella sin romper nada.
 */

export function env(name: string): string | undefined {
  const value = Deno.env.get(name)
  return value && value.trim().length > 0 ? value.trim() : undefined
}

export function requireEnv(name: string): string {
  const value = env(name)
  if (!value) throw new Error(`Falta la variable ${name}`)
  return value
}

export function envNumber(name: string, fallback: number): number {
  const raw = env(name)
  if (raw === undefined) return fallback
  const value = Number(raw)
  return Number.isFinite(value) ? value : fallback
}

export function envNumberOrNull(name: string): number | null {
  const raw = env(name)
  if (raw === undefined) return null
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** Inyectadas por Supabase en cada función. */
export const SUPABASE_URL = () => requireEnv('SUPABASE_URL')
export const SUPABASE_SERVICE_ROLE_KEY = () => requireEnv('SUPABASE_SERVICE_ROLE_KEY')

/** URL pública de la app (GitHub Pages) para las redirecciones de OAuth. */
export const APP_URL = () => env('APP_URL') ?? 'http://localhost:5173'

/** URL pública base de las funciones (para webhooks, feeds y OAuth). */
export function functionsBaseUrl(): string {
  return `${(env('PUBLIC_SUPABASE_URL') ?? SUPABASE_URL()).replace(/\/+$/, '')}/functions/v1`
}
