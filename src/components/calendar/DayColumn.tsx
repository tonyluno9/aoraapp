import type { Availability, Place, Task } from '@/lib/types'
import type { DayPlan, PersonSegment } from '@/lib/dayPlan'
import { taskSegments } from '@/lib/dayPlan'
import { formatDuration, formatLongDate, minutesOfDay, minutesToClock } from '@/lib/dates'
import { MODE_LABEL } from '@/lib/travel'
import { ModeIcon, sourceLabel } from '@/components/travel/ModeIcon'
import { cn } from '@/lib/cn'
import type { Visit } from '@/lib/location/visits'
import { TaskBlock } from './TaskBlock'
import { VisitBlock } from './VisitBlock'

export interface LaidOutTask {
  task: Task
  col: number
  cols: number
}

/** Reparte en columnas las tareas que se traslapan. Se conserva para quien la use. */
export function layoutTasks(tasks: Task[]): LaidOutTask[] {
  const items = tasks
    .filter((task) => task.scheduledAt)
    .map((task) => {
      const start = minutesOfDay(task.scheduledAt as string)
      return { key: task.id, startMin: start, endMin: start + task.durationMin, task }
    })
  return layoutItems(items).map(({ item, col, cols }) => ({ task: item.task, col, cols }))
}

/** Columnas para cosas que se enciman: cada grupo que se traslapa se reparte el ancho. */
export function layoutItems<T extends { startMin: number; endMin: number }>(
  input: T[],
): Array<{ item: T; col: number; cols: number }> {
  const sorted = [...input].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin)
  const result: Array<{ item: T; col: number; cols: number }> = []
  let cluster: T[] = []
  let clusterEnd = -1

  const flush = () => {
    if (cluster.length === 0) return
    const columnEnds: number[] = []
    const assigned: Array<{ item: T; col: number }> = []
    for (const item of cluster) {
      let col = columnEnds.findIndex((value) => value <= item.startMin)
      if (col === -1) {
        columnEnds.push(item.endMin)
        col = columnEnds.length - 1
      } else {
        columnEnds[col] = item.endMin
      }
      assigned.push({ item, col })
    }
    for (const entry of assigned) result.push({ ...entry, cols: columnEnds.length })
    cluster = []
    clusterEnd = -1
  }

  for (const item of sorted) {
    if (cluster.length > 0 && item.startMin >= clusterEnd) flush()
    cluster.push(item)
    clusterEnd = Math.max(clusterEnd, item.endMin)
  }
  flush()
  return result
}

interface DayColumnProps {
  date: Date
  index: number
  tasks: Task[]
  /** Visitas sin confirmar de ese día: van en gris. */
  visits?: Array<{ visit: Visit; startMin: number; endMin: number }>
  availability: Availability
  plan: DayPlan
  places: Place[]
  rangeStartMin: number
  rangeEndMin: number
  pxPerMin: number
  isToday: boolean
  nowMinutes: number
  draggingId: string | null
  dragOffset: { x: number; y: number }
  /** Carril de máquina más angosto en móvil (4 px). */
  narrowLane?: boolean
  onBlockPointerDown: (event: React.PointerEvent, task: Task) => void
  onBlockClick: (task: Task) => void
  onBlockKeyMove: (task: Task, dayDelta: number, minuteDelta: number) => void
}

interface VisitItem {
  key: string
  visit: Visit
  startMin: number
  endMin: number
}

interface RenderItem {
  key: string
  task: Task
  segment: PersonSegment
  startMin: number
  endMin: number
}

