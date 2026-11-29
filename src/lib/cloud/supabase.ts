import type { SupabaseClient } from '@supabase/supabase-js'
import { CLOUD_ENABLED, SUPABASE_ANON_KEY, SUPABASE_URL } from './mode'

/**
 * Cliente de Supabase, creado la primera vez que se pide. En modo local nunca se crea y la
 * librería ni siquiera se descarga: el `import()` dinámico la deja en su propio archivo.
 */
let clientPromise: Promise<SupabaseClient | null> | null = null

export function getSupabase(): Promise<SupabaseClient | null> {
  if (!CLOUD_ENABLED) return Promise.resolve(null)
  if (!clientPromise) {
    clientPromise = import('@supabase/supabase-js')
      .then(({ createClient }) =>
        createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
            flowType: 'pkce',
            storageKey: 'aoraa-auth',
          },
        }),
      )
      .catch((error: unknown) => {
        console.error('No se pudo cargar Supabase', error)
        clientPromise = null
        return null
      })
  }
  return clientPromise
}

/** JWT de la sesión actual (o null sin sesión o en modo local). */
export async function getAccessToken(): Promise<string | null> {
  const client = await getSupabase()
  if (!client) return null
  const { data } = await client.auth.getSession()
  return data.session?.access_token ?? null
}

/** Id del usuario con sesión (o null). */
export async function getUserId(): Promise<string | null> {
  const client = await getSupabase()
  if (!client) return null
  const { data } = await client.auth.getSession()
  return data.session?.user.id ?? null
}
