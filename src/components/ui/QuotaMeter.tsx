import { useAppStore } from '@/store/useAppStore'
import { useAIStatus } from '@/lib/ai/status'
import { BUCKET_LABEL, PERIOD_LABEL, PLAN_LIMITS, type QuotaBucket } from '@/lib/plans'
import { CLOUD_ENABLED } from '@/lib/cloud/mode'
import { cn } from '@/lib/cn'

export interface QuotaState {
  remaining: number
  limit: number
  period: keyof typeof PERIOD_LABEL
  /** false: el servidor todavía no dijo cuánto queda (se asume completo). */
  known: boolean
  resetsAt: string | null
}

/** Lo que queda de una bolsa de IA, con el tope del plan de la persona. */
export function useQuota(bucket: QuotaBucket, now: Date = new Date()): QuotaState {
  const plan = useAppStore((state) => state.user.plan)
  const quota = useAIStatus((state) => state.quota[bucket])
  const { limit, period } = PLAN_LIMITS[plan][bucket]
  const fresh = quota && new Date(quota.resets_at).getTime() > now.getTime()
  return {
    remaining: fresh ? Math.max(0, Math.min(limit, quota.remaining)) : limit,
    limit,
    period,
    known: Boolean(fresh),
    resetsAt: fresh ? quota.resets_at : null,
  }
}

interface QuotaMeterProps {
  bucket?: QuotaBucket
  /** Una sola línea (Inicio y hoja de captura). */
  compact?: boolean
  /** Muestra el medidor aunque la app esté en modo local (Ajustes → Plan). */
  always?: boolean
  className?: string
}

/**
 * "IA hoy: ●●○ te quedan 2 de 3" (docs/09 §4.1 y §11). Solo en Gratis, salvo en Ajustes.
 * En modo local no hay IA, así que no se menciona.
 */
export function QuotaMeter({ bucket = 'frase', compact = false, always = false, className }: QuotaMeterProps) {
  const plan = useAppStore((state) => state.user.plan)
  const quota = useQuota(bucket)
  if (!always && (!CLOUD_ENABLED || plan !== 'gratis')) return null

  const { remaining, limit, period } = quota
  const label = `${BUCKET_LABEL[bucket]} ${PERIOD_LABEL[period]}`
  const text =
    remaining === 0
      ? `ya no te quedan ${PERIOD_LABEL[period]}`
      : `te ${remaining === 1 ? 'queda' : 'quedan'} ${remaining} de ${limit}`
  const dots = limit <= 5

  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={limit}
      aria-valuenow={remaining}
      aria-valuetext={`${remaining} de ${limit}`}
      className={cn('flex items-center gap-3', compact ? 'text-micro' : 'text-aux', className)}
    >
      <span className={cn('shrink-0', compact ? 'text-muted' : 'min-w-0 flex-1 text-text')}>
        {compact ? (bucket === 'frase' ? 'IA hoy' : label) : label}
      </span>
      {dots ? (
        <span className="flex items-center gap-1" aria-hidden="true">
          {Array.from({ length: limit }, (_, index) => (
            <span
              key={index}
              className={cn(
                'h-2 w-2 rounded-full border',
                index < remaining ? 'border-accent bg-accent' : 'border-lineStrong bg-transparent',
              )}
            />
          ))}
        </span>
      ) : (
        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-line" aria-hidden="true">
          <span
            className={cn('block h-full rounded-full', remaining === 0 ? 'bg-warn' : 'bg-accent')}
            style={{ width: `${(remaining / limit) * 100}%` }}
          />
        </span>
      )}
      <span className={cn('tabular-nums', remaining === 0 ? 'text-warn' : 'text-muted')}>{text}</span>
    </div>
  )
}
