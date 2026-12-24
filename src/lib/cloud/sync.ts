import type { Session } from '@supabase/supabase-js'
import { useAppStore } from '@/store/useAppStore'
import { CLOUD_ENABLED } from './mode'
import { getSupabase } from './supabase'
import { onAuthChange } from './auth'
import { createOutbox } from './outbox'
import { diffToOps, isDemoBlock, loadAll, stateToOps, supabaseSender, type SyncedState } from './repos'
import { alreadyMigrated, migrateLocal } from './migrateLocal'
import type { PreferencesRow } from './repos/rows'
import { logActivity } from '@/store/useActivityStore'
import { useChatStore } from '@/store/useChatStore'

/**
 * Integración del store con la nube (solo en modo nube).
 *
 * - El store sigue siendo la fuente para la UI y `localStorage` su caché: nada cambia en las
 *   acciones. Aquí se escucha cada cambio, se calcula la diferencia y se encola.
 * - La cola se manda en orden cuando hay red (y cada 30 s mientras queden cambios).
 * - Al iniciar sesión: sube lo local la primera vez y luego trae lo del servidor.
 * En modo local este archivo no se carga.
 */

export const outbox = createOutbox()

let userId: string | null = null
let unsubscribeStore: (() => void) | null = null
let hydrating = false
let timer: number | null = null

function synced(state: ReturnType<typeof useAppStore.getState>): SyncedState {
  return {
    user: state.user,
    availability: state.availability,
    tasks: state.tasks,
    profile: state.profile,
    places: state.places,
    transport: state.transport,
    resources: state.resources,
    sleepLogs: state.sleepLogs,
    dayConstraints: state.dayConstraints,
    locationReminders: state.locationReminders,
  }
}

export async function flushOutbox(): Promise<void> {
  const client = await getSupabase()
  if (!client || !userId || outbox.size() === 0) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  await outbox.flush(supabaseSender(client))
}

function scheduleFlush(delayMs = 800) {
  if (timer !== null) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = null
    void flushOutbox().then(() => {
      if (outbox.size() > 0) scheduleFlush(30000)
    })
  }, delayMs)
}

function watchStore() {
  unsubscribeStore?.()
  unsubscribeStore = useAppStore.subscribe((next, prev) => {
    if (!userId || hydrating) return
    const ops = diffToOps(synced(prev), synced(next), userId)
    if (ops.length === 0) return
    for (const op of ops) outbox.enqueue(op)
    scheduleFlush()
  })
}

/**
 * Quita los bloques de la demostración ("Clases", "Turno en la cafetería") que se colaron a una
 * cuenta real. Con `hydrating` ya en false, el observador del store borra también sus filas.
 */
function dropDemoBlocks(user: string) {
  const { availability } = useAppStore.getState()
  const kept = availability.fixedBlocks.filter((block) => !isDemoBlock(block, user))
  if (kept.length === availability.fixedBlocks.length) return
  useAppStore.setState({ availability: { ...availability, fixedBlocks: kept } })
}

/** Trae lo del servidor y reemplaza el estado (sin volver a encolarlo). */
export async function pullFromServer(): Promise<boolean> {
  const client = await getSupabase()
  if (!client || !userId) return false
  // Lo pendiente sale primero, para no pisarlo con datos viejos.
  await flushOutbox()
  if (outbox.size() > 0) return false
  try {
    const data = await loadAll(client, userId, synced(useAppStore.getState()))
    hydrating = true
    useAppStore.getState().hydrateFromCloud(data)
    useAppStore.getState().refreshStatuses()
    hydrating = false
    dropDemoBlocks(userId)
    return true
  } catch (error) {
    console.warn('No se pudo leer del servidor; sigo con lo guardado en el navegador.', error)
    return false
  } finally {
    hydrating = false
  }
}

/**
 * Sube (upsert, idempotente) los lugares, recursos y medios de transporte de este navegador.
 * Los que la app trae por defecto (Casa, Escuela, Gimnasio…) nunca "cambian", así que el
 * observador del store no los sube; sin ellos en el servidor, una tarea con lugar falla por
 * llave foránea y termina descartada. Se mandan directo, no por la cola: en la cola quedarían
 * detrás de la tarea que los necesita.
 */
export async function sendReferences(): Promise<number> {
  const client = await getSupabase()
  if (!client || !userId) return 0
  const state = synced(useAppStore.getState())
  const ops = diffToOps({ ...state, places: [], resources: [], transport: [] }, state, userId)
  const send = supabaseSender(client)
  let sent = 0
  for (const op of ops) {
    const result = await send(op).catch(() => ({ ok: false as const, retry: true, error: 'red' }))
    if (result.ok) sent += 1
    else console.warn('No se pudo subir un lugar, recurso o transporte', result.error)
  }
  return sent
}

/**
 * Lo que contestó en la bienvenida (nombre, ocupación, sueño, horario y bloques fijos) sube
 * antes de traer nada: si no, al entrar con Google el servidor devolvería su perfil viejo y el
 * nombre de la cuenta de Google en lugar del que dijo. Solo tras una bienvenida en este
 * dispositivo (`onboardingToUpload`), para no pisar el perfil de alguien que ya tenía cuenta.
 */
