import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { addMonths, format, isSameMonth } from 'date-fns'
import { es } from 'date-fns/locale'
import { ChevronLeft, ChevronRight, TriangleAlert, Wand2 } from 'lucide-react'
import { Screen } from '@/components/layout/Screen'
import { WeekGrid } from '@/components/calendar/WeekGrid'
import { WeekStrip } from '@/components/calendar/WeekStrip'
import { MonthGrid } from '@/components/calendar/MonthGrid'
import { VisitsCard } from '@/components/visits/VisitsCard'
import { DayDetail } from '@/components/calendar/DayDetail'
import { Button, Card, EmptyState, Skeleton, useToast } from '@/components/ui'
import { Segmented } from '@/components/ui/Segmented'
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

export type CalendarView = 'dia' | 'semana' | 'mes'

const VIEW_OPTIONS: Array<{ value: CalendarView; label: string }> = [
  { value: 'dia', label: 'Día' },
  { value: 'semana', label: 'Semana' },
  { value: 'mes', label: 'Mes' },
]

const STEP_LABEL: Record<CalendarView, { prev: string; next: string }> = {
  dia: { prev: 'Día anterior', next: 'Día siguiente' },
  semana: { prev: 'Semana anterior', next: 'Semana siguiente' },
  mes: { prev: 'Mes anterior', next: 'Mes siguiente' },
}

function parseView(value: string | null): CalendarView {
  return value === 'dia' || value === 'mes' ? value : 'semana'
}

/**
 * El día que se abre cuando la dirección no trae fecha. En Semana, si hoy es domingo, la semana
 * que ya se va no tiene nada por delante: se abre la que empieza mañana, que es donde se acomodó
 * lo que dictaste. «Hoy» sí escribe la fecha, así que siempre se puede volver a la de hoy.
 */
function defaultDay(view: CalendarView, now: Date = new Date()): Date {
  const today = startOfDay(now)
  return view === 'semana' && today.getDay() === 0 ? addDays(today, 1) : today
}

