import { useMemo } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react'
import { Screen } from '@/components/layout/Screen'
import { VisitsCard } from '@/components/visits/VisitsCard'
import { DayDetail } from '@/components/calendar/DayDetail'
import { Button } from '@/components/ui'
import { addDays, dayKey, startOfDay, toDate } from '@/lib/dates'

/** Un día en detalle (docs/09 §3.1). Dentro del calendario es la vista Día (§19). */
export function DayScreen() {
  const { fecha } = useParams<{ fecha: string }>()
  const navigate = useNavigate()

  const day = useMemo(() => {
    const parsed = fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? toDate(`${fecha}T00:00:00`) : null
    return parsed && !Number.isNaN(parsed.getTime()) ? parsed : startOfDay(new Date())
  }, [fecha])
  const go = (delta: number) => navigate(`/dia/${dayKey(addDays(day, delta))}`, { replace: true })

  return (
    <Screen wide className="max-w-4xl">
      <div className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
            <ArrowLeft size={16} aria-hidden="true" />
            Volver
          </Button>
          <div className="flex items-center gap-2">
            <Button size="sm" iconOnly aria-label="Día anterior" onClick={() => go(-1)}>
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <Button size="sm" iconOnly aria-label="Día siguiente" onClick={() => go(1)}>
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          </div>
        </div>

        <VisitsCard day={day} />
        <DayDetail day={day} />
      </div>
    </Screen>
  )
}
