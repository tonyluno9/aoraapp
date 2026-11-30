import { routeCapture, type RouterDeps } from '@/lib/ai/router'
import { currentRouterDeps } from '@/lib/ai/deps'
import { rowId } from '@/lib/cloud/ids'
import { planParsed } from '@/lib/onboarding'
import { planContextFrom, useAppStore } from '@/store/useAppStore'
import { useVoiceStore } from '@/store/useVoiceStore'

/**
 * La bienvenida arma la semana sin cuenta, con el intérprete local. Si la frase traía varias
 * tareas, al crear la cuenta Haiku la vuelve a leer: le da coherencia, la parte bien y corrige lo
 * que el dictado cambió ("entrar mi reporte" → "Entregar mi reporte"). Las tareas de la frase que
 * siguen sin hacer se cambian por las suyas. Sin IA (sin cuota, error), se queda lo local.
 */

/** Errores pasajeros: se vuelve a intentar en el próximo inicio de sesión. */
const RETRY = new Set(['offline', 'timeout', 'no_session', 'unauthenticated'])

export async function reviewOnboardingPhrase(userId: string, deps: RouterDeps = currentRouterDeps()): Promise<'revisada' | 'sin_ia' | 'nada'> {
  const pending = useAppStore.getState().pendingPhrase
  if (!pending) return 'nada'

  const routed = await routeCapture(pending.text, deps)
  const store = useAppStore.getState()
  if (!routed.usedAI || routed.analysis.tasks.length === 0) {
    if (!routed.failure || !RETRY.has(routed.failure.error)) store.setPendingPhrase(null)
    return 'sin_ia'
  }

  // Tras subir, las tareas tienen el id de la nube (derivado del local); se buscan con los dos.
  const ids = new Set(pending.taskIds.flatMap((id) => [id, rowId(userId, id)]))
  const replaced = store.tasks.filter((task) => ids.has(task.id) && task.status !== 'completada').map((task) => task.id)
  // Los lugares nuevos que nombró ("al Consejo de Ciencia") se guardan antes: las tareas los
  // apuntan y la nube rechaza una tarea con un lugar que no existe. Del resto del perfil no se
  // cambia nada sin que la persona lo vea.
  const places = routed.analysis.profileUpdates.filter((update) => update.kind === 'lugar')
  if (places.length > 0) store.applyProfileUpdates(places)
  const current = useAppStore.getState()
  const known = new Set(current.places.map((place) => place.id))
  const items = routed.analysis.tasks.map((item) => (item.placeId && !known.has(item.placeId) ? { ...item, placeId: undefined } : item))

  const now = new Date()
  const others = current.tasks.filter((task) => !replaced.includes(task.id))
  const planned = planParsed(items, others, planContextFrom(current, now), now)

  current.removeTasks(replaced)
  for (const task of planned) current.addTask({ ...task, source: 'texto' })
  current.setPendingPhrase(null)

  const voice = useVoiceStore.getState()
  voice.setFeedback(`Revisé tu semana con IA: ${planned.length} ${planned.length === 1 ? 'tarea' : 'tareas'}.`)
  setTimeout(() => {
    if (useVoiceStore.getState().feedback?.startsWith('Revisé tu semana')) useVoiceStore.getState().setFeedback(null)
  }, 6000)
  return 'revisada'
}