export async function sendOnboarding(): Promise<boolean> {
  const store = useAppStore.getState()
  if (!store.onboardingToUpload) return false
  const client = await getSupabase()
  if (!client || !userId) return false
  const ops = stateToOps(synced(store), userId).filter(
    (op) => op.table === 'profiles' || op.table === 'availability' || op.table === 'fixed_blocks',
  )
  const send = supabaseSender(client)
  let ok = true
  for (const op of ops) {
    const result = await send(op).catch(() => ({ ok: false as const, retry: true, error: 'red' }))
    if (!result.ok) {
      ok = false
      console.warn('No se pudo subir lo de la bienvenida', result.error)
    }
  }
  if (ok) useAppStore.getState().setOnboardingToUpload(false)
  return ok
}

async function onSession(session: Session | null) {
  if (!session) {
    userId = null
    unsubscribeStore?.()
    unsubscribeStore = null
    return
  }
  // La cuenta es obligatoria (decisión del 30 de noviembre de 2026): una sesión de prueba
  // anónima ya no deja usar la app. En "Entrar" puede vincular Google, Apple o su correo y
  // conserva lo que hizo (es el mismo usuario).
  if (session.user.is_anonymous) {
    if (useAppStore.getState().authed) useAppStore.getState().signOut()
    return
  }
  if (userId === session.user.id) return
  userId = session.user.id
  useChatStore.getState().claim(userId)
  const store = useAppStore.getState()
  store.signIn(session.user.email ?? store.user.email)
  if (!alreadyMigrated(userId)) {
    await migrateLocal(synced(useAppStore.getState()), userId, outbox)
  }
  await sendReferences()
  await sendOnboarding()
  await pullFromServer()
  watchStore()
  scheduleFlush(0)
  // La frase de la bienvenida con varias tareas: Haiku la revisa ya con sesión. Lo que cambie
  // se sube solo porque el store ya se está vigilando.
  if (useAppStore.getState().pendingPhrase) {
    const { reviewOnboardingPhrase } = await import('../onboardingReview')
    await reviewOnboardingPhrase(session.user.id).catch(() => undefined)
  }
}

let started = false

/** Arranca la sincronización. Se llama una vez desde main.tsx en modo nube. */
export async function startCloudSync(): Promise<void> {
  if (!CLOUD_ENABLED || started) return
  started = true
  const client = await getSupabase()
  if (!client) return
  const { data } = await client.auth.getSession()
  await onSession(data.session)
  await onAuthChange((event, session) => {
    if (event === 'SIGNED_OUT') {
      void onSession(null)
      useAppStore.getState().signOut()
      return
    }
    if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'USER_UPDATED') void onSession(session)
  })
  window.addEventListener('online', () => {
    outbox.wake()
    scheduleFlush(0)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    // Primero lo que Aura notó en la madrugada; luego se manda lo pendiente (así no se pisa).
    void refreshMemoryFromServer().finally(() => scheduleFlush(0))
  })
}

let memoryCheckedAt = 0

/**
 * Lo que dejó el repaso nocturno (docs/17 §3.2): si el servidor repasó la memoria después de la
 * última vez que se trajo, se adopta su lista (y su resumen, si es más nuevo). Como mucho cada 3 h.
 */
export async function refreshMemoryFromServer(force = false): Promise<boolean> {
  if (!userId || (!force && Date.now() - memoryCheckedAt < 3 * 3_600_000)) return false
  memoryCheckedAt = Date.now()
  const client = await getSupabase()
  if (!client) return false
  const { data, error } = await client
    .from('preferences')
    .select('aura_memory, aura_summary, aura_reviewed_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (error || !data) return false
  const row = data as Pick<PreferencesRow, 'aura_memory' | 'aura_summary' | 'aura_reviewed_at'>
  const profile = useAppStore.getState().profile
  if (!row.aura_reviewed_at || (profile.memoryReviewedAt && row.aura_reviewed_at <= profile.memoryReviewedAt)) return false
  const newerSummary = row.aura_summary?.text && (!profile.conversationSummary || row.aura_summary.updatedAt > profile.conversationSummary.updatedAt)
  // "Lo que hizo Aura": lo que notó en su repaso de la madrugada.
  const known = new Set((profile.memories ?? []).map((memory) => memory.id))
  const noticed = (Array.isArray(row.aura_memory) ? row.aura_memory : []).filter((memory) => memory.source === 'notado' && !known.has(memory.id))
  if (noticed.length) logActivity('repaso', `En mi repaso de la madrugada noté: ${noticed.map((memory) => memory.text).join(' · ')}`)
  useAppStore.getState().setProfile({
    memoryReviewedAt: row.aura_reviewed_at,
    ...(Array.isArray(row.aura_memory) ? { memories: row.aura_memory } : {}),
    ...(newerSummary && row.aura_summary ? { conversationSummary: row.aura_summary } : {}),
  })
  return true
}

export function currentCloudUserId(): string | null {
  return userId
}
