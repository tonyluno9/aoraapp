import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { Availability, Place, Task } from '@/lib/types'
import {
  DAY_INITIAL,
  DAY_NAME,
  addDays,
  atMinutes,
  dayKey,
  startOfDay,
  toDate,
  isSameDate,
  minutesOfDay,
  roundToQuarter,
} from '@/lib/dates'
import { computeDayCapacity, tasksOfDay, type CapacityOptions } from '@/lib/capacity'
import { buildDayPlan, type DayPlanContext } from '@/lib/dayPlan'
import { sleepWindow } from '@/lib/profile'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { cn } from '@/lib/cn'
import { visitSpan } from '@/lib/location/visits'
import { useVisitStore } from '@/store/useVisitStore'
import { DayColumn } from './DayColumn'
import { TimeGutter } from './TimeGutter'

const PX_PER_MIN = 56 / 60
/** Mantener presionado medio segundo para arrastrar con el dedo (docs/09 §6.2). */
const LONG_PRESS_MS = 500

interface DragState {
  taskId: string
  durationMin: number
  startMin: number
  originX: number
  originY: number
  dx: number
  dy: number
}

interface WeekGridProps {
  days: Date[]
  tasks: Task[]
  availability: Availability
  /** Lugares, transporte, sueño y restricciones para dibujar traslados y franjas. */
  planContext?: DayPlanContext
  capacityOptions?: CapacityOptions
  places?: Place[]
  /** Un solo día a lo ancho (móvil): sin encabezado ni ancho mínimo. */
  single?: boolean
  onMove: (taskId: string, scheduledAtISO: string) => void
  onSelectDay?: (date: Date) => void
}

