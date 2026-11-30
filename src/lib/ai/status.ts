import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { devHeaders } from '../cloud/mode'
import type { AIAction, AIQuotaInfo } from '../../../supabase/functions/_shared/contracts.ts'

/**
 * Lo último que dijo el servidor sobre la cuota y los bloqueos. Sirve para mostrar el
 * medidor ("te quedan 2 de 3") y para no llamar a la IA cuando ya se sabe que no hay
 * cuota: el servidor manda siempre, esto solo ahorra una llamada inútil.
 */

/** Bolsa de cuota de cada acción (docs/04 §8; nombres del contrato). */
export const BUCKET_OF: Record<AIAction, string> = {
  interpret: 'frase',
  estimate: 'frase',
  ask: 'frase',
  profile_update: 'frase',
  aura: 'aura',
  replan: 'replan',
  analyze_day: 'analyze_day',
}

interface AIStatusState {
  quota: Record<string, AIQuotaInfo>
  /** ISO: hasta cuándo la IA está en pausa para esta persona. */
  blockedUntil: string | null
  recordQuota: (quota: AIQuotaInfo) => void
  recordExhausted: (bucket: string, resetsAt: string | undefined) => void
  recordBlocked: (retryAfterSeconds: number | undefined) => void
  reset: () => void
}

export const useAIStatus = create<AIStatusState>()(
  persist(
    (set) => ({
      quota: {},
      blockedUntil: null,
      recordQuota: (quota) => set((state) => ({ quota: { ...state.quota, [quota.bucket]: quota } })),
      recordExhausted: (bucket, resetsAt) =>
        set((state) => ({
          quota: {
            ...state.quota,
            [bucket]: {
              bucket,
              remaining: 0,
              resets_at: resetsAt ?? new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            },
          },
        })),
      recordBlocked: (retryAfterSeconds) =>
        set({ blockedUntil: new Date(Date.now() + (retryAfterSeconds ?? 15 * 60) * 1000).toISOString() }),
      reset: () => set({ quota: {}, blockedUntil: null }),
    }),
    { name: 'aoraa-ai', version: 1 },
  ),
)

export type QuotaCheck = { ok: true } | { ok: false; reason: 'quota_exceeded' | 'blocked'; resetsAt?: string }

/** ¿Vale la pena llamar? Una cuota en 0 que ya se renovó vuelve a permitir. */
export function checkQuota(
  action: AIAction,
  state: Pick<AIStatusState, 'quota' | 'blockedUntil'>,
  now: Date = new Date(),
): QuotaCheck {
  // Pruebas del dueño sin límite (solo en desarrollo, con VITE_DEV_QUOTA_TOKEN): el servidor decide.
  if (Object.keys(devHeaders()).length) return { ok: true }
  if (state.blockedUntil && new Date(state.blockedUntil).getTime() > now.getTime()) {
    return { ok: false, reason: 'blocked', resetsAt: state.blockedUntil }
  }
  const quota = state.quota[BUCKET_OF[action]]
  if (quota && quota.remaining <= 0 && new Date(quota.resets_at).getTime() > now.getTime()) {
    return { ok: false, reason: 'quota_exceeded', resetsAt: quota.resets_at }
  }
  return { ok: true }
}

/** Lo que queda en la bolsa de una acción, si se sabe (y no se ha renovado). */
export function remainingFor(
  action: AIAction,
  state: Pick<AIStatusState, 'quota'>,
  now: Date = new Date(),
): number | null {
  const quota = state.quota[BUCKET_OF[action]]
  if (!quota) return null
  if (new Date(quota.resets_at).getTime() <= now.getTime()) return null
  return quota.remaining
}
