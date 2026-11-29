/**
 * Cliente de Supabase con la llave de servicio (salta RLS). Solo vive en Edge Functions;
 * nunca se manda al navegador.
 */
import { createClient, type SupabaseClient } from './deps.ts'
import { SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL } from './env.ts'

let admin: SupabaseClient | null = null

export function supabaseAdmin(): SupabaseClient {
  if (!admin) {
    admin = createClient(SUPABASE_URL(), SUPABASE_SERVICE_ROLE_KEY(), {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { 'x-client-info': 'aoraa-edge' } },
    })
  }
  return admin
}

/** Lanza si la consulta falló (para no seguir con datos a medias). */
export function must<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`${what}: ${result.error.message}`)
  return result.data as T
}
