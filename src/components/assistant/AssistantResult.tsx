import { useNavigate } from 'react-router-dom'
import { Button, Card, useToast } from '@/components/ui'
import { useAppStore, planContextFrom } from '@/store/useAppStore'
import { proposalToTask, type AssistantOutcome } from '@/lib/ai/router'
import { verifyProposal } from '@/lib/ai/askRules'
import { describeChange } from '@/lib/ai/replanRules'
import { formatLongDate, formatTime } from '@/lib/dates'
import { AIBadge } from './AIBadge'

interface AssistantResultProps {
  outcome: AssistantOutcome
  /** Se llama después de aplicar o agregar (para cerrar o limpiar). */
  onDone?: () => void
}

/**
 * Respuesta del asistente: una pregunta ("¿me cabe…?") o una reorganización. Nada se
 * guarda hasta que la persona toca "Aplicar" o "Agregar", y antes se revisa con el motor.
 */
export function AssistantResult({ outcome, onDone }: AssistantResultProps) {
  const toast = useToast()
  const navigate = useNavigate()
  const addTask = useAppStore((state) => state.addTask)
  const applySchedulePatch = useAppStore((state) => state.applySchedulePatch)

  if (outcome.kind === 'blocked' || outcome.kind === 'none') {
    return (
      <p role="status" className="text-aux text-warn">
        {outcome.message}
      </p>
    )
  }

  const badge = outcome.source === 'ia' ? 'con_ia' : 'sin_ia'

  if (outcome.kind === 'ask') {
    const add = () => {
      if (!outcome.proposal) return
      const state = useAppStore.getState()
      const check = verifyProposal(outcome.proposal, state.tasks, planContextFrom(state, new Date()))
      if (!check.ok) {
        toast({ message: check.reason, tone: 'warn' })
        return
      }
      addTask(proposalToTask(outcome.proposal))
      toast({ message: `Agregué "${outcome.proposal.title}"`, actionLabel: 'Ver semana', onAction: () => navigate('/semana') })
      onDone?.()
    }
    return (
      <Card className="flex flex-col gap-3" aria-live="polite">
        <div className="flex flex-wrap items-center gap-2">
          <AIBadge kind={badge} />
        </div>
        <p className="text-body text-text">{outcome.answer}</p>
        {outcome.notice && <p className="text-aux text-warn">{outcome.notice}</p>}
        {outcome.proposal && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-aux text-muted">
              {outcome.proposal.title} · {formatLongDate(outcome.proposal.scheduledAt)} ·{' '}
              {formatTime(outcome.proposal.scheduledAt)}
            </p>
            <Button size="sm" variant="primary" onClick={add}>
              Agregar a mi semana
            </Button>
          </div>
        )}
      </Card>
    )
  }

  const result = outcome.outcome
  const apply = () => {
    if (!result) return
    const previous = applySchedulePatch({
      tasks: result.tasks,
      profile: result.profile,
      dayConstraints: result.dayConstraints,
    })
    toast({
      message: result.changes.length > 0 ? `Reacomodé ${result.changes.length} ${result.changes.length === 1 ? 'tarea' : 'tareas'}` : 'Guardé tu preferencia',
      actionLabel: 'Deshacer',
      onAction: () => applySchedulePatch(previous),
    })
    onDone?.()
  }

  return (
    <Card className="flex flex-col gap-3" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2">
        <AIBadge kind={badge} />
      </div>
      {result ? (
        <>
          <p className="text-body text-text">{result.explanation}</p>
          {result.changes.length > 0 && (
            <ul className="flex flex-col gap-1 text-aux text-muted">
              {result.changes.slice(0, 12).map((change) => (
                <li key={change.taskId}>{describeChange(change)}</li>
              ))}
              {result.changes.length > 12 && <li>y {result.changes.length - 12} más…</li>}
            </ul>
          )}
          {result.conflicts.length > 0 && (
            <ul className="flex flex-col gap-1 text-aux text-warn">
              {result.conflicts.slice(0, 5).map((conflict) => (
                <li key={conflict}>{conflict}</li>
              ))}
            </ul>
          )}
          {outcome.clarification && <p className="text-aux text-muted">{outcome.clarification}</p>}
          <div className="flex justify-end">
            <Button size="sm" variant="primary" onClick={apply}>
              Aplicar
            </Button>
          </div>
        </>
      ) : (
        <p className="text-aux text-warn">{outcome.clarification ?? outcome.notice}</p>
      )}
      {result && outcome.notice && <p className="text-aux text-warn">{outcome.notice}</p>}
    </Card>
  )
}
