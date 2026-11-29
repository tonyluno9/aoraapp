import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronLeft, ChevronRight, TriangleAlert, Wand2 } from 'lucide-react'
import { Screen } from '@/components/layout/Screen'
import { WeekGrid } from '@/components/calendar/WeekGrid'
import { WeekStrip } from '@/components/calendar/WeekStrip'
import { Button, Card, EmptyState, Skeleton, useToast } from '@/components/ui'
import { useAppStore, useVisibleTasks } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'
import { AssistantBox } from '@/components/assistant/AssistantBox'
import { useSkeleton } from '@/lib/useSkeleton'
import { useIsDesktop } from '@/lib/useMediaQuery'
import { usePlanContext } from '@/lib/usePlanContext'
import { computeDayCapacity } from '@/lib/capacity'
import { findTimeClash } from '@/lib/scheduler'
import {
  DAY_NAME,
  addDays,
  dayKey,
  formatLongDate,
  formatTime,
  isSameDate,
  startOfDay,
  toDate,
  weekDates,
  weekStart,
} from '@/lib/dates'
import { cn } from '@/lib/cn'

export function WeekScreen() {
  const loading = useSkeleton()
  const toast = useToast()
  const navigate = useNavigate()
  const isDesktop = useIsDesktop()
  const tasks = useVisibleTasks()
  const allTasks = useAppStore((state) => state.tasks)
  const availability = useAppStore((state) => state.availability)
  const places = useAppStore((state) => state.places)
  const moveTask = useAppStore((state) => state.moveTask)
  const startCapture = useUIStore((state) => state.startCapture)
  const { plan, capacity: capacityOptions } = usePlanContext()

  const [anchor, setAnchor] = useState(() => weekStart(new Date()))
  const [selected, setSelected] = useState(() => startOfDay(new Date()))
  // Lo que se pidió desde la paleta de comandos ("Pídele un cambio a tu semana").
  const request = useUIStore((state) => state.assistantRequest)
  const clearRequest = useUIStore((state) => state.clearAssistantRequest)
  const [assistantSeed, setAssistantSeed] = useState<{ text: string; at: number } | null>(null)
  const [assistantOpen, setAssistantOpen] = useState(false)
  useEffect(() => {
    if (!request) return
    setAssistantSeed(request)
    setAssistantOpen(true)
    clearRequest()
  }, [request, clearRequest])

  const days = useMemo(() => weekDates(anchor), [anchor])
  const capacities = useMemo(
    () => days.map((day) => computeDayCapacity(day, tasks, availability, capacityOptions)),
    [days, tasks, availability, capacityOptions],
  )
  const visibleIds = new Set(tasks.map((item) => item.id))
  const weekHasTasks = tasks.some((task) => task.scheduledAt && days.some((day) => isSameDate(task.scheduledAt as string, day)))

  const shiftWeek = (delta: number) => {
    setAnchor((value) => addDays(value, delta * 7))
    setSelected((value) => addDays(value, delta * 7))
  }

  const selectDay = (day: Date) => {
    setSelected(day)
    if (!days.some((item) => isSameDate(item, day))) setAnchor(weekStart(day))
  }

  // Deslizar a los lados cambia de día (móvil).
  const swipe = useRef<{ x: number; y: number } | null>(null)

  const onMove = (taskId: string, scheduledAtISO: string) => {
    const task = allTasks.find((item) => item.id === taskId)
    if (!task) return
    const previous = task.scheduledAt
    moveTask(taskId, scheduledAtISO)

    const nextTasks = allTasks.map((item) => (item.id === taskId ? { ...item, scheduledAt: scheduledAtISO } : item))
    const target = toDate(scheduledAtISO)
    const targetLoad = computeDayCapacity(target, nextTasks, availability, capacityOptions)
    const originLoad = previous ? computeDayCapacity(toDate(previous), nextTasks, availability, capacityOptions) : null

    const targetName = DAY_NAME[target.getDay()]
    const sameDay = previous ? isSameDate(previous, target) : false
    let message: string
    if (!originLoad) {
      message = `Movida al ${targetName} a las ${formatTime(target)}.`
    } else if (sameDay) {
      message = `Movida a las ${formatTime(target)}. El ${targetName} queda al ${targetLoad.percent}%.`
    } else {
      const originName = DAY_NAME[toDate(previous as string).getDay()]
      message = `Movida al ${targetName} a las ${formatTime(target)}. El ${originName} queda al ${originLoad.percent}% y el ${targetName} al ${targetLoad.percent}%.`
    }

    const clash = findTimeClash(
      scheduledAtISO,
      task.durationMin,
      nextTasks.filter((item) => item.id !== taskId && visibleIds.has(item.id)),
      availability,
    )
    if (clash) message = `${message} ${clash}`
    if (!isDesktop && !sameDay) setSelected(startOfDay(target))

    toast({
      message,
      actionLabel: 'Deshacer',
      onAction: () => moveTask(taskId, previous ?? scheduledAtISO),
    })
  }

  const selectedIndex = days.findIndex((day) => isSameDate(day, selected))
  const selectedCapacity = capacities[selectedIndex] ?? computeDayCapacity(selected, tasks, availability, capacityOptions)
  const rangeLabel = `${days[0].getDate()} al ${days[6].getDate()} de ${days[6].toLocaleDateString('es-MX', { month: 'long' })}`

  return (
    <Screen wide>
      <div className="flex flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-title font-medium text-text">Tu semana</h2>
            <p className="text-aux text-muted">
              Semana del {rangeLabel}.{' '}
              <span className="hidden nav:inline">Arrastra un bloque a otro día u hora; los fijos no se mueven.</span>
              <span className="nav:hidden">Mantén presionado un bloque para moverlo.</span>
            </p>
            <p id="week-move-hint" className="sr-only">
              Con el teclado: Alt más flechas arriba y abajo mueve 15 minutos; Alt más flechas izquierda y derecha cambia
              de día.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" iconOnly aria-label="Semana anterior" onClick={() => shiftWeek(-1)}>
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setAnchor(weekStart(new Date()))
                setSelected(startOfDay(new Date()))
              }}
            >
              Hoy
            </Button>
            <Button size="sm" iconOnly aria-label="Semana siguiente" onClick={() => shiftWeek(1)}>
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant={assistantOpen ? 'primary' : 'secondary'}
              aria-expanded={assistantOpen}
              aria-controls="week-assistant"
              onClick={() => setAssistantOpen((value) => !value)}
            >
              <Wand2 size={14} aria-hidden="true" />
              Reorganizar
            </Button>
          </div>
        </header>

        {assistantOpen && (
          <Card id="week-assistant">
            <AssistantBox
              key={assistantSeed?.at ?? 'inicio'}
              initialText={assistantSeed?.text ?? ''}
              autoFocus
            />
          </Card>
        )}

        {loading ? (
          <Skeleton className="h-[520px] w-full" />
        ) : isDesktop ? (
          <>
            <WeekGrid
              days={days}
              tasks={tasks}
              availability={availability}
              planContext={plan}
              capacityOptions={capacityOptions}
              places={places}
              onMove={onMove}
            />
            {!weekHasTasks && (
              <EmptyState
                title="Tu semana está libre"
                description="Cuando me digas tus pendientes, aquí verás cómo se acomodan."
                action={
                  <Button variant="primary" onClick={() => startCapture({ mode: 'voz' })}>
                    Capturar
                  </Button>
                }
              />
            )}
          </>
        ) : (
          <div
            className="flex flex-col gap-4"
            onPointerDown={(event) => {
              if (event.pointerType === 'touch') swipe.current = { x: event.clientX, y: event.clientY }
            }}
            onPointerUp={(event) => {
              const start = swipe.current
              swipe.current = null
              if (!start || event.pointerType !== 'touch') return
              const dx = event.clientX - start.x
              const dy = event.clientY - start.y
              if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) selectDay(addDays(selected, dx < 0 ? 1 : -1))
            }}
          >
            <WeekStrip days={days} capacities={capacities} selected={selected} onSelect={selectDay} />
            <div className="flex items-center justify-between gap-3">
              <p className="text-body text-text">
                {formatLongDate(selected)} ·{' '}
                <span className={cn('tabular-nums', selectedCapacity.overloaded ? 'text-warn' : 'text-muted')}>
                  {selectedCapacity.percent}%
                </span>
              </p>
              {selectedCapacity.overloaded ? (
                <Link
                  to={`/sobrecarga?dia=${dayKey(selected)}`}
                  className="flex min-h-[40px] items-center gap-1 text-aux text-warn"
                >
                  <TriangleAlert size={14} aria-hidden="true" />
                  Aliviar
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate(`/dia/${dayKey(selected)}`)}
                  className="min-h-[40px] text-aux text-muted hover:text-text"
                >
                  Ver el día
                </button>
              )}
            </div>
            <WeekGrid
              single
              days={[selected]}
              tasks={tasks}
              availability={availability}
              planContext={plan}
              capacityOptions={capacityOptions}
              places={places}
              onMove={onMove}
            />
          </div>
        )}

        <Card className="flex flex-wrap items-center gap-x-5 gap-y-2 text-micro text-muted">
          <Legend swatch={<span className="h-3 w-[3px] rounded-full bg-accent" />} label="Flexible: se puede mover" />
          <Legend swatch={<span className="h-3 w-[3px] rounded-full bg-line" />} label="Fijo o hecho" />
          <Legend swatch={<span className="h-3 w-4 rounded-[4px] border border-dashed border-lineStrong" />} label="Traslado" />
          <Legend swatch={<span className="pattern-machine h-3 w-2 rounded-full" />} label="Máquina trabajando sola" />
          <Legend swatch={<span className="h-3 w-4 rounded-[4px] border border-accent bg-accentDim" />} label="Arrancar o recoger" />
          <Legend swatch={<span className="pattern-sleep h-3 w-4 rounded-[4px]" />} label="Sueño protegido" />
          <Legend swatch={<span className="h-px w-4 bg-accent" />} label="Hora actual" />
        </Card>
      </div>
    </Screen>
  )
}

function Legend({ swatch, label }: { swatch: React.ReactNode; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className="flex items-center">
        {swatch}
      </span>
      {label}
    </span>
  )
}
