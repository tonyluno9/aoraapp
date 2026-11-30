import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Toggle, useToast } from '@/components/ui'
import { useAppStore } from '@/store/useAppStore'
import { useAIStatus } from '@/lib/ai/status'
import { wipeLocalData } from '@/lib/devTools'
import { SettingsPage } from './SettingsShell'

type Pending = 'tareas' | 'cero' | null

/**
 * Herramientas para probar la app de punta a punta (src/lib/devTools.ts). Todo es local: no
 * cambia el plan en el servidor ni cobra nada.
 */
export function DevSettings() {
  const navigate = useNavigate()
  const toast = useToast()
  const plan = useAppStore((state) => state.user.plan)
  const tasks = useAppStore((state) => state.tasks)
  const setPlanForTesting = useAppStore((state) => state.setPlanForTesting)
  const removeTasks = useAppStore((state) => state.removeTasks)
  const restoreTasks = useAppStore((state) => state.restoreTasks)
  const restartOnboarding = useAppStore((state) => state.restartOnboarding)
  const resetQuota = useAIStatus((state) => state.reset)
  // Lo destructivo pide un segundo toque.
  const [pending, setPending] = useState<Pending>(null)

  const confirmOr = (what: Exclude<Pending, null>, run: () => void) => {
    if (pending === what) {
      setPending(null)
      run()
    } else setPending(what)
  }

  const clearTasks = () => {
    const removed = removeTasks(tasks.map((task) => task.id))
    toast({
      message: `Borré ${removed.length} tareas`,
      actionLabel: 'Deshacer',
      onAction: () => restoreTasks(removed),
    })
  }

  return (
    <SettingsPage title="Desarrollador" description="Para probar la app. Todo se queda en este navegador.">
      <Card className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <span className="flex flex-col gap-0.5">
            <span className="text-body text-text">Plan Pro para pruebas</span>
            <span className="text-aux text-muted">
              Desbloquea los límites de Pro en esta app. Con una cuenta en la nube, el servidor sigue contando el plan real.
            </span>
          </span>
          <Toggle
            checked={plan === 'pro'}
            onChange={(next) => setPlanForTesting(next ? 'pro' : 'gratis')}
            label="Plan Pro para pruebas"
          />
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-line pt-4">
          <span className="flex flex-col gap-0.5">
            <span className="text-body text-text">Contador de IA</span>
            <span className="text-aux text-muted">Vuelve a dejar todas las frases con IA de hoy.</span>
          </span>
          <Button
            size="sm"
            onClick={() => {
              resetQuota()
              toast({ message: 'Contador de IA en cero' })
            }}
          >
            Reiniciar
          </Button>
        </div>
      </Card>

      <Card className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <span className="flex flex-col gap-0.5">
            <span className="text-body text-text">Ver la bienvenida otra vez</span>
            <span className="text-aux text-muted">Bienvenida, entrada y horario, como la primera vez. Tus datos se quedan.</span>
          </span>
          <Button
            size="sm"
            onClick={() => {
              restartOnboarding()
              navigate('/bienvenida')
            }}
          >
            Ver
          </Button>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-line pt-4">
          <span className="flex flex-col gap-0.5">
            <span className="text-body text-text">Borrar todas las tareas</span>
            <span className="text-aux text-muted">La semana queda vacía; horario, lugares y ajustes se quedan.</span>
          </span>
          <Button size="sm" variant="danger" onClick={() => confirmOr('tareas', clearTasks)}>
            {pending === 'tareas' ? `Sí, borrar ${tasks.length}` : 'Borrar'}
          </Button>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-line pt-4">
          <span className="flex flex-col gap-0.5">
            <span className="text-body text-text">Empezar de cero</span>
            <span className="text-aux text-muted">
              Borra todo lo de AORA en este navegador (tareas, ajustes, sesión) y abre la bienvenida. No se puede deshacer.
            </span>
          </span>
          <Button size="sm" variant="danger" onClick={() => confirmOr('cero', wipeLocalData)}>
            {pending === 'cero' ? 'Sí, todo' : 'Empezar'}
          </Button>
        </div>
      </Card>
    </SettingsPage>
  )
}
