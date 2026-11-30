import { useEffect } from 'react'
import { useVoiceStore } from '@/store/useVoiceStore'
import { runGoalEngine } from './goalEngine'

/**
 * Corre el motor de metas al abrir la app y al volver a ella (una vez al día: lo cuida el motor).
 * Espera unos segundos para que llegue lo del servidor y no agende sesiones que ya existían en
 * otro teléfono. Si agendó algo, Aura lo dice en una línea (sin voz).
 */
export function useGoalEngine(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return
    const run = () => {
      const result = runGoalEngine()
      const placed = result?.plan.tasks.length ?? 0
      if (placed > 0) {
        const text = `Agendé ${placed === 1 ? 'una sesión' : `${placed} sesiones`} de tus metas para esta semana.`
        useVoiceStore.getState().setFeedback(text)
        window.setTimeout(() => {
          if (useVoiceStore.getState().feedback === text) useVoiceStore.getState().setFeedback(null)
        }, 6000)
      }
    }
    const timer = window.setTimeout(run, 4000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') window.setTimeout(run, 4000)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [enabled])
}
