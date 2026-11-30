import { useNavigate } from 'react-router-dom'
import { Button, Card } from '@/components/ui'
import { useUIStore } from '@/store/useUIStore'
import { SettingsPage } from './SettingsShell'

/** Ajustes → Tutorial (docs/09 §4.6): volver a ver el recorrido y la personalización profunda. */
export function TutorialSettings() {
  const navigate = useNavigate()
  const setTour = useUIStore((state) => state.setTour)
  const setDeepSetup = useUIStore((state) => state.setDeepSetup)

  return (
    <SettingsPage title="Tutorial">
      <Card className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <span className="flex flex-col gap-0.5">
            <span className="text-body text-text">Recorrido por la app</span>
            <span className="text-aux text-muted">Inicio, Aura, el calendario y tus pendientes, paso a paso.</span>
          </span>
          <Button
            size="sm"
            onClick={() => {
              navigate('/hoy')
              window.setTimeout(() => setTour(true), 500)
            }}
          >
            Ver
          </Button>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-line pt-4">
          <span className="flex flex-col gap-0.5">
            <span className="text-body text-text">Personalización profunda</span>
            <span className="text-aux text-muted">Tu edad, dónde vives, tus lugares y tus horas de más energía.</span>
          </span>
          <Button size="sm" onClick={() => setDeepSetup(true)}>
            Abrir
          </Button>
        </div>
      </Card>
    </SettingsPage>
  )
}
