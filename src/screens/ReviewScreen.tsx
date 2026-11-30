import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Play, Sparkles } from 'lucide-react'
import { Screen } from '@/components/layout/Screen'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { WeekRewind } from '@/components/rewind/WeekRewind'
import { Button, Card, EmptyState } from '@/components/ui'
import { useAppStore, useVisibleTasks } from '@/store/useAppStore'
import { usePlanContext } from '@/lib/usePlanContext'
import { computeDayCapacity } from '@/lib/capacity'
import { weekReview, type WeekReview } from '@/lib/weekInsights'
import {
  CATEGORY_TITLE,
  compactDuration,
  dayName,
  signedDelta,
  weekRewind,
  type WeekRewind as WeekRewindData,
} from '@/lib/weekRewind'
import { CATEGORIES } from '@/lib/types'
import { callAI } from '@/lib/ai/client'
import { useAIStatus } from '@/lib/ai/status'
import { CLOUD_ENABLED } from '@/lib/cloud/mode'
import { DAY_INITIAL, DAY_NAME, addDays, formatDuration, toDate, weekDates, weekStart } from '@/lib/dates'
import { cn } from '@/lib/cn'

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

/** "+1 h 10" o "−25" entre dos duraciones; "igual" si no cambió; "—" si falta una. */
function durationDelta(current: number | null, previous: number | null): string {
  if (current === null || previous === null) return '—'
  if (current === previous) return 'igual'
  return `${current > previous ? '+' : '−'}${compactDuration(Math.abs(current - previous))}`
}

/**
 * Repaso semanal (docs/09 §3.1 y §18): números de la app en gráficas simples, el Rewind para
 * presumir la semana y, si se puede, la IA los explica.
 */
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
  // El Rewind vive en la dirección (?rewind=1) para que se pueda abrir directo.
  const [params, setParams] = useSearchParams()
  const rewindOpen = params.get('rewind') === '1'

  const days = useMemo(() => weekDates(anchor), [anchor])
  const capacities = useMemo(
    () => days.map((day) => computeDayCapacity(day, tasks, availability, options)),
    [days, tasks, availability, options],
  )
  const review = useMemo(() => weekReview(days, capacities, tasks, sleepLogs), [days, capacities, tasks, sleepLogs])
  const rewind = useMemo(
    () => weekRewind({ anchor, tasks, sleepLogs, sleepTargetMin: profile.sleepTargetMin }),
    [anchor, tasks, sleepLogs, profile.sleepTargetMin],
  )
  const donePercent = review.planned > 0 ? Math.round((review.done / review.planned) * 100) : 0
  const empty = review.planned === 0 && review.sleepAverageMin === null

  const moveWeek = (next: Date) => {
    setAnchor(next)
    setExplanation(null)
  }
  const setRewindOpen = (open: boolean) => {
    const next = new URLSearchParams(params)
    if (open) next.set('rewind', '1')
    else next.delete('rewind')
    setParams(next, { replace: !open })
  }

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
            <Button size="sm" iconOnly aria-label="Semana anterior" onClick={() => moveWeek(addDays(anchor, -7))}>
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <Button size="sm" onClick={() => moveWeek(weekStart(new Date()))}>
              Esta semana
            </Button>
            <Button size="sm" iconOnly aria-label="Semana siguiente" onClick={() => moveWeek(addDays(anchor, 7))}>
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          </div>
        </header>

        {empty ? (
          <EmptyState title="Tu primer repaso llega el domingo" description="Usa la app esta semana y te enseño cómo te fue." />
        ) : (
          <>
            <RewindBand rewind={rewind} onOpen={() => setRewindOpen(true)} />

            {/* Tres cifras en una superficie partida por líneas finas. */}
            <div className="grid gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-3">
              <div className="flex items-center gap-4 bg-surface p-4">
                <CapacityRing value={donePercent} size="md" overloaded={false} label="Tareas terminadas" />
                <div className="flex flex-col">
                  <p className="measured text-subtitle text-text">
                    {review.done} <span className="text-aux text-muted">de {review.planned}</span>
                  </p>
                  <p className="text-aux text-muted">tareas hechas</p>
                </div>
              </div>
              <div className="flex flex-col justify-center gap-1 bg-surface p-4">
                <p className="measured text-subtitle text-text">{formatDuration(review.travelMin)}</p>
                <p className="text-aux text-muted">en traslados</p>
              </div>
              <div className="flex flex-col justify-center gap-1 bg-surface p-4">
                <p className={cn('measured text-subtitle', review.overloadedDays.length > 0 ? 'text-warn' : 'text-text')}>
                  {review.overloadedDays.length}
                </p>
                <p className="text-aux text-muted">
                  {review.overloadedDays.length === 1 ? 'día sobrecargado' : 'días sobrecargados'}
                </p>
              </div>
            </div>

            <div className="grid gap-4 nav:grid-cols-2">
              <DoneByDayChart rewind={rewind} />
              <CategoryChart rewind={rewind} />
              <SleepChart rewind={rewind} />
              <ComparisonTable rewind={rewind} />
            </div>

            <Card className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-body text-text">¿Cómo te fue?</h3>
                <Button size="sm" loading={busy} onClick={() => void explain()}>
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
      {rewindOpen && rewind.hasRewind && <WeekRewind rewind={rewind} onClose={() => setRewindOpen(false)} />}
    </Screen>
  )
}

