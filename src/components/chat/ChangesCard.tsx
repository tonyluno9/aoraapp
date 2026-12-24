import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronRight, Pencil, Plus, SlidersHorizontal, Target, Trash2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Change, ChangeKind } from '@/lib/chat/changes'
import { useAppStore } from '@/store/useAppStore'
import { cn } from '@/lib/cn'

const LOOK: Record<ChangeKind, { icon: LucideIcon; label: string; tone: string }> = {
  nueva: { icon: Plus, label: 'Nueva', tone: 'text-accent' },
  cambiada: { icon: Pencil, label: 'Cambiada', tone: 'text-accent' },
  hecha: { icon: Check, label: 'Hecha', tone: 'text-accent' },
  borrada: { icon: Trash2, label: 'Borrada', tone: 'text-muted' },
  meta: { icon: Target, label: 'Meta', tone: 'text-accent' },
  ajuste: { icon: SlidersHorizontal, label: 'Ajuste', tone: 'text-accent' },
}
const SHORT = 5

/** Lo que cambió en tu agenda con un mensaje (docs/20 §5): cada renglón abre su tarea. */
export function ChangesCard({ changes, undone }: { changes: Change[]; undone?: boolean }) {
  const [all, setAll] = useState(false)
  const tasks = useAppStore((state) => state.tasks)
  const shown = all ? changes : changes.slice(0, SHORT)
  return (
    <div className={cn('overflow-hidden rounded-card border border-line bg-surface', undone && 'opacity-60')}>
      <ul className="divide-y divide-line">
        {shown.map((change, index) => {
          const { icon: Icon, label, tone } = LOOK[change.kind]
          const exists = change.taskId && !undone && tasks.some((task) => task.id === change.taskId)
          const row = (
            <>
              <Icon size={16} aria-hidden="true" className={cn('mt-0.5 shrink-0', tone)} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={cn('break-words text-aux font-medium text-text', (undone || change.kind === 'borrada') && 'line-through decoration-muted')}>
                  <span className="sr-only">{label}: </span>
                  {change.title}
                </span>
                {change.detail && <span className="break-words text-micro text-muted">{change.detail}</span>}
              </span>
              {exists && <ChevronRight size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-muted" />}
            </>
          )
          return (
            <li key={`${change.taskId ?? change.title}-${index}`}>
              {exists ? (
                <Link
                  to={`/tarea/${change.taskId}`}
                  className="flex min-h-[48px] items-start gap-3 px-3.5 py-2.5 transition-colors duration-150 ease-out hover:bg-elevated focus-visible:ring-inset focus-visible:ring-offset-0"
                >
                  {row}
                </Link>
              ) : (
                <div className="flex min-h-[48px] items-start gap-3 px-3.5 py-2.5">{row}</div>
              )}
            </li>
          )
        })}
      </ul>
      {changes.length > SHORT && (
        <button
          type="button"
          onClick={() => setAll((value) => !value)}
          className="min-h-[44px] w-full border-t border-line px-3.5 text-left text-aux text-muted transition-colors duration-150 ease-out hover:bg-elevated hover:text-text focus-visible:ring-inset focus-visible:ring-offset-0"
        >
          {all ? 'Ver menos' : `Ver ${changes.length - SHORT} más`}
        </button>
      )}
    </div>
  )
}
