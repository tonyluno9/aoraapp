import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, CornerDownRight, Plus, Users, X } from 'lucide-react'
import type { Task } from '@/lib/types'
import { Button, Card, Input } from '@/components/ui'
import { useAppStore } from '@/store/useAppStore'
import { CLOUD_ENABLED } from '@/lib/cloud/mode'
import { formatDuration } from '@/lib/dates'
import { cn } from '@/lib/cn'

/** Pasos (tareas hijas con `parentId`) y personas con las que se comparte. */
export function TaskRelations({ task }: { task: Task }) {
  const tasks = useAppStore((state) => state.tasks)
  const addTask = useAppStore((state) => state.addTask)
  const updateTask = useAppStore((state) => state.updateTask)
  const toggleComplete = useAppStore((state) => state.toggleComplete)
  const [step, setStep] = useState('')
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState<string | null>(null)

  const parent = task.parentId ? tasks.find((item) => item.id === task.parentId) : undefined
  const children = tasks.filter((item) => item.parentId === task.id)
  const done = children.filter((item) => item.status === 'completada').length
  const shared = task.sharedWith ?? []

  const addStep = () => {
    const title = step.trim()
    if (!title) return
    addTask({
      title,
      category: task.category,
      priority: task.priority,
      status: 'pendiente',
      durationMin: 30,
      scheduledAt: null,
      deadline: task.deadline,
      locked: false,
      source: 'manual',
      parentId: task.id,
      placeId: task.placeId,
    })
    setStep('')
  }

  const addPerson = () => {
    const value = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setEmailError('Escribe un correo válido.')
      return
    }
    if (!shared.includes(value)) updateTask(task.id, { sharedWith: [...shared, value] })
    setEmail('')
    setEmailError(null)
  }

  return (
    <Card className="flex flex-col gap-5">
      {parent && (
        <p className="flex items-center gap-2 text-aux text-muted">
          <CornerDownRight size={14} aria-hidden="true" />
          Es un paso de{' '}
          <Link to={`/tarea/${parent.id}`} className="text-text underline underline-offset-4">
            {parent.title}
          </Link>
        </p>
      )}

      <section aria-labelledby="pasos" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h3 id="pasos" className="text-body text-text">
            Pasos
          </h3>
          {children.length > 0 && (
            <span className="text-aux tabular-nums text-muted">
              {done} de {children.length}
            </span>
          )}
        </div>
        {children.length > 0 && (
          <ul className="flex flex-col gap-1">
            {children.map((child) => {
              const complete = child.status === 'completada'
              return (
                <li key={child.id} className="flex items-center gap-3 rounded-button px-1 py-1">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={complete}
                    aria-label={`Marcar "${child.title}" como ${complete ? 'pendiente' : 'hecho'}`}
                    onClick={() => toggleComplete(child.id)}
                    className={cn(
                      'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 ease-out',
                      complete ? 'border-accent bg-accent text-ink' : 'border-lineStrong hover:border-accent',
                    )}
                  >
                    {complete && <Check size={12} aria-hidden="true" />}
                  </button>
                  <Link
                    to={`/tarea/${child.id}`}
                    className={cn('flex-1 truncate text-aux', complete ? 'text-muted line-through' : 'text-text')}
                  >
                    {child.title}
                  </Link>
                  <span className="text-micro text-muted">
                    {child.scheduledAt ? 'agendado' : 'sin agendar'} · {formatDuration(child.durationMin)}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            addStep()
          }}
        >
          <Input aria-label="Nuevo paso" value={step} placeholder="Agregar un paso…" onChange={(event) => setStep(event.target.value)} />
          <Button type="submit" iconOnly aria-label="Agregar paso" disabled={!step.trim()}>
            <Plus size={16} aria-hidden="true" />
          </Button>
        </form>
        <p className="text-micro text-muted">Los pasos nuevos quedan en Pendientes; «Acomodar todo» les busca hueco antes de la fecha límite.</p>
      </section>

      <section aria-labelledby="compartida" className="flex flex-col gap-3 border-t border-line pt-4">
        <h3 id="compartida" className="flex items-center gap-2 text-body text-text">
          <Users size={16} className="text-muted" aria-hidden="true" />
          Compartida con
        </h3>
        {shared.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {shared.map((person) => (
              <li key={person} className="flex items-center gap-1 rounded-full border border-lineStrong py-0.5 pl-3 pr-1 text-aux text-text">
                {person}
                <button
                  type="button"
                  aria-label={`Dejar de compartir con ${person}`}
                  onClick={() => updateTask(task.id, { sharedWith: shared.filter((item) => item !== person) })}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-muted hover:bg-elevated hover:text-text"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            addPerson()
          }}
        >
          <Input
            aria-label="Correo de la persona"
            aria-invalid={emailError ? true : undefined}
            type="email"
            value={email}
            placeholder="correo@ejemplo.com"
            onChange={(event) => {
              setEmail(event.target.value)
              setEmailError(null)
            }}
          />
          <Button type="submit" disabled={!email.trim()}>
            Compartir
          </Button>
        </form>
        {emailError && (
          <p className="text-micro text-danger" aria-live="polite">
            {emailError}
          </p>
        )}
        {!CLOUD_ENABLED && (
          <p className="text-micro text-muted">
            Compartir de verdad necesita una cuenta: por ahora la lista se guarda en este navegador y se envía cuando inicies
            sesión.
          </p>
        )}
      </section>
    </Card>
  )
}
