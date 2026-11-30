import { Link } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import { Button, useToast } from '@/components/ui'
import { useProposals } from '@/lib/useProposals'
import { describeProposal } from '@/lib/proposals'
import { cn } from '@/lib/cn'

/**
 * "Aura propone" (docs/17 §3.4): cuando algo cambió (un evento nuevo choca, algo quedó sin
 * hacer), Aura propone dónde ponerlo y espera tu aprobación. Solo aparece si hay algo.
 */
export function ProposalsCard({ className, limit = 3 }: { className?: string; limit?: number }) {
  const { proposals, approve, dismiss } = useProposals()
  const toast = useToast()
  if (!proposals.length) return null
  const shown = proposals.slice(0, limit)

  const approveOne = (index: number) => {
    const undo = approve(shown[index])
    toast({ message: `Listo: ${describeProposal(shown[index])}`, actionLabel: 'Deshacer', onAction: undo })
  }
  const approveAll = () => {
    const undos = shown.map((proposal) => approve(proposal))
    toast({
      message: `Listo: moví ${shown.length === 1 ? 'una tarea' : `${shown.length} tareas`}`,
      actionLabel: 'Deshacer',
      onAction: () => [...undos].reverse().forEach((undo) => undo()),
    })
  }

  return (
    <section aria-labelledby="proposals-title" className={cn('flex flex-col gap-3 rounded-card border border-accent/40 bg-surface p-4', className)}>
      <div className="flex items-start gap-3">
        <Sparkles size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 id="proposals-title" className="text-aux font-medium text-text">
            Aura propone {proposals.length === 1 ? 'un cambio' : `${proposals.length} cambios`}
          </h3>
          <p className="text-micro text-muted">Algo cambió en tu agenda. No muevo nada sin que lo apruebes.</p>
        </div>
      </div>
      <ul className="flex flex-col divide-y divide-line">
        {shown.map((proposal, index) => (
          <li key={proposal.id} className="flex flex-col gap-2 py-2.5 first:pt-0">
            <span className="text-aux text-text">{describeProposal(proposal)}</span>
            <span className="text-micro text-muted">{proposal.reason}</span>
            <span className="flex gap-2">
              <Button size="sm" variant="primary" onClick={() => approveOne(index)}>
                Aprobar
              </Button>
              <Button size="sm" variant="ghost" onClick={() => dismiss(proposal)}>
                No, déjala
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
        {shown.length > 1 ? (
          <Button size="sm" onClick={approveAll}>
            Aprobar {shown.length === proposals.length ? 'todo' : `estos ${shown.length}`}
          </Button>
        ) : (
          <span />
        )}
        <Link to="/aura" className="text-micro text-muted underline underline-offset-4 hover:text-text">
          Lo que hizo Aura
        </Link>
      </div>
    </section>
  )
}
