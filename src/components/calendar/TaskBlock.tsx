import { Lock } from 'lucide-react'
import type { Task } from '@/lib/types'
import type { PersonSegment } from '@/lib/dayPlan'
import { formatDuration, formatTime, minutesToClock } from '@/lib/dates'
import { cn } from '@/lib/cn'

interface TaskBlockProps {
  task: Task
  /** En desatendidas: el arranque o el retiro (la máquina va en su carril). */
  segment?: PersonSegment
  top: number
  height: number
  /** Porcentaje de ancho y desplazamiento cuando hay traslapes. */
  widthPct: number
  leftPct: number
  /** Espacio a la izquierda para el carril de máquina. */
  insetLeft?: number
  dragging: boolean
  offset: { x: number; y: number }
  onPointerDown: (event: React.PointerEvent, task: Task) => void
  onClick: (task: Task) => void
  /** Mueve con el teclado: días de diferencia y minutos de diferencia. */
  onKeyMove: (task: Task, dayDelta: number, minuteDelta: number) => void
}

const KEY_MOVES: Record<string, [number, number]> = {
  ArrowUp: [0, -15],
  ArrowDown: [0, 15],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
}

const SEGMENT_LABEL: Record<string, string> = { arrancar: 'Arrancar', retirar: 'Recoger' }

export function TaskBlock({
  task,
  segment,
  top,
  height,
  widthPct,
  leftPct,
  insetLeft = 0,
  dragging,
  offset,
  onPointerDown,
  onClick,
  onKeyMove,
}: TaskBlockProps) {
  const done = task.status === 'completada'
  const compact = height < 44
  const presence = segment !== undefined
  const minutes = segment ? segment.endMin - segment.startMin : task.durationMin
  const when = segment ? minutesToClock(segment.startMin) : task.scheduledAt ? formatTime(task.scheduledAt) : 'sin hora'
  const prefix = segment ? `${SEGMENT_LABEL[segment.kind] ?? ''}: ` : ''

  return (
    <button
      type="button"
      data-task-block="true"
      data-task-id={task.id}
      onPointerDown={(event) => onPointerDown(event, task)}
      onClick={() => onClick(task)}
      onKeyDown={(event) => {
        const move = KEY_MOVES[event.key]
        if (!move || !event.altKey || task.locked) return
        event.preventDefault()
        onKeyMove(task, move[0], move[1])
      }}
      aria-label={`${prefix}${task.title}, ${when}, ${formatDuration(minutes)}${task.locked ? ', bloque fijo' : ''}${
        done ? ', hecha' : ''
      }`}
      aria-describedby={task.locked ? undefined : 'week-move-hint'}
      className={cn(
        'absolute z-10 flex flex-col overflow-hidden rounded-card border px-2 py-1 text-left focus-visible:ring-inset focus-visible:ring-offset-0',
        'transition-colors duration-150 ease-out',
        presence ? 'border-accent bg-accentDim' : 'border-line bg-surface hover:border-lineStrong',
        task.locked ? 'cursor-not-allowed' : 'cursor-grab',
        dragging && 'z-30 cursor-grabbing border-accent shadow-modal',
        done && 'border-dashed opacity-80',
      )}
      style={{
        top,
        height: Math.max(height, 22),
        width: `calc(${widthPct}% - ${4 + insetLeft * (widthPct / 100)}px)`,
        left: `calc(${leftPct}% + ${2 + insetLeft * (1 - leftPct / 100)}px)`,
        transform: dragging ? `translate(${offset.x}px, ${offset.y}px)` : undefined,
        touchAction: dragging ? 'none' : 'pan-y',
      }}
    >
      {!presence && (
        <span
          aria-hidden="true"
          className={cn('absolute inset-y-1 left-0 w-[3px] rounded-full', task.locked || done ? 'bg-line' : 'bg-accent')}
        />
      )}
      <span className={cn('truncate text-micro text-text', !presence && 'ml-2', done && 'text-muted line-through decoration-line')}>
        {segment && <span className="text-accent">{SEGMENT_LABEL[segment.kind]} · </span>}
        {task.title}
      </span>
      {!compact && (
        <span className={cn('flex items-center gap-1 truncate text-micro', presence ? 'text-text' : 'ml-2 text-muted')}>
          {task.locked && <Lock size={9} aria-hidden="true" />}
          {when} · {formatDuration(minutes)}
        </span>
      )}
    </button>
  )
}
