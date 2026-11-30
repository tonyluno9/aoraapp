import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Pause, Play, Target, Trash2 } from 'lucide-react'
import { Screen } from '@/components/layout/Screen'
import { Button, Card, Input, Modal } from '@/components/ui'
import { GoalBar, progressRatio } from '@/components/goals/GoalsCard'
import { useAppStore } from '@/store/useAppStore'
import { describeGoal, goalProgress, goalSessions, parseGoal } from '@/lib/goals'
import { createGoal, removeGoal, setGoalStatus } from '@/lib/goalEngine'
import { formatTime, toDate } from '@/lib/dates'
import type { Goal } from '@/lib/types'

/**
 * Metas (docs/17 §3.3): lo que quieres lograr y cómo vas. AORA agenda cada semana las sesiones
 * que faltan, sin chocar con nada ni con tu sueño, y vuelve a acomodar las que no se hicieron.
 */
export function GoalsScreen() {
  const goals = useAppStore((state) => state.profile.goals ?? [])
  const tasks = useAppStore((state) => state.tasks)
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(() => params.get('nueva') ?? '')
  const [message, setMessage] = useState<string | null>(null)
  const [removing, setRemoving] = useState<Goal | null>(null)
  const now = new Date()
  const draft = useMemo(() => (text.trim().length >= 3 ? parseGoal(text) : null), [text])

  const active = goals.filter((goal) => goal.status === 'activa')
  const others = goals.filter((goal) => goal.status !== 'activa')

  const create = () => {
    if (!draft) return
    const created = createGoal(draft)
    const placed = created.plan.tasks.length
    setMessage(
      placed
        ? `Listo: agendé ${placed === 1 ? 'una sesión' : `${placed} sesiones`} de "${created.goal.title}" esta semana.`
        : `Listo: "${created.goal.title}" empieza la próxima semana (esta ya no hay huecos).`,
    )
    setText('')
    if (params.has('nueva')) setParams({}, { replace: true })
  }

  return (
    <Screen>
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h2 className="text-title font-medium tracking-[-0.03em] text-text">Tus metas</h2>
          <p className="text-aux text-muted">
            Dime qué quieres lograr y cada semana te agendo lo que falta. Si un día no se pudo, lo vuelvo a acomodar.
          </p>
        </header>

        <Card className="flex flex-col gap-3">
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              create()
            }}
          >
            <label className="flex flex-col gap-1.5">
              <span className="text-aux text-text">¿Qué quieres lograr?</span>
              <Input value={text} onChange={(event) => setText(event.target.value)} placeholder="Ir al gym 3 veces por semana" maxLength={160} />
            </label>
            <p className="text-micro text-muted">
              {draft
                ? `Así queda: ${describeGoal(draft)}.`
                : 'Puedes decir cuántas veces por semana, cuánto tiempo y para cuándo: «aprobar cálculo para el 12 de diciembre, 10 horas en total».'}
            </p>
            <Button type="submit" variant="primary" disabled={!draft} className="self-start">
              <Target size={16} aria-hidden="true" />
              Crear meta
            </Button>
          </form>
          {message && (
            <p role="status" className="border-t border-line pt-3 text-aux text-text">
              {message}
            </p>
          )}
        </Card>

        {active.length === 0 && others.length === 0 ? (
          <p className="text-aux text-muted">Aún no tienes metas. También se las puedes decir a Aura.</p>
        ) : null}

        {active.map((goal) => {
          const progress = goalProgress(goal, tasks, now)
          const next = goalSessions(goal, tasks)
            .filter((task) => task.status !== 'completada' && task.scheduledAt && toDate(task.scheduledAt).getTime() >= now.getTime())
            .sort((a, b) => (a.scheduledAt as string).localeCompare(b.scheduledAt as string))
            .slice(0, 3)
          return (
            <Card key={goal.id} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-body font-medium text-text">{goal.title}</span>
                  <span className="text-micro text-muted">{describeGoal(goal).replace(`${goal.title}: `, '')}</span>
                </span>
                <span className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    aria-label={`Pausar ${goal.title}`}
                    onClick={() => setGoalStatus(goal.id, 'pausada')}
                    className="flex h-10 w-10 items-center justify-center rounded-button text-muted transition-colors duration-150 ease-out hover:bg-elevated hover:text-text"
                  >
                    <Pause size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Borrar ${goal.title}`}
                    onClick={() => setRemoving(goal)}
                    className="flex h-10 w-10 items-center justify-center rounded-button text-muted transition-colors duration-150 ease-out hover:bg-elevated hover:text-danger"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </span>
              </div>
              <GoalBar value={progressRatio(progress.done, progress.target, progress.doneMin, goal.totalMin)} warn={progress.missed > 0} />
              <p className="text-aux text-text">{progress.line}</p>
              {next.length > 0 && (
                <p className="text-micro text-muted">
                  Próximas:{' '}
                  {next
                    .map((task) => `${toDate(task.scheduledAt as string).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric' })} ${formatTime(task.scheduledAt as string)}`)
                    .join(' · ')}
                </p>
              )}
            </Card>
          )
        })}

        {others.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="text-aux font-medium text-muted">En pausa y cumplidas</h3>
            <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
              {others.map((goal) => (
                <li key={goal.id} className="flex min-h-[52px] items-center gap-3 px-4 py-2">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-aux text-text">{goal.title}</span>
                    <span className="text-micro text-muted">{goal.status === 'cumplida' ? 'Cumplida' : 'En pausa'}</span>
                  </span>
                  {goal.status === 'pausada' && (
                    <Button size="sm" variant="ghost" onClick={() => setGoalStatus(goal.id, 'activa')}>
                      <Play size={14} aria-hidden="true" />
                      Reanudar
                    </Button>
                  )}
                  <button
                    type="button"
                    aria-label={`Borrar ${goal.title}`}
                    onClick={() => setRemoving(goal)}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-button text-muted transition-colors duration-150 ease-out hover:bg-elevated hover:text-danger"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <Modal
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title={`¿Borrar "${removing?.title ?? ''}"?`}
        description="Se quitan sus sesiones que aún no pasan. Las que ya hiciste se quedan en tu historial."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (removing) removeGoal(removing.id)
                setRemoving(null)
              }}
            >
              Borrar meta
            </Button>
          </div>
        }
      >
        <span className="sr-only">Confirma para borrar la meta.</span>
      </Modal>
    </Screen>
  )
}