export function DayColumn({
  date,
  index,
  tasks,
  visits = [],
  availability,
  plan,
  places,
  rangeStartMin,
  rangeEndMin,
  pxPerMin,
  isToday,
  nowMinutes,
  draggingId,
  dragOffset,
  narrowLane = false,
  onBlockPointerDown,
  onBlockClick,
  onBlockKeyMove,
}: DayColumnProps) {
  const weekday = date.getDay()
  const open = availability.days.includes(weekday)
  const height = (rangeEndMin - rangeStartMin) * pxPerMin
  const y = (minutes: number) => (Math.max(rangeStartMin, Math.min(rangeEndMin, minutes)) - rangeStartMin) * pxPerMin
  const span = (start: number, end: number) => Math.max(0, y(end) - y(start))
  const placeName = (id: string) => places.find((place) => place.id === id)?.name ?? 'otro lugar'
  const hasLanes = plan.machines.length > 0
  const laneWidth = narrowLane ? 4 : 8

  // Las desatendidas se dibujan como dos bloques de la persona (arrancar y retirar).
  // Lo que cae fuera de lo que se ve (lo que ya pasó hoy, si está escondido) no se dibuja.
  const items: RenderItem[] = tasks.flatMap((task) =>
    taskSegments(task)
      .filter((segment) => segment.endMin > rangeStartMin && segment.startMin < rangeEndMin)
      .map((segment) => ({
        key: `${task.id}-${segment.kind}`,
        task,
        segment,
        startMin: segment.startMin,
        endMin: segment.endMin,
      })),
  )
  const seen: VisitItem[] = visits
    .filter((item) => item.endMin > rangeStartMin && item.startMin < rangeEndMin)
    .map((item) => ({ key: item.visit.id, visit: item.visit, startMin: item.startMin, endMin: item.endMin }))
  const laidOut = layoutItems<RenderItem | VisitItem>([...items, ...seen])

  const hours: number[] = []
  for (let minute = rangeStartMin + 60; minute < rangeEndMin; minute += 60) hours.push(minute)

  return (
    <div
      data-day-index={index}
      role="group"
      aria-label={formatLongDate(date)}
      className="relative min-w-0 flex-1 border-r border-line last:border-r-0"
      style={{ height }}
    >
      {open && (
        <div
          className="absolute inset-x-0 bg-surface"
          style={{ top: y(availability.startMin), height: span(availability.startMin, availability.endMin) }}
          aria-hidden="true"
        />
      )}

      {hours.map((minute) => (
        <div
          key={minute}
          className="absolute inset-x-0 border-t border-line"
          style={{ top: (minute - rangeStartMin) * pxPerMin }}
          aria-hidden="true"
        />
      ))}

      {/* Sueño protegido: el motor no pone nada aquí. */}
      {plan.sleep
        .filter((band) => band.endMin > rangeStartMin && band.startMin < rangeEndMin)
        .map((band) => (
          <div
            key={`sueno-${band.startMin}`}
            className="pattern-sleep absolute inset-x-0 flex items-center justify-center"
            style={{ top: y(band.startMin), height: span(band.startMin, band.endMin) }}
            data-sleep="true"
          >
            <span className="rounded-full bg-ink/70 px-1.5 text-micro text-muted">
              Sueño
              <span className="sr-only">
                , de {minutesToClock(band.startMin)} a {minutesToClock(band.endMin)}: tiempo protegido
              </span>
            </span>
          </div>
        ))}

      {plan.unavailable
        .filter((band) => band.endMin > rangeStartMin && band.startMin < rangeEndMin)
        .map((band) => (
          <div
            key={`nd-${band.startMin}`}
            className="pattern-blocked absolute inset-x-0 border-y border-dashed border-lineStrong/60"
            style={{ top: y(band.startMin), height: span(band.startMin, band.endMin) }}
          >
            <span className="absolute right-1 top-1 rounded bg-ink/80 px-1 text-micro text-muted">
              {band.label}
              <span className="sr-only">
                {' '}
                de {minutesToClock(band.startMin)} a {minutesToClock(band.endMin)}
              </span>
            </span>
          </div>
        ))}

      {availability.fixedBlocks
        .filter((block) => block.days.includes(weekday))
        .map((block) => (
          <div
            key={block.id}
            className="absolute inset-x-0 flex items-start justify-center overflow-hidden border-y border-line bg-elevated px-1 pt-1"
            style={{ top: y(block.startMin), height: span(block.startMin, block.endMin) }}
          >
            <span className="truncate text-micro text-muted">
              {block.label}
              <span className="sr-only">
                , de {minutesToClock(block.startMin)} a {minutesToClock(block.endMin)}
              </span>
            </span>
          </div>
        ))}

      {/* Traslados: borde punteado neutro; en ámbar si no alcanzas. */}
      {plan.travel.filter((leg) => leg.arriveMin > rangeStartMin && leg.departMin < rangeEndMin).map((leg) => {
        const short = leg.shortByMin > 0
        const label = `Traslado ${formatDuration(leg.minutes)} en ${MODE_LABEL[leg.mode]}, de ${placeName(
          leg.fromPlaceId,
        )} a ${placeName(leg.toPlaceId)}, sal a las ${minutesToClock(leg.departMin)}, ${sourceLabel(leg.source)}${
          short ? `. No alcanzas: faltan ${leg.shortByMin} min` : ''
        }`
        const tall = span(leg.departMin, leg.arriveMin) >= 30
        return (
          <div
            key={`viaje-${leg.departMin}-${leg.toPlaceId}`}
            tabIndex={0}
            role="note"
            aria-label={label}
            title={label}
            className={cn(
              'absolute z-[5] flex flex-col justify-center overflow-hidden rounded-[8px] border border-dashed px-1.5 text-micro focus-visible:ring-inset focus-visible:ring-offset-0',
              short ? 'border-warn bg-warnDim/60 text-warn' : 'border-lineStrong bg-ink/40 text-muted',
            )}
            style={{
              top: y(leg.departMin),
              height: Math.max(16, span(leg.departMin, leg.arriveMin)),
              left: hasLanes ? laneWidth + 4 : 2,
              right: 2,
            }}
          >
            <span className="flex items-center gap-1 truncate">
              <ModeIcon mode={leg.mode} size={11} />
              <span className="tabular-nums">{leg.minutes} min</span>
              {!tall && <span className="truncate">· {sourceLabel(leg.source)}</span>}
            </span>
            {tall && <span className="truncate">{short ? `Faltan ${leg.shortByMin} min` : sourceLabel(leg.source)}</span>}
          </div>
        )
      })}

      {/* Carril de máquina: trama en acento; no bloquea otras tareas. */}
      {plan.machines.filter((lane) => lane.endMin > rangeStartMin && lane.startMin < rangeEndMin).map((lane) => {
        const label = `${lane.resourceName ?? 'Máquina'} trabajando: ${lane.title}, de ${minutesToClock(
          lane.startMin,
        )} a ${minutesToClock(lane.endMin)}. No necesitas estar.`
        return (
          <div
            key={`maquina-${lane.taskId}`}
            tabIndex={0}
            role="note"
            aria-label={label}
            title={label}
            className="pattern-machine absolute left-0.5 z-[6] rounded-full focus-visible:ring-offset-0"
            style={{ top: y(lane.startMin), height: span(lane.startMin, lane.endMin), width: laneWidth }}
          />
        )
      })}

      {laidOut.map(({ item, col, cols }) => {
        const inset = hasLanes ? laneWidth + 2 : 0
        if ('visit' in item) {
          return (
            <VisitBlock
              key={item.key}
              visit={item.visit}
              placeName={item.visit.placeId ? placeName(item.visit.placeId) : null}
              top={y(item.startMin)}
              height={span(item.startMin, item.endMin)}
              widthPct={100 / cols}
              leftPct={(100 / cols) * col}
            />
          )
        }
        return (
          <TaskBlock
            key={item.key}
            task={item.task}
            segment={item.segment.kind === 'tarea' ? undefined : item.segment}
            top={y(item.startMin)}
            height={(item.endMin - item.startMin) * pxPerMin}
            widthPct={100 / cols}
            leftPct={(100 / cols) * col}
            insetLeft={inset}
            dragging={draggingId === item.task.id}
            offset={dragOffset}
            onPointerDown={onBlockPointerDown}
            onClick={onBlockClick}
            onKeyMove={onBlockKeyMove}
          />
        )
      })}

      {isToday && nowMinutes >= rangeStartMin && nowMinutes <= rangeEndMin && (
        <div
          className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
          style={{ top: (nowMinutes - rangeStartMin) * pxPerMin }}
          role="img"
          aria-label={`Hora actual: ${minutesToClock(nowMinutes)}`}
        >
          <span className="h-2 w-2 -translate-x-1/2 rounded-full bg-accent" aria-hidden="true" />
          <span className="h-px flex-1 bg-accent" aria-hidden="true" />
        </div>
      )}
    </div>
  )
}
