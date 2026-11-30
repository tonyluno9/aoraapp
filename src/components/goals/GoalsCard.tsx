import { Link } from 'react-router-dom'
import { Target } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { goalProgress } from '@/lib/goals'
import { cn } from '@/lib/cn'

/** Avance de 0 a 1 para la barra: hechas de la semana, o el tiempo hecho de un proyecto con total. */
export function progressRatio(done: number, target: number, doneMin: number, totalMin?: number): number {
  if (totalMin) return Math.min(1, doneMin / totalMin)
  return target > 0 ? Math.min(1, done / target) : 1
}

/** Una barra delgada del color de la app (o de aviso si hay sesiones sin hacer). */
export function GoalBar({ value, warn = false }: { value: number; warn?: boolean }) {
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-line" aria-hidden="true">
      <span
        className={cn('block h-full rounded-full transition-[width] duration-300 ease-out', warn ? 'bg-warn' : 'bg-accent')}
        style={{ width: `${Math.round(value * 100)}%` }}
      />
    </span>
  )
}

/** Inicio → "Tus metas" (docs/17 §3.3): hasta tres metas activas con su avance de la semana. */
export function GoalsCard({ className }: { className?: string }) {
  const goals = useAppStore((state) => state.profile.goals ?? [])
  const tasks = useAppStore((state) => state.tasks)
  const active = goals.filter((goal) => goal.status === 'activa')
  const now = new Date()

  return (
    <section aria-labelledby="goals-title" className={cn('flex flex-col gap-3', className)}>
      <div className="flex items-center justify-between gap-3">
        <h3 id="goals-title" className="text-body font-medium text-text">
          Tus metas
        </h3>
        <Link
          to="/metas"
          className="flex min-h-[40px] items-center rounded-button px-2 text-aux text-muted underline decoration-lineStrong underline-offset-4 transition-colors duration-150 ease-out hover:text-accent hover:decoration-accent"
        >
          {active.length ? 'Ver metas' : 'Crear una'}
        </Link>
      </div>
      {active.length === 0 ? (
        <Link
          to="/metas"
          className="flex items-start gap-3 rounded-card border border-dashed border-lineStrong p-4 text-left transition-colors duration-150 ease-out hover:border-accent"
        >
          <Target size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="flex flex-col gap-0.5">
            <span className="text-aux text-text">Ponte una meta y yo la agendo cada semana</span>
            <span className="text-micro text-muted">Dile a Aura: «quiero ir al gym 3 veces por semana».</span>
          </span>
        </Link>
      ) : (
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {active.slice(0, 3).map((goal) => {
            const progress = goalProgress(goal, tasks, now)
            return (
              <li key={goal.id}>
                <Link to="/metas" className="flex flex-col gap-2 px-4 py-3 transition-colors duration-150 ease-out hover:bg-elevated">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-aux text-text">{goal.title}</span>
                    <span className="measured shrink-0 text-micro text-muted">
                      {goal.totalMin ? `${Math.round(progressRatio(0, 0, progress.doneMin, goal.totalMin) * 100)} %` : `${progress.done}/${progress.target}`}
                    </span>
                  </span>
                  <GoalBar value={progressRatio(progress.done, progress.target, progress.doneMin, goal.totalMin)} warn={progress.missed > 0} />
                  <span className="text-micro text-muted">{progress.line}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