// ---------------------------------------------------------------------------
// Piezas del repaso (docs/09 §18): barras hechas con cajas, sin biblioteca de gráficas.
// Un acento para lo cumplido; lo planeado y la semana pasada van en neutro.
// ---------------------------------------------------------------------------

function RewindBand({ rewind, onOpen }: { rewind: WeekRewindData; onOpen: () => void }) {
  return (
    <section
      aria-labelledby="rewind-title"
      className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 shadow-card sm:flex-row sm:items-center"
    >
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <CapacityRing
          value={rewind.totals.planned > 0 ? (rewind.totals.done / rewind.totals.planned) * 100 : 0}
          size="md"
          showValue={false}
          decorative
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 id="rewind-title" className="text-body font-medium text-text">
            Rewind de tu semana
          </h3>
          <p className="text-aux text-muted">
            {rewind.hasRewind
              ? 'Tus cifras de la semana, una por pantalla, y una tarjeta para presumirla.'
              : 'Cuando cumplas tu primera tarea de la semana, aquí aparece tu Rewind.'}
          </p>
        </div>
      </div>
      {rewind.hasRewind && (
        <Button variant="primary" size="md" className="w-full sm:w-auto" onClick={onOpen}>
          <Play size={14} aria-hidden="true" />
          Ver Rewind
        </Button>
      )}
    </section>
  )
}

function ChartCard({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-body text-text">{title}</h3>
        {aside && <div className="text-aux text-muted">{aside}</div>}
      </div>
      {children}
    </Card>
  )
}

function Legend({ items }: { items: Array<{ label: string; swatch: string }> }) {
  return (
    <ul className="flex gap-3">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={cn('h-2 w-2 rounded-[2px]', item.swatch)} />
          {item.label}
        </li>
      ))}
    </ul>
  )
}

function ChartEmpty({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex min-h-[120px] items-center justify-center rounded-[8px] border border-dashed border-lineStrong px-4 text-center text-aux text-muted">
      {children}
    </p>
  )
}