function parseDay(value: string | null, view: CalendarView): Date {
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = toDate(`${value}T00:00:00`)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  return defaultDay(view)
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

/** El año solo aparece cuando no es el de hoy. */
function withYear(day: Date): string {
  return day.getFullYear() === new Date().getFullYear() ? '' : ` de ${day.getFullYear()}`
}

/** "23 – 29 de noviembre", "30 nov – 6 dic", "Domingo 29 de noviembre", "Noviembre 2026". */
function rangeLabel(view: CalendarView, selected: Date, days: Date[]): string {
  if (view === 'dia') return `${formatLongDate(selected)}${withYear(selected)}`
  if (view === 'mes') return capitalize(format(selected, 'MMMM yyyy', { locale: es }))
  const [first, last] = [days[0], days[6]]
  if (isSameMonth(first, last)) return `${first.getDate()} – ${last.getDate()} de ${format(last, 'MMMM', { locale: es })}${withYear(last)}`
  const short = (day: Date) => format(day, 'd MMM', { locale: es }).replace('.', '')
  return `${short(first)} – ${short(last)}${withYear(last)}`
}

/** Calendario (docs/09 §6 y §19): día, semana y mes. La vista y la fecha viven en la dirección. */
export function WeekScreen() {
  const loading = useSkeleton()
  const toast = useToast()
  const isDesktop = useIsDesktop()
  const reduceMotion = useReducedMotion()
  const tasks = useVisibleTasks()
  const allTasks = useAppStore((state) => state.tasks)
  const availability = useAppStore((state) => state.availability)
  const places = useAppStore((state) => state.places)
  const moveTask = useAppStore((state) => state.moveTask)
  const startCapture = useUIStore((state) => state.startCapture)
  const { plan, capacity: capacityOptions } = usePlanContext()

  // ?vista=dia|semana|mes&fecha=AAAA-MM-DD. Sin fecha, hoy; sin vista, la semana.
  const [params, setParams] = useSearchParams()
  const view = parseView(params.get('vista'))
  const fechaParam = params.get('fecha')
  const selected = useMemo(() => parseDay(fechaParam, view), [fechaParam, view])
  // Hacia dónde se movió la última vez: la vista nueva entra desde ese lado.
  const [direction, setDirection] = useState(0)

  /** Cambiar de vista o abrir un día deja historial (Atrás regresa al mes); avanzar y retroceder, no. */
  const update = (next: { view?: CalendarView; day?: Date }, push = false) => {
    const nextParams = new URLSearchParams(params)
    const nextView = next.view ?? view
    if (nextView === 'semana') nextParams.delete('vista')
    else nextParams.set('vista', nextView)
    // Cambiar de vista sin fecha elegida deja que cada vista abra en su día de siempre.
    if (!next.day && !fechaParam) nextParams.delete('fecha')
    else nextParams.set('fecha', dayKey(next.day ?? selected))
    setParams(nextParams, { replace: !push })
  }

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

  const anchor = weekStart(selected)
  const anchorKey = dayKey(anchor)
  const days = useMemo(() => weekDates(anchorKey), [anchorKey])
  const capacities = useMemo(
    () => days.map((day) => computeDayCapacity(day, tasks, availability, capacityOptions)),
    [days, tasks, availability, capacityOptions],
  )
  const visibleIds = new Set(tasks.map((item) => item.id))
  const weekHasTasks = tasks.some((task) => task.scheduledAt && days.some((day) => isSameDate(task.scheduledAt as string, day)))

  const step = (delta: number) => {
    setDirection(delta)
    if (view === 'dia') update({ day: addDays(selected, delta) })
    else if (view === 'semana') update({ day: addDays(selected, delta * 7) })
    else update({ day: addMonths(selected, delta) })
  }

  const goToday = () => {
    const today = startOfDay(new Date())
    setDirection(today > selected ? 1 : today < selected ? -1 : 0)
    update({ day: today })
  }

  const selectDay = (day: Date) => {
    setDirection(day > selected ? 1 : -1)
    update({ day: startOfDay(day) })
  }

  const openDay = (day: Date) => {
    setDirection(0)
    update({ view: 'dia', day: startOfDay(day) }, true)
  }

  // Deslizar a los lados avanza o retrocede (móvil): un día en Día y Semana, un mes en Mes.
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const swipeHandlers = {
    onPointerDown: (event: React.PointerEvent) => {
      if (event.pointerType === 'touch') swipe.current = { x: event.clientX, y: event.clientY }
    },
    onPointerUp: (event: React.PointerEvent) => {
      const start = swipe.current
      swipe.current = null
      if (!start || event.pointerType !== 'touch') return
      const dx = event.clientX - start.x
      const dy = event.clientY - start.y
      if (Math.abs(dx) <= 60 || Math.abs(dx) <= Math.abs(dy) * 1.5) return
      const delta = dx < 0 ? 1 : -1
      if (view === 'mes') step(delta)
      else selectDay(addDays(selected, delta))
    },
  }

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
    if (!isDesktop && !sameDay) update({ day: startOfDay(target) })

    toast({
      message,
      actionLabel: 'Deshacer',
      onAction: () => moveTask(taskId, previous ?? scheduledAtISO),
    })
  }

  const selectedIndex = days.findIndex((day) => isSameDate(day, selected))
  const selectedCapacity = capacities[selectedIndex] ?? computeDayCapacity(selected, tasks, availability, capacityOptions)
  const label = rangeLabel(view, selected, days)

  // En Semana móvil, elegir un día no cambia el periodo: solo entra de lado lo que sí cambió.
  const periodKey = view === 'dia' ? dayKey(selected) : view === 'semana' ? anchorKey : format(selected, 'yyyy-MM')
  const enter = {
    initial: { opacity: 0, x: reduceMotion ? 0 : direction * 16 },
    animate: { opacity: 1, x: 0 },
    transition: { duration: reduceMotion ? 0.12 : 0.22, ease: [0.16, 1, 0.3, 1] as const },
  }

  return (
    <Screen wide>
      <div className="flex flex-col gap-5">
        <header className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-center justify-between gap-3 nav:justify-start">
            <h2 className="text-subtitle font-medium text-text nav:whitespace-nowrap" aria-live="polite">
              {label}
            </h2>
            <div className="flex items-center gap-2 nav:order-first">
              <Button size="sm" iconOnly aria-label={STEP_LABEL[view].prev} onClick={() => step(-1)}>
                <ChevronLeft size={16} aria-hidden="true" />
              </Button>
              <Button size="sm" onClick={goToday}>
                Hoy
              </Button>
              <Button size="sm" iconOnly aria-label={STEP_LABEL[view].next} onClick={() => step(1)}>
                <ChevronRight size={16} aria-hidden="true" />
              </Button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Segmented
              label="Vista del calendario"
              hiddenLabel
              value={view}
              options={VIEW_OPTIONS}
              onChange={(next) => {
                setDirection(0)
                update({ view: next }, true)
              }}
              className="flex-1 nav:w-[264px] nav:flex-none"
            />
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
            <AssistantBox key={assistantSeed?.at ?? 'inicio'} initialText={assistantSeed?.text ?? ''} autoFocus />
          </Card>
        )}

        {loading ? (
          <Skeleton className="h-[520px] w-full" />
        ) : (
          <motion.div key={`${view}-${periodKey}`} {...enter} className="flex flex-col gap-5" {...swipeHandlers}>
            <VisitsCard />
            {view === 'dia' && <DayDetail day={selected} hideTitle />}

            {view === 'mes' && (
              <>
                <MonthGrid
                  month={selected}
                  selected={selected}
                  tasks={tasks}
                  availability={availability}
                  capacityOptions={capacityOptions}
                  onSelect={(day) => {
                    if (!isSameMonth(day, selected)) setDirection(day > selected ? 1 : -1)
                    update({ day })
                  }}
                  onOpenDay={openDay}
                />
                <Card className="flex flex-wrap items-center gap-x-5 gap-y-2 text-micro text-muted">
                  <Legend swatch={<span className="h-3 w-3 rounded-full border-2 border-accent" />} label="Aro: carga del día" />
                  <Legend swatch={<span className="h-3 w-3 rounded-full border-2 border-warn" />} label="Sobrecargado" />
                  <Legend
                    swatch={<span className="measured text-micro text-text">3</span>}
                    label={isDesktop ? 'Tareas del día' : 'Dentro del aro: tareas del día'}
                  />
                </Card>
              </>
            )}

            {view === 'semana' && (
              <>
                <p id="week-move-hint" className="sr-only">
                  Con el teclado: Alt más flechas arriba y abajo mueve 15 minutos; Alt más flechas izquierda y derecha
                  cambia de día.
                </p>
                {isDesktop ? (
                  <>
                    <WeekGrid
                      days={days}
                      tasks={tasks}
                      availability={availability}
                      planContext={plan}
                      capacityOptions={capacityOptions}
                      places={places}
                      onMove={onMove}
                      onSelectDay={openDay}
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
                  <div className="flex flex-col gap-4">
                    <WeekStrip days={days} capacities={capacities} selected={selected} onSelect={selectDay} />
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-body text-text">
                        {formatLongDate(selected)} ·{' '}
                        <span className={cn('measured', selectedCapacity.overloaded ? 'text-warn' : 'text-muted')}>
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
                          onClick={() => openDay(selected)}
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
                  <Legend swatch={<span className="h-3 w-4 rounded-[4px] border border-dashed border-muted bg-line" />} label="Visita sin confirmar" />
                  <Legend swatch={<span className="h-3 w-4 rounded-[4px] border border-dashed border-lineStrong" />} label="Traslado" />
                  <Legend swatch={<span className="pattern-machine h-3 w-2 rounded-full" />} label="Máquina trabajando sola" />
                  <Legend swatch={<span className="h-3 w-4 rounded-[4px] border border-accent bg-accentDim" />} label="Arrancar o recoger" />
                  <Legend swatch={<span className="pattern-sleep h-3 w-4 rounded-[4px]" />} label="Sueño protegido" />
                  <Legend swatch={<span className="h-px w-4 bg-accent" />} label="Hora actual" />
                </Card>
              </>
            )}
          </motion.div>
        )}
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
