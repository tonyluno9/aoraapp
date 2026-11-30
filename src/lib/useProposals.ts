import { useMemo } from 'react'
import { planContextFrom, useAppStore, useVisibleTasks } from '@/store/useAppStore'
import { logActivity, useActivityStore } from '@/store/useActivityStore'
import { describeProposal, findProposals, type Proposal } from './proposals'

/**
 * Las propuestas de Aura para tu agenda (docs/17 §3.4) y cómo aprobarlas o descartarlas. Nada
 * se mueve sin tu aprobación; lo aprobado queda en "Lo que hizo Aura" y se puede deshacer.
 */
export function useProposals(): {
  proposals: Proposal[]
  approve: (proposal: Proposal) => () => void
  dismiss: (proposal: Proposal) => void
} {
  const tasks = useVisibleTasks()
  const availability = useAppStore((state) => state.availability)
  const profile = useAppStore((state) => state.profile)
  const dayConstraints = useAppStore((state) => state.dayConstraints)
  const dismissed = useActivityStore((state) => state.dismissed)

  const proposals = useMemo(() => {
    const now = new Date()
    return findProposals(tasks, planContextFrom(useAppStore.getState(), now), now, new Set(dismissed))
    // planContextFrom lee el estado actual; estas dependencias son las que cambian el resultado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, availability, profile, dayConstraints, dismissed])

  const approve = (proposal: Proposal) => {
    const store = useAppStore.getState()
    const task = store.tasks.find((item) => item.id === proposal.taskId)
    const previous = task?.scheduledAt ?? null
    store.updateTask(proposal.taskId, { scheduledAt: proposal.to, status: 'programada' })
    logActivity('propuesta', `Moví ${describeProposal(proposal)} (lo aprobaste)`)
    return () => {
      useAppStore.getState().updateTask(proposal.taskId, { scheduledAt: previous })
      logActivity('propuesta', `Regresé "${proposal.title}" como estaba`)
    }
  }
  const dismiss = (proposal: Proposal) => useActivityStore.getState().dismiss(proposal.id)

  return { proposals, approve, dismiss }
}
