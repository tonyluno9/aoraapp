import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { CLOUD_ENABLED } from './mode'
import { currentSession, onAuthChange } from './auth'

export interface CloudSessionState {
  /** false = modo local (sin variables de Supabase). */
  cloud: boolean
  loading: boolean
  session: Session | null
  anonymous: boolean
  email: string | null
}

/** Sesión real de Supabase para la UI. En modo local siempre dice `cloud: false`. */
export function useCloudSession(): CloudSessionState {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(CLOUD_ENABLED)

  useEffect(() => {
    if (!CLOUD_ENABLED) return
    let alive = true
    let stop: (() => void) | null = null
    void currentSession().then((value) => {
      if (!alive) return
      setSession(value)
      setLoading(false)
    })
    void onAuthChange((_event, value) => {
      if (alive) setSession(value)
    }).then((unsubscribe) => {
      if (alive) stop = unsubscribe
      else unsubscribe()
    })
    return () => {
      alive = false
      stop?.()
    }
  }, [])

  return {
    cloud: CLOUD_ENABLED,
    loading,
    session,
    anonymous: Boolean(session?.user.is_anonymous),
    email: session?.user.email ?? null,
  }
}
