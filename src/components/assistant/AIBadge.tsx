import { Sparkles, TriangleAlert } from 'lucide-react'
import type { AIAction } from '../../../supabase/functions/_shared/contracts.ts'
import { Chip } from '@/components/ui'
import { remainingFor, useAIStatus } from '@/lib/ai/status'

export type BadgeKind = 'sin_ia' | 'con_ia' | 'revisar'

/** "Entendido sin IA", "✦ Revisado con IA" o "Revisa lo marcado" (docs/09 §5.2). */
export function AIBadge({ kind }: { kind: BadgeKind }) {
  if (kind === 'con_ia') {
    return (
      <Chip tone="accent">
        <Sparkles size={12} aria-hidden="true" />
        Revisado con IA
      </Chip>
    )
  }
  if (kind === 'revisar') {
    return (
      <Chip tone="warn">
        <TriangleAlert size={12} aria-hidden="true" />
        Revisa lo marcado
      </Chip>
    )
  }
  return <Chip>Entendido sin IA</Chip>
}

const UNIT: Partial<Record<AIAction, [string, string, string]>> = {
  interpret: ['frase con IA', 'frases con IA', 'hoy'],
  replan: ['reorganización con IA', 'reorganizaciones con IA', 'esta semana'],
}

/** "IA hoy: te quedan 2 frases" (solo si el servidor ya dijo cuántas quedan). */
export function QuotaNote({ action = 'interpret' }: { action?: AIAction }) {
  const quota = useAIStatus((state) => state.quota)
  const remaining = remainingFor(action, { quota })
  if (remaining === null) return null
  const [one, many, when] = UNIT[action] ?? UNIT.interpret!
  return (
    <p className="text-micro text-muted" role="status">
      {remaining <= 0
        ? `Ya no te quedan ${many} ${when}.`
        : `IA ${when}: te ${remaining === 1 ? 'queda' : 'quedan'} ${remaining} ${remaining === 1 ? one : many}.`}
    </p>
  )
}
