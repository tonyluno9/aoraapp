import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react'
import { Screen } from '@/components/layout/Screen'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { Button, Card, EmptyState } from '@/components/ui'
import { useAppStore, useVisibleTasks } from '@/store/useAppStore'
import { usePlanContext } from '@/lib/usePlanContext'
import { computeDayCapacity } from '@/lib/capacity'
import { weekReview, type WeekReview } from '@/lib/weekInsights'
import { CATEGORIES } from '@/lib/types'
import { callAI } from '@/lib/ai/client'
import { useAIStatus } from '@/lib/ai/status'
import { CLOUD_ENABLED } from '@/lib/cloud/mode'
import { DAY_NAME, addDays, formatDuration, toDate, weekDates, weekStart } from '@/lib/dates'
import { cn } from '@/lib/cn'

const CATEGORY_TITLE: Record<string, string> = {
  escuela: 'Escuela',
  trabajo: 'Trabajo',
  salud: 'Salud',
  personal: 'Personal',
  deporte: 'Deporte',
}

/** Explicación con plantillas, sin IA (Gratis y modo local, docs/07 §3.1). */
function templateExplanation(review: WeekReview, targetMin: number): string[] {
  const lines: string[] = []
  if (review.planned > 0) {
    const share = Math.round((review.done / review.planned) * 100)
    lines.push(`Terminaste ${review.done} de ${review.planned} tareas (${share}%).`)
  }
  const top = CATEGORIES.map((category) => [category, review.minutesByCategory[category]] as const)
    .filter(([, minutes]) => minutes > 0)
    .sort((a, b) => b[1] - a[1])[0]
  if (top) lines.push(`Donde más tiempo pusiste: ${CATEGORY_TITLE[top[0]].toLowerCase()} (${formatDuration(top[1])}).`)
  if (review.travelMin > 0) lines.push(`Te moviste ${formatDuration(review.travelMin)} entre tus lugares.`)
  if (review.sleepAverageMin !== null) {
    const short = review.sleepNights.filter((night) => night.minutes !== null && night.minutes < targetMin - 30).length
    lines.push(
      short > 0
        ? `${short === 1 ? 'Una noche te quedaste' : `${short} noches te quedaste`} corto de sueño.`
        : 'Dormiste lo que querías casi todas las noches.',
    )
  }
  if (review.busiest) {
    const day = toDate(`${review.busiest.dateISO}T12:00:00`)
    lines.push(`El día más cargado fue el ${DAY_NAME[day.getDay()]} (${review.busiest.percent}%).`)
  }
  return lines
}

