import type { Session } from '@supabase/supabase-js'
import { appUrl } from './mode'
import { getSupabase } from './supabase'
import { clearConversation } from '../voice/conversation'
import { useVisitStore } from '@/store/useVisitStore'

/**
 * Acceso con Supabase Auth: Google, Apple, enlace por correo y cuenta anónima
 * (docs/03-arquitectura.md §4). Todas devuelven un mensaje en español si algo falla; nunca
 * lanzan. En modo local no hacen nada y lo dicen.
 */

export interface AuthResult {
  ok: boolean
  message?: string
}

const LOCAL: AuthResult = { ok: false, message: 'Las cuentas reales se activan al configurar el servidor.' }

/** A dónde regresa la persona después de Google o Apple. */
function redirectTo(): string {
  return appUrl('/hoy')
}

export async function signInWithProvider(provider: 'google' | 'apple'): Promise<AuthResult> {
  const client = await getSupabase()
  if (!client) return LOCAL
  const { error } = await client.auth.signInWithOAuth({
    provider,
    options: { redirectTo: redirectTo() },
  })
  return error ? { ok: false, message: 'No pude abrir el acceso. Intenta otra vez.' } : { ok: true }
}

export const signInWithGoogle = () => signInWithProvider('google')
export const signInWithApple = () => signInWithProvider('apple')

/** Enlace mágico: llega un correo con un botón para entrar, sin contraseña. */
export async function signInWithEmail(email: string): Promise<AuthResult> {
  const client = await getSupabase()
  if (!client) return LOCAL
  const clean = email.trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return { ok: false, message: 'Escribe un correo válido.' }
  const { error } = await client.auth.signInWithOtp({
    email: clean,
    options: { emailRedirectTo: redirectTo() },
  })
  return error
    ? { ok: false, message: 'No pude mandar el correo. Revisa que esté bien escrito.' }
    : { ok: true, message: `Te mandé un enlace a ${clean}. Ábrelo en este dispositivo.` }
}

/** Una sesión de prueba (anónima) se vuelve cuenta con su correo: le llega un enlace para confirmarlo. */
export async function linkEmail(email: string): Promise<AuthResult> {
  const client = await getSupabase()
  if (!client) return LOCAL
  const clean = email.trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return { ok: false, message: 'Escribe un correo válido.' }
  const { error } = await client.auth.updateUser({ email: clean }, { emailRedirectTo: redirectTo() })
  return error
    ? { ok: false, message: 'No pude vincular ese correo. ¿Ya tiene una cuenta? Entra con él.' }
    : { ok: true, message: `Te mandé un enlace a ${clean} para confirmar tu cuenta.` }
}

/** Convierte una cuenta anónima en permanente sin perder sus datos. */
export async function linkIdentity(provider: 'google' | 'apple'): Promise<AuthResult> {
  const client = await getSupabase()
  if (!client) return LOCAL
  const { error } = await client.auth.linkIdentity({ provider, options: { redirectTo: redirectTo() } })
  return error ? { ok: false, message: 'No pude vincular la cuenta.' } : { ok: true }
}

export async function signOutCloud(): Promise<void> {
  // La plática reciente con Aura no se queda en un teléfono del que ya saliste.
  clearConversation()
  useVisitStore.getState().clear()
  const client = await getSupabase()
  if (!client) return
  await client.auth.signOut().catch(() => undefined)
}

export async function currentSession(): Promise<Session | null> {
  const client = await getSupabase()
  if (!client) return null
  const { data } = await client.auth.getSession()
  return data.session
}

export function isAnonymous(session: Session | null): boolean {
  return Boolean(session?.user.is_anonymous)
}

/** Avisa cada vez que cambia la sesión. Devuelve la función para dejar de escuchar. */
export async function onAuthChange(
  listener: (event: string, session: Session | null) => void,
): Promise<() => void> {
  const client = await getSupabase()
  if (!client) return () => undefined
  const { data } = client.auth.onAuthStateChange((event, session) => listener(event, session))
  return () => data.subscription.unsubscribe()
}
