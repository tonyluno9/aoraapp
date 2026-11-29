import { CalendarClock, Clock3, Flag, MapPin, Repeat, Timer, Wrench } from 'lucide-react'
import type { Task } from '@/lib/types'
import type { DayCapacity } from '@/lib/capacity'
import type { NextItem } from '@/lib/dayPlan'
import { Card, Chip } from '@/components/ui'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { STATE_LABEL } from '@/lib/types'
import { isUnattended } from '@/lib/scheduler'
import { MODE_LABEL } from '@/lib/travel'
import { taskRuleLabel } from '@/lib/recurrenceLabel'
import { useAppStore } from '@/store/useAppStore'
import { ModeIcon, sourceLabel } from '@/components/travel/ModeIcon'
import { MachineSummary } from './TaskExtrasFields'
import { formatDuration, formatLongDate, formatRelativeDay, formatTime } from '@/lib/dates'

interface TaskDetailProps {
  task: Task
  capacity: DayCapacity | null
  /** Hora de salida si hay que moverse antes. */
  leave?: NextItem['leave']
}

/** Resumen de la tarea: dónde quedó, dónde es, cómo afecta al día. */
export function TaskDetail({ task, capacity, leave }: TaskDetailProps) {
  const places = useAppStore((state) => state.places)
  const resources = useAppStore((state) => state.resources)
  const place = places.find((item) => item.id === task.placeId)
  const resource = resources.find((item) => item.id === task.resourceId)
  const unattended = isUnattended(task)
  const rule = taskRuleLabel(task)

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Chip>{task.category}</Chip>
        <Chip tone={task.priority === 'alta' ? 'accent' : 'neutral'}>prioridad {task.priority}</Chip>
        <Chip tone={task.status === 'vencida' ? 'danger' : 'neutral'}>{task.status}</Chip>
        {task.source !== 'manual' && <Chip>captura por {task.source}</Chip>}
      </div>

      {leave && (
        <p className="flex flex-wrap items-center gap-2 rounded-card border border-dashed border-lineStrong px-3 py-2 text-aux text-text">
          <ModeIcon mode={leave.mode} />
          Sal a las <span className="tabular-nums">{formatTime(leave.atISO)}</span> · {formatDuration(leave.minutes)} en{' '}
          {MODE_LABEL[leave.mode]}
          <span className="text-micro text-muted">{sourceLabel(leave.source)}</span>
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Row
          icon={<CalendarClock size={14} aria-hidden="true" />}
          label="Cuándo"
          value={task.scheduledAt ? `${formatLongDate(task.scheduledAt)} · ${formatTime(task.scheduledAt)}` : 'Sin agendar'}
        />
        <Row
          icon={<Timer size={14} aria-hidden="true" />}
          label={unattended ? 'Tiempo de máquina' : 'Duración'}
          value={formatDuration(task.durationMin)}
        />
        <Row
          icon={<Flag size={14} aria-hidden="true" />}
          label="Fecha límite"
          value={task.deadline ? `${formatRelativeDay(task.deadline)} · ${formatLongDate(task.deadline)}` : 'Sin fecha límite'}
        />
        <Row
          icon={<Clock3 size={14} aria-hidden="true" />}
          label="Recordatorio"
          value={task.reminderMin ? `${task.reminderMin} min antes` : 'Sin recordatorio'}
        />
        <Row icon={<MapPin size={14} aria-hidden="true" />} label="Lugar" value={place ? place.name : 'Sin lugar'} />
        <Row icon={<Repeat size={14} aria-hidden="true" />} label="Repetición" value={rule} />
        {resource && <Row icon={<Wrench size={14} aria-hidden="true" />} label="Recurso" value={resource.name} />}
      </div>

      {unattended && <MachineSummary value={task} />}

      {capacity && (
        <div className="flex items-center gap-3 border-t border-line pt-4">
          <CapacityRing value={capacity.percent} overloaded={capacity.overloaded} size="sm" label="Carga de ese día" />
          <p className="text-aux text-muted">
            Ese día va al {capacity.percent}%. {STATE_LABEL[capacity.state]}, con {formatDuration(capacity.freeMin)} libres
            {capacity.travelMin > 0 ? ` y ${formatDuration(capacity.travelMin)} de traslados` : ''}.
          </p>
        </div>
      )}
    </Card>
  )
}

function Row({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 text-muted">{icon}</span>
      <span className="flex flex-col">
        <span className="text-micro text-muted">{label}</span>
        <span className="text-aux text-text">{value}</span>
      </span>
    </div>
  )
}