/** Repaso semanal (docs/09 §3.1): números de la app y, si se puede, la IA los explica. */
export function ReviewScreen() {
  const tasks = useVisibleTasks()
  const availability = useAppStore((state) => state.availability)
  const sleepLogs = useAppStore((state) => state.sleepLogs)
  const profile = useAppStore((state) => state.profile)
  const plan = useAppStore((state) => state.user.plan)
  const recordQuota = useAIStatus((state) => state.recordQuota)
  const { capacity: options } = usePlanContext()
  const [anchor, setAnchor] = useState(() => weekStart(new Date()))
  const [explanation, setExplanation] = useState<{ lines: string[]; source: 'ia' | 'app' } | null>(null)
  const [busy, setBusy] = useState(false)

  const days = useMemo(() => weekDates(anchor), [anchor])
  const capacities = useMemo(
    () => days.map((day) => computeDayCapacity(day, tasks, availability, options)),
    [days, tasks, availability, options],
  )
  const review = useMemo(() => weekReview(days, capacities, tasks, sleepLogs), [days, capacities, tasks, sleepLogs])
  const maxCategory = Math.max(1, ...CATEGORIES.map((category) => review.minutesByCategory[category]))
  const donePercent = review.planned > 0 ? Math.round((review.done / review.planned) * 100) : 0
  const maxSleep = Math.max(profile.sleepTargetMin + 60, ...review.sleepNights.map((night) => night.minutes ?? 0))
  const empty = review.planned === 0 && review.sleepAverageMin === null

  const explain = async () => {
    const fallback = templateExplanation(review, profile.sleepTargetMin)
    if (!CLOUD_ENABLED) {
      setExplanation({ lines: fallback, source: 'app' })
      return
    }
    setBusy(true)
    const result = await callAI({
      action: 'analyze_day',
      context: { agenda: '', now: new Date().toISOString(), tz: profile.timezone, locale: 'es-MX' },
      payload: {
        periodo: 'semana',
        planeadas: review.planned,
        hechas: review.done,
        minutos_por_categoria: review.minutesByCategory,
        traslados_min: review.travelMin,
        sueno_promedio_min: review.sleepAverageMin,
        meta_sueno_min: profile.sleepTargetMin,
        dias_sobrecargados: review.overloadedDays,
      },
    })
    setBusy(false)
    if (result.ok) {
      recordQuota(result.quota)
      setExplanation({ lines: [result.result.headline, ...result.result.bullets], source: 'ia' })
    } else {
      setExplanation({ lines: [...fallback, result.message_es], source: 'app' })
    }
  }

  return (
    <Screen wide className="max-w-4xl">
      <div className="flex flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-title font-medium text-text">Repaso semanal</h2>
            <p className="text-aux text-muted">
              Del {days[0].getDate()} al {days[6].getDate()} de {days[6].toLocaleDateString('es-MX', { month: 'long' })}. Los
              números los calcula la app.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" iconOnly aria-label="Semana anterior" onClick={() => { setAnchor((value) => addDays(value, -7)); setExplanation(null) }}>
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <Button size="sm" onClick={() => { setAnchor(weekStart(new Date())); setExplanation(null) }}>
              Esta semana
            </Button>
            <Button size="sm" iconOnly aria-label="Semana siguiente" onClick={() => { setAnchor((value) => addDays(value, 7)); setExplanation(null) }}>
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          </div>
        </header>

        {empty ? (
          <EmptyState title="Tu primer repaso llega el domingo" description="Usa la app esta semana y te enseño cómo te fue." />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <Card className="flex items-center gap-4">
                <CapacityRing value={donePercent} size="md" overloaded={false} label="Tareas terminadas" />
                <div className="flex flex-col">
                  <p className="text-subtitle tabular-nums text-text">
                    {review.done} <span className="text-aux text-muted">de {review.planned}</span>
                  </p>
                  <p className="text-aux text-muted">tareas hechas</p>
                </div>
              </Card>
              <Card className="flex flex-col justify-center gap-1">
                <p className="text-subtitle tabular-nums text-text">{formatDuration(review.travelMin)}</p>
                <p className="text-aux text-muted">en traslados</p>
              </Card>
              <Card className="flex flex-col justify-center gap-1">
                <p className={cn('text-subtitle tabular-nums', review.overloadedDays.length > 0 ? 'text-warn' : 'text-text')}>
                  {review.overloadedDays.length}
                </p>
                <p className="text-aux text-muted">
                  {review.overloadedDays.length === 1 ? 'día sobrecargado' : 'días sobrecargados'}
                </p>
              </Card>
            </div>

            <div className="grid gap-4 nav:grid-cols-2">
              <Card className="flex flex-col gap-3">
                <h3 className="text-body text-text">Horas por categoría</h3>
                <ul className="flex flex-col gap-2">
                  {CATEGORIES.map((category) => {
                    const minutes = review.minutesByCategory[category]
                    return (
                      <li key={category} className="grid grid-cols-[88px_1fr_84px] items-center gap-3 text-aux">
                        <span className="text-text">{CATEGORY_TITLE[category]}</span>
                        <span className="h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
                          <span className="block h-full rounded-full bg-accent" style={{ width: `${(minutes / maxCategory) * 100}%` }} />
                        </span>
                        <span className="text-right tabular-nums text-muted">{minutes > 0 ? formatDuration(minutes) : '—'}</span>
                      </li>
                    )
                  })}
                </ul>
              </Card>

              <Card className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-body text-text">Sueño</h3>
                  <span className="text-aux text-muted">
                    {review.sleepAverageMin === null ? 'sin registros' : `promedio ${formatDuration(review.sleepAverageMin)}`}
                  </span>
                </div>
                <ol className="grid grid-cols-7 items-end gap-2" aria-label="Noches de la semana">
                  {review.sleepNights.map((night) => {
                    const day = toDate(`${night.date}T12:00:00`)
                    const short = night.minutes !== null && night.minutes < profile.sleepTargetMin - 30
                    return (
                      <li key={night.date} className="flex flex-col items-center gap-1">
                        <span className="flex h-24 w-full items-end justify-center rounded-[6px] bg-elevated">
                          <span
                            aria-hidden="true"
                            className={cn('w-3/5 rounded-t-[4px]', short ? 'bg-warn' : 'bg-accent')}
                            style={{ height: `${((night.minutes ?? 0) / maxSleep) * 100}%` }}
                          />
                        </span>
                        <span className="text-micro text-muted">
                          {DAY_NAME[day.getDay()].charAt(0).toUpperCase()}
                          <span className="sr-only">
                            {' '}
                            {DAY_NAME[day.getDay()]}: {night.minutes === null ? 'sin registro' : formatDuration(night.minutes)}
                          </span>
                        </span>
                      </li>
                    )
                  })}
                </ol>
                <Link to="/ajustes/sueno" className="w-fit text-aux text-muted underline-offset-4 hover:text-text hover:underline">
                  Registrar o cambiar tu meta
                </Link>
              </Card>
            </div>

            <Card className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-body text-text">¿Cómo te fue?</h3>
                <Button variant="primary" size="sm" loading={busy} onClick={() => void explain()}>
                  <Sparkles size={14} aria-hidden="true" />
                  Explícamelo
                </Button>
              </div>
              {explanation ? (
                <div className="flex flex-col gap-1.5" aria-live="polite">
                  {explanation.lines.map((line) => (
                    <p key={line} className="text-aux text-text">
                      {line}
                    </p>
                  ))}
                  <p className="text-micro text-muted">
                    {explanation.source === 'ia' ? 'Explicado con IA a partir de tus números.' : 'Hecho por la app con tus números, sin IA.'}
                  </p>
                </div>
              ) : (
                <p className="text-aux text-muted">
                  {CLOUD_ENABLED && plan === 'pro'
                    ? 'La IA te lo explica en pocas líneas con estos números.'
                    : 'Te lo resumo en pocas líneas con estos números.'}
                </p>
              )}
            </Card>
          </>
        )}
      </div>
    </Screen>
  )
}
