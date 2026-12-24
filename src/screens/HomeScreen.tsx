import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, Sparkles } from 'lucide-react'
import { Screen } from '@/components/layout/Screen'
import { CaptureHero } from '@/components/capture/CaptureHero'
import { WeekPulse } from '@/components/brand/WeekPulse'
import { NextUpCard } from '@/components/task/NextUpCard'
import { GoalsCard } from '@/components/goals/GoalsCard'
import { ProposalsCard } from '@/components/aura/ProposalsCard'
import { TaskList } from '@/components/task/TaskList'
import { Button, Skeleton } from '@/components/ui'
import { useAppStore, useVisibleTasks } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'
import { useTaskActions } from '@/lib/useTaskActions'
import { useSkeleton } from '@/lib/useSkeleton'
import { usePlanContext } from '@/lib/usePlanContext'
import { computeDayCapacity, sleepStatus, tasksOfDay } from '@/lib/capacity'
import { nextUp } from '@/lib/dayPlan'
import { unplacedTasks, weekSummary } from '@/lib/weekInsights'
import { DEMO_DICTATION } from '@/lib/fakeAI'
import { addDays, dayKey, formatLongDate, greeting, startOfDay } from '@/lib/dates'

/**
 * Resumen (antes Inicio, docs/09 §4): primero la captura (micrófono grande y caja para escribir), luego el
 * tablero de la semana, lo que sigue (máximo dos) y la lista de hoy plegada.
 *
 * Captura y semana son una sola superficie partida por una línea fina; lo que sigue se lee
 * como un horario, con la hora en la columna de la izquierda.
 */
export function HomeScreen() {
  const loading = useSkeleton()
  const tasks = useVisibleTasks()
  const availability = useAppStore((state) => state.availability)
  const user = useAppStore((state) => state.user)
  const places = useAppStore((state) => state.places)
  const profile = useAppStore((state) => state.profile)
  const sleepLogs = useAppStore((state) => state.sleepLogs)
  const startCapture = useUIStore((state) => state.startCapture)
  const { complete, postpone } = useTaskActions()
  const { plan, capacity: capacityOptions } = usePlanContext()

  const now = useMemo(() => new Date(), [])
  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) =>
        computeDayCapacity(addDays(startOfDay(now), index), tasks, availability, capacityOptions),
      ),
    [now, tasks, availability, capacityOptions],
  )
  const sleep = useMemo(() => sleepStatus(sleepLogs, profile, now), [sleepLogs, profile, now])
  const summary = useMemo(
    () => weekSummary(days, sleep, unplacedTasks(tasks).length, now),
    [days, sleep, tasks, now],
  )
  const upcoming = useMemo(() => nextUp(new Date(), tasks, plan, 2), [tasks, plan])
  const todayTasks = tasksOfDay(now, tasks)
  const doneToday = todayTasks.filter((task) => task.status === 'completada').length
  const firstName = user.name.split(' ')[0]
  const empty = tasks.length === 0

  return (
    <Screen wide className="max-w-5xl">
      <div className="flex flex-col gap-6 nav:gap-8">
        <header className="flex flex-col gap-1 nav:flex-row nav:items-baseline nav:justify-between nav:gap-6">
          <h2 className="text-title font-medium tracking-[-0.03em] text-text">
            {greeting(now)}
            {firstName ? `, ${firstName}` : ''}
          </h2>
          <p className="text-aux text-muted">{formatLongDate(now)}</p>
        </header>

        {/* Una superficie, dos paneles: las líneas entre ellos son el fondo `line` asomando por el `gap-px`. */}
        <div className="grid gap-px overflow-hidden rounded-card border border-line bg-line nav:grid-cols-12">
          <CaptureHero className="nav:col-span-5" />
          {loading ? (
            <div className="bg-surface p-5 nav:col-span-7">
              <Skeleton className="h-[300px] w-full" />
            </div>
          ) : (
            <WeekPulse days={days} summary={summary} today={now} className="nav:col-span-7" />
          )}
        </div>

        {!loading && <ProposalsCard />}

        <div className="grid gap-6 nav:grid-cols-12 nav:items-start">
          <section data-tour="lo-que-sigue" aria-labelledby="next-title" className="flex flex-col gap-3 nav:col-span-7">
            <h3 id="next-title" className="flex min-h-[40px] items-center text-body font-medium text-text">
              Lo que sigue
            </h3>
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : empty ? (
              <div className="flex flex-col items-start gap-3 rounded-card border border-dashed border-lineStrong p-5">
                <p className="text-body text-text">Dime qué tienes esta semana</p>
                <p className="text-aux text-muted">
                  Habla como le hablarías a un amigo: «el viernes entrego el reporte y el martes voy al dentista a las 4».
                </p>
                <Button
                  size="sm"
                  onClick={() => startCapture({ mode: 'texto', text: DEMO_DICTATION, autorun: true })}
                >
                  <Sparkles size={14} aria-hidden="true" />
                  Probar con un ejemplo
                </Button>
              </div>
            ) : upcoming.length === 0 ? (
              <p className="rounded-card border border-line bg-surface p-4 text-aux text-muted">
                No tienes nada más por hoy ni en los próximos días. Lo que captures aparecerá aquí.
              </p>
            ) : (
              <ol className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
                {upcoming.map((item) => (
                  <li key={item.task.id}>
                    <NextUpCard item={item} places={places} now={new Date()} />
                  </li>
                ))}
              </ol>
            )}
            {!loading && <GoalsCard className="pt-3" />}
          </section>

          <section aria-labelledby="today-title" className="flex flex-col gap-3 nav:col-span-5">
            <div className="flex items-center justify-between gap-3">
              <h3 id="today-title" className="text-body font-medium text-text">
                Hoy
              </h3>
              <Link
                to={`/dia/${dayKey(now)}`}
                className="flex min-h-[40px] items-center rounded-button px-2 text-aux text-muted underline decoration-lineStrong underline-offset-4 transition-colors duration-150 ease-out hover:text-accent hover:decoration-accent"
              >
                Ver el día
              </Link>
            </div>
            {loading ? (
              <Skeleton className="h-14 w-full" />
            ) : todayTasks.length === 0 ? (
              <p className="rounded-card border border-line bg-surface p-4 text-aux text-muted">
                {days[0].availableMin === 0 ? 'Hoy no tienes horario disponible. Disfrútalo.' : 'Nada agendado para hoy.'}
              </p>
            ) : (
              <details className="group overflow-hidden rounded-card border border-line bg-surface">
                <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 text-aux text-text transition-colors duration-150 ease-out hover:bg-elevated focus-visible:ring-inset focus-visible:ring-offset-0 [&::-webkit-details-marker]:hidden">
                  <span>
                    <span className="measured">{todayTasks.length}</span>{' '}
                    {todayTasks.length === 1 ? 'tarea' : 'tareas'}, <span className="measured">{doneToday}</span>{' '}
                    {doneToday === 1 ? 'hecha' : 'hechas'}
                  </span>
                  <span className="flex items-center gap-1 text-muted">
                    <span className="group-open:hidden">Ver lista</span>
                    <span className="hidden group-open:inline">Ocultar</span>
                    <ChevronDown
                      size={14}
                      aria-hidden="true"
                      className="transition-transform duration-150 ease-out group-open:rotate-180"
                    />
                  </span>
                </summary>
                <div className="border-t border-line p-3">
                  <TaskList tasks={todayTasks} onComplete={complete} onPostpone={postpone} />
                </div>
              </details>
            )}
          </section>
        </div>
      </div>
    </Screen>
  )
}