function DoneByDayChart({ rewind }: { rewind: WeekRewindData }) {
  const max = Math.max(1, ...rewind.days.map((day) => day.planned))
  const best = rewind.bestDay?.dateISO
  return (
    <ChartCard
      title="Tareas cumplidas por día"
      aside={
        <Legend
          items={[
            { label: 'cumplidas', swatch: 'bg-accent' },
            { label: 'agendadas', swatch: 'bg-lineStrong/40' },
          ]}
        />
      }
    >
      {rewind.totals.planned === 0 ? (
        <ChartEmpty>Esta semana no tuviste tareas agendadas.</ChartEmpty>
      ) : (
        <ol className="grid h-40 grid-cols-7 items-end gap-2" aria-label="Tareas cumplidas por día">
          {rewind.days.map((day) => {
            const date = toDate(`${day.dateISO}T12:00:00`)
            const isBest = day.dateISO === best
            return (
              <li key={day.dateISO} className="flex h-full flex-col items-center justify-end gap-1.5">
                <span className={cn('measured text-micro', isBest ? 'text-text' : 'text-muted')} aria-hidden="true">
                  {day.planned > 0 ? `${day.done}/${day.planned}` : '—'}
                </span>
                <span className="relative flex w-full max-w-[28px] flex-1 items-end" aria-hidden="true">
                  <span
                    className="absolute inset-x-0 bottom-0 rounded-t-[3px] bg-lineStrong/40"
                    style={{ height: `${(day.planned / max) * 100}%` }}
                  />
                  <span className="relative w-full rounded-t-[3px] bg-accent" style={{ height: `${(day.done / max) * 100}%` }} />
                </span>
                <span className={cn('text-micro', isBest ? 'font-medium text-text' : 'text-muted')}>
                  {DAY_INITIAL[date.getDay()]}
                  <span className="sr-only">
                    {' '}
                    {dayName(day.dateISO)}: {day.done} de {day.planned} cumplidas
                  </span>
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </ChartCard>
  )
}

function CategoryChart({ rewind }: { rewind: WeekRewindData }) {
  const max = Math.max(1, ...rewind.categories.map((item) => item.plannedMin))
  return (
    <ChartCard
      title="Horas por categoría"
      aside={
        <Legend
          items={[
            { label: 'cumplidas', swatch: 'bg-accent' },
            { label: 'planeadas', swatch: 'bg-lineStrong/40' },
          ]}
        />
      }
    >
      <ul className="flex flex-col gap-3">
        {rewind.categories.map((item) => (
          <li key={item.category} className="grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-3 text-aux">
            <span className="text-text">{CATEGORY_TITLE[item.category]}</span>
            <span className="relative h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-lineStrong/40"
                style={{ width: `${(item.plannedMin / max) * 100}%` }}
              />
              <span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${(item.doneMin / max) * 100}%` }} />
            </span>
            <span className="measured whitespace-nowrap text-right text-micro text-muted">
              {item.plannedMin > 0 ? (
                <>
                  <span className="text-text">{compactDuration(item.doneMin)}</span>
                  <span className="sr-only"> cumplidas</span> de {compactDuration(item.plannedMin)}
                </>
              ) : (
                '—'
              )}
            </span>
          </li>
        ))}
      </ul>
    </ChartCard>
  )
}

const SLEEP_BAR_PX = 96

function SleepChart({ rewind }: { rewind: WeekRewindData }) {
  const { sleep } = rewind
  const max = Math.max(sleep.targetMin + 60, ...sleep.nights.map((night) => night.minutes ?? 0))
  return (
    <ChartCard
      title="Sueño contra tu meta"
      aside={
        sleep.averageMin === null ? (
          'sin registros'
        ) : (
          <span>
            promedio <span className="measured text-text">{compactDuration(sleep.averageMin)}</span> de{' '}
            <span className="measured">{compactDuration(sleep.targetMin)}</span>
          </span>
        )
      }
    >
      {sleep.logged === 0 ? (
        <ChartEmpty>No registraste tu sueño esta semana.</ChartEmpty>
      ) : (
        <ol className="grid grid-cols-7 items-end gap-2" aria-label="Noches de la semana">
          {sleep.nights.map((night) => {
            const date = toDate(`${night.date}T12:00:00`)
            return (
              <li key={night.date} className="flex flex-col items-center gap-1">
                <span className="relative flex w-full items-end justify-center rounded-[6px] bg-elevated" style={{ height: SLEEP_BAR_PX }}>
                  {/* La meta: una línea fina a su altura, la misma en las siete noches. */}
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 border-t border-text/50"
                    style={{ bottom: `${(sleep.targetMin / max) * 100}%` }}
                  />
                  {/* Sin registro: la pista vacía, sin barra. */}
                  {night.minutes !== null && (
                    <span
                      aria-hidden="true"
                      className={cn('w-3/5 rounded-t-[4px]', night.ok ? 'bg-accent' : 'bg-warn')}
                      style={{ height: `${(night.minutes / max) * 100}%` }}
                    />
                  )}
                </span>
                <span className="text-micro text-muted">
                  {DAY_INITIAL[date.getDay()]}
                  <span className="sr-only">
                    {' '}
                    {DAY_NAME[date.getDay()]}: {night.minutes === null ? 'sin registro' : formatDuration(night.minutes)}
                  </span>
                </span>
              </li>
            )
          })}
        </ol>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-aux text-muted">
        {sleep.logged > 0 && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="w-4 border-t border-text/50" />
            tu meta
          </span>
        )}
        <Link to="/ajustes/sueno" className="w-fit underline-offset-4 hover:text-text hover:underline">
          Registrar o cambiar tu meta
        </Link>
      </div>
    </ChartCard>
  )
}

function ComparisonTable({ rewind }: { rewind: WeekRewindData }) {
  const previous = rewind.previous
  return (
    <ChartCard title="Contra la semana pasada">
      {!previous ? (
        <ChartEmpty>La semana pasada no tuvo tareas agendadas; todavía no hay con qué comparar.</ChartEmpty>
      ) : (
        <table className="w-full text-aux">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th scope="col" className="pb-2 font-normal">
                <span className="sr-only">Cifra</span>
              </th>
              <th scope="col" className="pb-2 text-right font-normal">
                Pasada
              </th>
              <th scope="col" className="pb-2 text-right font-normal">
                Esta
              </th>
              <th scope="col" className="pb-2 text-right font-normal">
                Cambio
              </th>
            </tr>
          </thead>
          <tbody>
            {[
              {
                label: 'Tareas cumplidas',
                before: String(previous.done),
                now: String(rewind.totals.done),
                delta: signedDelta(rewind.totals.done, previous.done),
              },
              {
                label: 'Horas cumplidas',
                before: compactDuration(previous.focusMin),
                now: compactDuration(rewind.totals.focusMin),
                delta: durationDelta(rewind.totals.focusMin, previous.focusMin),
              },
              {
                label: 'Sueño promedio',
                before: previous.sleepAverageMin === null ? '—' : compactDuration(previous.sleepAverageMin),
                now: rewind.sleep.averageMin === null ? '—' : compactDuration(rewind.sleep.averageMin),
                delta: durationDelta(rewind.sleep.averageMin, previous.sleepAverageMin),
              },
            ].map((row) => (
              <tr key={row.label} className="border-b border-line last:border-0">
                <th scope="row" className="py-2.5 text-left font-normal text-text">
                  {row.label}
                </th>
                <td className="measured py-2.5 text-right text-muted">{row.before}</td>
                <td className="measured py-2.5 text-right text-text">{row.now}</td>
                <td className="measured py-2.5 text-right text-muted">{row.delta}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ChartCard>
  )
}
