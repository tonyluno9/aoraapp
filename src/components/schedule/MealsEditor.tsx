import { Input } from '@/components/ui'
import { cn } from '@/lib/cn'
import { minutesToClock } from '@/lib/dates'
import { mealTemplate, type Meal } from '@/lib/meals'

/**
 * ¿Cuántas comidas haces y a qué hora? (docs/19 §Comidas). Se usa en la bienvenida y en
 * Ajustes → Horario. Al cambiar cuántas, se sugieren horas según tu sueño; cada una se ajusta.
 */
export function MealsEditor({
  meals,
  wakeMin,
  bedtimeMin,
  onChange,
}: {
  meals: Meal[]
  wakeMin: number
  bedtimeMin: number
  onChange: (meals: Meal[]) => void
}) {
  const setCount = (count: number) => {
    // Las que ya tenía se quedan con su hora; las nuevas toman la sugerida.
    const template = mealTemplate(count, wakeMin, bedtimeMin)
    onChange(template.map((meal) => meals.find((current) => current.label === meal.label) ?? meal))
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className="text-aux text-text">¿Cuántas comidas haces al día?</span>
        <div className="grid grid-cols-5 gap-2" role="group" aria-label="Comidas al día">
          {[1, 2, 3, 4, 5].map((count) => (
            <button
              key={count}
              type="button"
              aria-pressed={meals.length === count}
              onClick={() => setCount(count)}
              className={cn(
                'flex min-h-[44px] items-center justify-center rounded-button border text-aux transition-colors duration-150 ease-out',
                meals.length === count ? 'border-accent bg-accentDim text-text' : 'border-line bg-surface text-muted hover:border-lineStrong hover:text-text',
              )}
            >
              <span className="measured">{count}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {meals.map((meal, index) => (
          <label key={meal.label} className="flex min-w-0 flex-col gap-1.5">
            <span className="text-micro text-muted">{meal.label}</span>
            <Input
              type="time"
              step={900}
              value={minutesToClock(meal.startMin)}
              onChange={(event) => {
                const match = /^(\d{1,2}):(\d{2})$/.exec(event.target.value)
                if (!match) return
                const startMin = Number(match[1]) * 60 + Number(match[2])
                onChange(meals.map((item, i) => (i === index ? { ...item, startMin } : item)))
              }}
              className="!px-2.5 tabular-nums"
            />
          </label>
        ))}
      </div>
    </div>
  )
}
