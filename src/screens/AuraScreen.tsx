import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Screen } from '@/components/layout/Screen'
import { Button, Card } from '@/components/ui'
import { Segmented } from '@/components/ui/Segmented'
import { ProposalsCard } from '@/components/aura/ProposalsCard'
import { useAppStore, useVisibleTasks } from '@/store/useAppStore'
import { useActivityStore, type ActivityKind } from '@/store/useActivityStore'
import { NUDGE_LEVELS, planNudges } from '@/lib/nudges'
import { dayKey, formatTime, startOfDay } from '@/lib/dates'
import type { NudgeLevel } from '@/lib/types'

const KIND_LABEL: Record<ActivityKind, string> = {
  voz: 'Por voz',
  meta: 'Metas',
  memoria: 'Aprendió',
  propuesta: 'Aprobaste',
  aviso: 'Desde un aviso',
  repaso: 'Repaso nocturno',
}

function dayLabel(iso: string, now: Date): string {
  const diff = Math.round((startOfDay(new Date(iso)).getTime() - startOfDay(now).getTime()) / 86_400_000)
  if (diff === 0) return 'Hoy'
  if (diff === -1) return 'Ayer'
  if (diff === 1) return 'Mañana'
  const text = new Date(iso).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * Aura (docs/17 §3.4), como el registro de Muse: qué tanto te avisa por su cuenta, lo que planea
 * hacer (avisos de las próximas horas, propuestas que esperan tu aprobación, el repaso de la
 * madrugada) y todo lo que ha hecho.
 */
export function AuraScreen() {
  const profile = useAppStore((state) => state.profile)
  const setProfile = useAppStore((state) => state.setProfile)
  const availability = useAppStore((state) => state.availability)
  const tasks = useVisibleTasks()
  const entries = useActivityStore((state) => state.entries)
  const clear = useActivityStore((state) => state.clear)
  const level = profile.auraNudges ?? 'normal'
  const now = useMemo(() => new Date(), [])

  const upcoming = useMemo(
    () => planNudges(tasks, { profile, availability, goals: profile.goals }, now.getTime()).slice(0, 6),
    [tasks, profile, availability, now],
  )
  const days = useMemo(() => {
    const map = new Map<string, typeof entries>()
    for (const entry of entries) {
      const key = dayKey(new Date(entry.at))
      map.set(key, [...(map.get(key) ?? []), entry])
    }
    return [...map.entries()]
  }, [entries])
  const activeGoals = (profile.goals ?? []).filter((goal) => goal.status === 'activa').length

  return (
    <Screen>
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h2 className="text-title font-medium tracking-[-0.03em] text-text">Aura</h2>
          <p className="text-aux text-muted">Lo que hace por ti, lo que planea y todo lo que ha hecho. Nada importante se mueve sin que lo apruebes.</p>
        </header>

        <Card className="flex flex-col gap-3">
          <Segmented<NudgeLevel>
            label="Qué tanto te avisa por su cuenta"
            value={level}
            onChange={(value) => setProfile({ auraNudges: value })}
            options={NUDGE_LEVELS.map((item) => ({ value: item.value, label: item.label }))}
          />
          <p className="text-micro text-muted">{NUDGE_LEVELS.find((item) => item.value === level)?.hint} Nunca en tus horas de sueño.</p>
          {!profile.notificationsEnabled && level !== 'apagado' && (
            <p className="border-t border-line pt-3 text-aux text-text">
              Para que te lleguen, activa las notificaciones.{' '}
              <Link to="/ajustes/notificaciones" className="text-accent underline underline-offset-4">
                Activarlas
              </Link>
            </p>
          )}
        </Card>

        <ProposalsCard limit={5} />

        <section aria-labelledby="plans-title" className="flex flex-col gap-2">
          <h3 id="plans-title" className="text-body font-medium text-text">
            Lo que planea
          </h3>
          <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
            {upcoming.map((item) => (
              <li key={item.key} className="flex flex-col gap-0.5 px-4 py-3">
                <span className="text-micro text-muted">
                  {dayLabel(new Date(item.at).toISOString(), now)} a las {formatTime(new Date(item.at).toISOString())}
                </span>
                <span className="text-aux text-text">{item.title}</span>
              </li>
            ))}
            {activeGoals > 0 && (
              <li className="px-4 py-3 text-aux text-text">
                Cada día reviso tus {activeGoals === 1 ? 'meta' : `${activeGoals} metas`} y agendo lo que falte.
              </li>
            )}
            {profile.memoryEnabled !== false && <li className="px-4 py-3 text-aux text-text">En la madrugada repaso lo que sé de ti y tu semana.</li>}
            {upcoming.length === 0 && activeGoals === 0 && profile.memoryEnabled === false && (
              <li className="px-4 py-3 text-aux text-muted">Por ahora nada.</li>
            )}
          </ul>
        </section>

        <section aria-labelledby="done-title" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <h3 id="done-title" className="text-body font-medium text-text">
              Lo que hizo
            </h3>
            {entries.length > 0 && (
              <Button size="sm" variant="ghost" onClick={clear}>
                Borrar registro
              </Button>
            )}
          </div>
          {days.length === 0 ? (
            <p className="rounded-card border border-line bg-surface p-4 text-aux text-muted">
              Todavía nada. Aquí verás cada cambio que haga: por voz, por sus metas, en su repaso o con tu aprobación.
            </p>
          ) : (
            days.map(([key, items]) => (
              <div key={key} className="flex flex-col gap-1.5">
                <span className="text-micro font-medium text-muted">{dayLabel(items[0].at, now)}</span>
                <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
                  {items.map((entry) => (
                    <li key={entry.id} className="flex flex-col gap-0.5 px-4 py-3">
                      <span className="text-micro text-muted">
                        {formatTime(entry.at)} · {KIND_LABEL[entry.kind]}
                      </span>
                      <span className="text-aux text-text">{entry.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </section>
      </div>
    </Screen>
  )
}
