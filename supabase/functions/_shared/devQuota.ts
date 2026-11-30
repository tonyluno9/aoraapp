import { env } from './env.ts'

/**
 * Pruebas sin límite (solo mientras el dueño lo pide): si el secreto DEV_QUOTA_TOKEN existe y la
 * petición trae el mismo valor en `x-aora-dev`, la cuota no se cobra. Lo manda solo el servidor
 * de desarrollo local (VITE_DEV_QUOTA_TOKEN en .env.local, fuera de git). Sin el secreto (lo
 * normal), nunca aplica: `supabase secrets unset DEV_QUOTA_TOKEN` lo apaga.
 */
export function devUnlimited(req: Request | undefined): boolean {
  if (!req) return false
  const token = env('DEV_QUOTA_TOKEN')
  if (!token || token.length < 24) return false
  const sent = req.headers.get('x-aora-dev') ?? ''
  if (sent.length !== token.length) return false
  let diff = 0
  for (let i = 0; i < token.length; i += 1) diff |= token.charCodeAt(i) ^ sent.charCodeAt(i)
  return diff === 0
}
