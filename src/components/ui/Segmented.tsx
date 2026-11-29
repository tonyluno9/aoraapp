import { useId } from 'react'
import { cn } from '@/lib/cn'

interface SegmentedProps<T extends string> {
  label: string
  value: T
  options: Array<{ value: T; label: string; hint?: string }>
  onChange: (value: T) => void
  hiddenLabel?: boolean
  className?: string
}

/** Control segmentado (grupo de radios): flechas para cambiar, como manda ARIA. */
export function Segmented<T extends string>({ label, value, options, onChange, hiddenLabel, className }: SegmentedProps<T>) {
  const id = useId()
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <span id={id} className={cn('text-aux text-muted', hiddenLabel && 'sr-only')}>
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={id}
        className="grid gap-1 rounded-button border border-lineStrong bg-elevated p-1"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
        onKeyDown={(event) => {
          const index = options.findIndex((option) => option.value === value)
          const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
          if (!delta) return
          event.preventDefault()
          const next = options[(index + delta + options.length) % options.length]
          onChange(next.value)
          window.requestAnimationFrame(() =>
            (event.currentTarget.querySelector(`[data-value="${next.value}"]`) as HTMLElement | null)?.focus(),
          )
        }}
      >
        {options.map((option) => {
          const active = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              data-value={option.value}
              onClick={() => onChange(option.value)}
              className={cn(
                'flex min-h-[40px] flex-col items-center justify-center rounded-[10px] px-2 py-1 text-aux transition-colors duration-150 ease-out',
                active ? 'bg-surface text-text shadow-card ring-1 ring-accent' : 'text-muted hover:text-text',
              )}
            >
              {option.label}
              {option.hint && <span className="text-micro text-muted">{option.hint}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
