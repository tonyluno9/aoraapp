/**
 * Autenticación de las funciones:
 *  - Usuario: JWT de Supabase Auth (anónimos incluidos) validado con auth.getUser.
 *  - Cron: Bearer CRON_SECRET (distinto de la llave de servicio, docs/08 T7).
 */
import type { User } from './deps.ts'
import { env } from './env.ts'
import { HttpError, MESSAGES } from './errors.ts'
import { timingSafeEqual } from './logic/crypto.ts'
import { supabaseAdmin } from './supabaseAdmin.ts'

export interface AuthedUser {
  user: User
  id: string
  isAnonymous: boolean
  plan: 'anonimo' | 'gratis' | 'pro'
  timezone: string
}

function bearer(req: Request): string | null {
  const header = req.headers.get('authorization') ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(header)
  return match ? match[1].trim() : null
}

/** ¿La llamada trae el CRON_SECRET? */
export function isCron(req: Request): boolean {
  const secret = env('CRON_SECRET')
  const token = bearer(req)
  return Boolean(secret && token && timingSafeEqual(token, secret))
}

export function requireCron(req: Request): void {
  if (!isCron(req)) throw new HttpError(401, 'unauthenticated', MESSAGES.unauthenticated)
}

/** Valida el JWT del usuario y carga su plan y zona horaria. */
export async function requireUser(req: Request): Promise<AuthedUser> {
  const token = bearer(req)
  if (!token) throw new HttpError(401, 'unauthenticated', MESSAGES.unauthenticated)
  const admin = supabaseAdmin()
  const { data, error } = await admin.auth.getUser(token)
  if (error || !data?.user) throw new HttpError(401, 'unauthenticated', MESSAGES.unauthenticated)
  const user = data.user
  const { data: profile } = await admin.from('profiles').select('plan_id, timezone').eq('id', user.id).maybeSingle()
  const isAnonymous = Boolean((user as { is_anonymous?: boolean }).is_anonymous)
  const plan = (profile?.plan_id as AuthedUser['plan'] | undefined) ?? (isAnonymous ? 'anonimo' : 'gratis')
  return { user, id: user.id, isAnonymous, plan, timezone: (profile?.timezone as string | undefined) ?? 'America/Mexico_City' }
}

/** Para funciones que aceptan las dos cosas (sync-*): null = cron. */
export async function userOrCron(req: Request): Promise<AuthedUser | null> {
  if (isCron(req)) return null
  return requireUser(req)
}