export function WeekGrid({
  days,
  tasks,
  availability,
  planContext,
  capacityOptions,
  places = [],
  single = false,
  onMove,
  onSelectDay,
}: WeekGridProps) {
  const navigate = useNavigate()
  const [now, setNow] = useState(() => new Date())
  const [drag, setDrag] = useState<DragState | null>(null)
  // Un día solo (vista Día, móvil): lo que ya pasó hoy se esconde; se abre con "Ver todo el día".
  const [showPast, setShowPast] = useState(false)
  const movedRef = useRef(false)
  const pendingRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => () => pendingRef.current?.(), [])

  const ctx: DayPlanContext = planContext ?? { availability }
  const plans = useMemo(() => days.map((day) => buildDayPlan(day, tasks, ctx)), [days, tasks, ctx])

  const scheduled = tasks.filter((task) => task.scheduledAt && days.some((day) => isSameDate(task.scheduledAt as string, day)))
  let earliest = scheduled.reduce((min, task) => Math.min(min, minutesOfDay(task.scheduledAt as string)), availability.startMin)
  let latest = scheduled.reduce(
    (max, task) => Math.max(max, minutesOfDay(task.scheduledAt as string) + task.durationMin),
    availability.endMin,
  )
  // Una hora de sueño a cada lado, para ver la franja protegida.
  if (ctx.profile) {
    const sleep = sleepWindow(ctx.profile)
    earliest = Math.min(earliest, sleep.endMin - 60)
    latest = Math.max(latest, sleep.startMin > sleep.endMin ? Math.min(24 * 60, sleep.startMin + 60) : latest)
  }
  const visits = useVisitStore((state) => state.visits)
  const pendingVisits = useMemo(() => visits.filter((visit) => visit.status === 'pendiente').map((visit) => ({ visit, ...visitSpan(visit) })), [visits])
  for (const item of pendingVisits) {
    if (!days.some((day) => dayKey(day) === item.day)) continue
    earliest = Math.min(earliest, item.startMin)
    latest = Math.max(latest, item.endMin)
  }
  for (const plan of plans) {
    for (const leg of plan.travel) earliest = Math.min(earliest, leg.departMin)
  }

  // Un día solo va de 0:00 a 24:00. Si es hoy, empieza en la hora actual (lo de antes ya pasó)
  // salvo que pidas verlo todo. La semana sigue ajustándose a tu horario.
  const singleToday = single && days.length === 1 && isSameDate(days[0], now)
  const pastCut = singleToday ? Math.floor(minutesOfDay(now) / 60) * 60 : 0
  const hidingPast = singleToday && !showPast && pastCut > 0
  const rangeStartMin = single ? (hidingPast ? pastCut : 0) : Math.max(0, Math.floor(earliest / 60) * 60)
  const rangeEndMin = single ? 24 * 60 : Math.min(24 * 60, Math.ceil(latest / 60) * 60)
  /** Lo de hoy que quedó escondido (empezó antes de la hora actual). */
  const pastTasks = singleToday ? tasksOfDay(days[0], tasks).filter((task) => task.scheduledAt && minutesOfDay(task.scheduledAt) < pastCut) : []

  useEffect(() => {
    if (!drag) return

    const onMoveEvent = (event: PointerEvent) => {
      const dx = event.clientX - drag.originX
      const dy = event.clientY - drag.originY
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) movedRef.current = true
      setDrag((state) => (state ? { ...state, dx, dy } : state))
    }

    // Con el dedo, mientras se arrastra no se desplaza la página.
    const blockScroll = (event: TouchEvent) => event.preventDefault()

    const onUp = (event: PointerEvent) => {
      const moved = Math.abs(event.clientX - drag.originX) > 4 || Math.abs(event.clientY - drag.originY) > 4
      if (moved) {
        // El bloque arrastrado va bajo el puntero, pero sigue viviendo en su columna original:
        // se ignora para encontrar la columna que de verdad está debajo.
        const column =
          document
            .elementsFromPoint(event.clientX, event.clientY)
            .filter((element) => !element.closest(`[data-task-id="${drag.taskId}"]`))
            .map((element) => element.closest('[data-day-index]'))
            .find((element) => element !== null) ?? null
        const index = column ? Number(column.getAttribute('data-day-index')) : -1
        const targetDay = index >= 0 && days[index] ? days[index] : single ? days[0] : null

        if (targetDay) {
          const rawMinutes = drag.startMin + (event.clientY - drag.originY) / PX_PER_MIN
          const snapped = Math.max(0, Math.min(24 * 60 - drag.durationMin, roundToQuarter(rawMinutes)))
          onMove(drag.taskId, atMinutes(targetDay, snapped).toISOString())
        }
      }
      setDrag(null)
    }

    window.addEventListener('pointermove', onMoveEvent)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('touchmove', blockScroll, { passive: false })
    return () => {
      window.removeEventListener('pointermove', onMoveEvent)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('touchmove', blockScroll)
    }
  }, [drag, days, onMove, single])

  const onBlockPointerDown = (event: React.PointerEvent, task: Task) => {
    movedRef.current = false
    pendingRef.current?.()
    if (task.locked || !task.scheduledAt) return
    const begin = (x: number, y: number) =>
      setDrag({
        taskId: task.id,
        durationMin: task.durationMin,
        startMin: minutesOfDay(task.scheduledAt as string),
        originX: x,
        originY: y,
        dx: 0,
        dy: 0,
      })

    if (event.pointerType === 'touch') {
      // Con el dedo: mantener presionado; si se mueve antes, es desplazar la página.
      const x = event.clientX
      const y = event.clientY
      const cancel = () => {
        window.clearTimeout(timer)
        window.removeEventListener('pointermove', onEarlyMove)
        window.removeEventListener('pointerup', cancel)
        window.removeEventListener('pointercancel', cancel)
        pendingRef.current = null
      }
      const onEarlyMove = (move: PointerEvent) => {
        if (Math.hypot(move.clientX - x, move.clientY - y) > 8) cancel()
      }
      const timer = window.setTimeout(() => {
        cancel()
        movedRef.current = true // al soltar no abre la tarea
        navigator.vibrate?.(10)
        begin(x, y)
      }, LONG_PRESS_MS)
      window.addEventListener('pointermove', onEarlyMove)
      window.addEventListener('pointerup', cancel)
      window.addEventListener('pointercancel', cancel)
      pendingRef.current = cancel
      return
    }

    event.preventDefault()
    begin(event.clientX, event.clientY)
  }

  const onBlockKeyMove = (task: Task, dayDelta: number, minuteDelta: number) => {
    if (task.locked || !task.scheduledAt) return
    const current = toDate(task.scheduledAt)
    const minutes = Math.max(0, Math.min(24 * 60 - task.durationMin, minutesOfDay(current) + minuteDelta))
    const targetDay = addDays(startOfDay(current), dayDelta)
    onMove(task.id, atMinutes(targetDay, minutes).toISOString())
    // Si cambió de columna, el bloque se vuelve a montar: le devolvemos el foco.
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-task-id="${task.id}"]`)?.focus()
    })
  }

  const onBlockClick = (task: Task) => {
    if (movedRef.current) {
      movedRef.current = false
      return
    }
    navigate(`/tarea/${task.id}`)
  }

  const selectDay = (day: Date) => (onSelectDay ? onSelectDay(day) : navigate(`/dia/${dayKey(day)}`))

  return (
    <div className="scrollbar-thin overflow-x-auto rounded-card border border-line bg-ink">
      <div className={single ? undefined : 'min-w-[760px]'}>
        {!single && (
          <div className="sticky top-0 z-20 flex border-b border-line bg-ink">
            <div className="w-12 shrink-0 border-r border-line" aria-hidden="true" />
            {days.map((day) => {
              const capacity = computeDayCapacity(day, tasks, availability, capacityOptions)
              const today = isSameDate(day, now)
              return (
                <button
                  key={day.toISOString()}
                  type="button"
                  onClick={() => selectDay(day)}
                  className={cn(
                    'flex min-w-0 flex-1 flex-col items-center gap-1 border-r border-line px-1 py-3 last:border-r-0',
                    'transition-colors duration-150 ease-out hover:bg-surface',
                  )}
                  aria-label={`Ver el ${DAY_NAME[day.getDay()]} ${day.getDate()}: ${capacity.percent} por ciento${
                    capacity.overloaded ? ', sobrecargado' : ''
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <span className={cn('text-micro', today ? 'text-accent' : 'text-muted')}>{DAY_INITIAL[day.getDay()]}</span>
                    <span className={cn('text-aux tabular-nums', today ? 'text-text' : 'text-muted')}>{day.getDate()}</span>
                  </span>
                  <CapacityRing value={capacity.percent} overloaded={capacity.overloaded} size="sm" decorative />
                  <span className={cn('text-micro tabular-nums', capacity.overloaded ? 'text-warn' : 'text-muted')}>
                    {capacity.percent}%{capacity.overloaded && ' !'}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {singleToday && pastCut > 0 && (
          <button
            type="button"
            onClick={() => setShowPast((value) => !value)}
            aria-expanded={showPast}
            className="flex w-full items-center justify-center gap-1.5 border-b border-line px-3 py-2.5 text-aux text-muted transition-colors duration-150 ease-out hover:bg-surface hover:text-text"
          >
            {showPast ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
            {showPast
              ? 'Ocultar lo que ya pasó'
              : `Ver todo el día desde las 0:00${pastTasks.length ? ` (${pastTasks.length} ${pastTasks.length === 1 ? 'tarea' : 'tareas'} antes)` : ''}`}
          </button>
        )}

        <div className="flex">
          <TimeGutter startMin={rangeStartMin} endMin={rangeEndMin} pxPerMin={PX_PER_MIN} />
          {days.map((day, index) => (
            <DayColumn
              key={day.toISOString()}
              date={day}
              index={index}
              tasks={tasksOfDay(day, tasks)}
              visits={pendingVisits.filter((item) => item.day === dayKey(day))}
              availability={availability}
              plan={plans[index]}
              places={places}
              rangeStartMin={rangeStartMin}
              rangeEndMin={rangeEndMin}
              pxPerMin={PX_PER_MIN}
              isToday={isSameDate(day, now)}
              nowMinutes={minutesOfDay(now)}
              draggingId={drag?.taskId ?? null}
              dragOffset={{ x: single ? 0 : (drag?.dx ?? 0), y: drag?.dy ?? 0 }}
              narrowLane={single}
              onBlockPointerDown={onBlockPointerDown}
              onBlockClick={onBlockClick}
              onBlockKeyMove={onBlockKeyMove}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
