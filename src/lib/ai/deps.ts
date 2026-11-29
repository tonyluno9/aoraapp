import { planContextFrom, useAppStore, visibleTasks } from '@/store/useAppStore'
import { getTravelLookup } from '@/lib/travel/cache'
import type { RouterDeps } from './router'

/** Dependencias del enrutador con lo que hay ahora en el store (lo que ve la persona). */
export function currentRouterDeps(signal?: AbortSignal): RouterDeps {
  const state = useAppStore.getState()
  const now = new Date()
  const tasks = visibleTasks(state.tasks, state.integrations)
  const lookup = getTravelLookup()
  return {
    state: { ...state, tasks },
    now,
    planContext: planContextFrom(state, now),
    travelLookup: lookup.size > 0 ? lookup : undefined,
    signal,
  }
}
