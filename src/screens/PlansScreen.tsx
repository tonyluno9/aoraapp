import { useState } from 'react'
import { Check, Minus, Sparkles } from 'lucide-react'
import { Screen } from '@/components/layout/Screen'
import { Button, Card, Chip } from '@/components/ui'
import { Segmented } from '@/components/ui/Segmented'
import { useAppStore } from '@/store/useAppStore'
import { BILLING_ENABLED, PLAN_LIMITS, PRICES, TRIAL_DAYS, annualSavingsPercent, monthlyEquivalent } from '@/lib/plans'
import { cn } from '@/lib/cn'

type Billing = 'mensual' | 'anual'

/** Lo que no usa IA es igual en todos los planes (docs/07 §3.1). */
const FREE_FOR_ALL = [
  'Captura por voz y por texto con el intérprete de la app',
  'Acomodo automático, anillo de carga y sobrecarga',
  'Reorganizar la semana con reglas ("todo a la mañana")',
  'Lugares, traslados estimados y recordatorios por lugar',
  'Calendarios y apps conectadas',
  'Sincronización entre dispositivos y tareas compartidas',
  'Repaso semanal con tus números',
]

interface Row {
  label: string
  gratis: string | boolean
  pro: string | boolean
}

const AI_ROWS: Row[] = [
  {
    label: 'Frases difíciles revisadas con IA',
    gratis: `${PLAN_LIMITS.gratis.frase.limit} al día`,
    pro: `${PLAN_LIMITS.pro.frase.limit} al día`,
  },
  {
    label: 'Reorganizar la semana con IA',
    gratis: `${PLAN_LIMITS.gratis.replan.limit} por semana`,
    pro: `${PLAN_LIMITS.pro.replan.limit} al día`,
  },
  {
    label: 'Traslados con Google Maps',
    gratis: `${PLAN_LIMITS.gratis.maps.limit} al mes`,
    pro: `${PLAN_LIMITS.pro.maps.limit} al mes`,
  },
  { label: 'Resumen del día y repaso explicados por la IA', gratis: false, pro: true },
]

export function PlansScreen() {
  const plan = useAppStore((state) => state.user.plan)
  const [billing, setBilling] = useState<Billing>('mensual')
  const savings = annualSavingsPercent(PRICES.pro.mensual, PRICES.pro.anual)

  const price = (kind: 'pro' | 'estudiante') =>
    billing === 'mensual'
      ? { main: `$${PRICES[kind].mensual}`, unit: 'al mes', note: null }
      : {
          main: `$${PRICES[kind].anual}`,
          unit: 'al año',
          note: `$${monthlyEquivalent(PRICES[kind].anual)} al mes`,
        }

  return (
    <Screen wide className="max-w-5xl">
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h2 className="text-title font-medium text-text">Planes</h2>
          <p className="max-w-2xl text-aux text-muted">
            Todo lo que hace la app con sus reglas es gratis y sin límite. Lo único que cambia entre planes es cuánta IA
            usas: la que revisa frases difíciles y reorganiza tu semana. Precios en pesos, IVA incluido.
          </p>
        </header>

        <Segmented
          label="Forma de pago"
          hiddenLabel
          value={billing}
          options={[
            { value: 'mensual', label: 'Mensual' },
            { value: 'anual', label: 'Anual', hint: `ahorras ${savings}%` },
          ]}
          onChange={setBilling}
          className="max-w-xs"
        />

        <div className="grid gap-4 nav:grid-cols-3">
          <PlanCard
            name="Gratis"
            main="$0"
            unit="para siempre"
            note="Para empezar y para semanas tranquilas"
            current={plan === 'gratis'}
            rows={AI_ROWS.map((row) => ({ label: row.label, value: row.gratis }))}
          />
          <PlanCard
            name="Pro"
            highlighted
            {...price('pro')}
            note={price('pro').note ?? `Prueba ${TRIAL_DAYS} días sin tarjeta`}
            current={plan === 'pro'}
            rows={AI_ROWS.map((row) => ({ label: row.label, value: row.pro }))}
            cta
          />
          <PlanCard
            name="Pro estudiante"
            {...price('estudiante')}
            note={price('estudiante').note ?? 'Con correo escolar o credencial'}
            current={false}
            rows={AI_ROWS.map((row) => ({ label: row.label, value: row.pro }))}
            cta
          />
        </div>

        <Card className="flex flex-col gap-3">
          <p className="text-body text-text">En todos los planes, sin límite</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {FREE_FOR_ALL.map((item) => (
              <li key={item} className="flex items-start gap-2 text-aux text-text">
                <Check size={14} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </Card>

        <p className="text-micro text-muted">
          «Uso justo» en Pro: los topes evitan abuso, no te limitan en una semana normal. La prueba de {TRIAL_DAYS} días no
          se convierte en cobro sola: al terminar vuelves a Gratis si no eliges un plan.
        </p>
      </div>
    </Screen>
  )
}

function PlanCard({
  name,
  main,
  unit,
  note,
  rows,
  current,
  highlighted = false,
  cta = false,
}: {
  name: string
  main: string
  unit: string
  note: string
  rows: Array<{ label: string; value: string | boolean }>
  current: boolean
  highlighted?: boolean
  cta?: boolean
}) {
  return (
    <Card className={cn('flex flex-col gap-5', highlighted && 'border-accent ring-1 ring-accent')}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-subtitle text-text">{name}</p>
        {current ? <Chip tone="accent">Tu plan</Chip> : highlighted ? <Chip tone="accent">Recomendado</Chip> : null}
      </div>
      <div className="flex flex-col gap-1">
        <p className="flex items-baseline gap-1.5">
          <span className="text-title font-medium tabular-nums text-text">{main}</span>
          <span className="text-aux text-muted">{unit}</span>
        </p>
        <p className="text-micro text-muted">{note}</p>
      </div>
      <ul className="flex flex-col gap-2.5">
        {rows.map((row) => (
          <li key={row.label} className="flex items-start justify-between gap-3 text-aux">
            <span className={row.value === false ? 'text-muted' : 'text-text'}>{row.label}</span>
            {typeof row.value === 'string' ? (
              <span className="shrink-0 tabular-nums text-text">{row.value}</span>
            ) : row.value ? (
              <Check size={14} className="mt-0.5 shrink-0 text-accent" aria-label="Incluido" />
            ) : (
              <Minus size={14} className="mt-0.5 shrink-0 text-muted" aria-label="No incluido" />
            )}
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-col gap-1.5">
        {current ? (
          <Button fullWidth disabled>
            Tu plan actual
          </Button>
        ) : cta ? (
          <>
            <Button variant={highlighted ? 'primary' : 'secondary'} fullWidth disabled={!BILLING_ENABLED}>
              <Sparkles size={14} aria-hidden="true" />
              Empezar prueba gratis
            </Button>
            {!BILLING_ENABLED && <p className="text-center text-micro text-muted">Disponible pronto</p>}
          </>
        ) : null}
      </div>
    </Card>
  )
}
