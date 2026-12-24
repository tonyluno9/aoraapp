import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useAppStore } from './useAppStore'
import { useChatStore } from './useChatStore'
import { logActivity } from './useActivityStore'
import { extendStay, visitFrom, visitMinutes, type Stay, type Visit } from '@/lib/location/visits'
import type { PositionFix } from '@/lib/location/arrival'
import { formatTime } from '@/lib/dates'
import { inferCategory } from '@/lib/location/visitCategory'
import type { PlaceKind } from '@/lib/types'

/**
 * Visitas por confirmar (docs/06 §7b). Viven solo en este dispositivo y se olvidan a los 3 días;
 * lo que confirmas se vuelve una tarea hecha, como cualquier otra.
 */
interface VisitState {
  /** La persona lo encendió en Ajustes → Ubicación. */
  enabled: boolean
  stay: Stay | null
  visits: Visit[]
  /** Visita sin nombre que se está confirmando. */
  naming: string | null
  setEnabled: (enabled: boolean) => void
  setNaming: (id: string | null) => void
  observe: (fix: PositionFix, now?: number) => void
  confirm: (id: string, named?: { name: string; kind: PlaceKind; save: boolean }) => (() => void) | null
  discard: (id: string) => void
  prune: (now?: number) => void
  clear: () => void
}

const KEEP_MS = 3 * 86_400_000

export const useVisitStore = create<VisitState>()(
  persist(
    (set, get) => ({
      enabled: false,
      stay: null,
      visits: [],
      naming: null,
      // Al apagarlo se borra lo que no se confirmó.
      setEnabled: (enabled) => set(enabled ? { enabled } : { enabled, stay: null, visits: [], naming: null }),
      setNaming: (naming) => set({ naming }),
      observe: (fix, now = Date.now()) => {
        if (!get().enabled) return
        const stay = extendStay(get().stay, fix, now)
        if (!stay || stay === get().stay) return
        const app = useAppStore.getState()
        const visit = visitFrom(stay, get().visits, { places: app.places, tasks: app.tasks, availability: app.availability, mutedPlaceIds: app.arrivalMutedPlaceIds })
        const isNew = visit && !get().visits.some((item) => item.id === visit.id)
        set((state) => ({ stay, visits: visit ? [...state.visits.filter((item) => item.id !== visit.id), visit] : state.visits }))
        if (!visit) return
        // Confirmada mientras seguías ahí: su duración crece contigo.
        if (visit.status === 'confirmada' && visit.taskId) {
          const task = app.tasks.find((item) => item.id === visit.taskId)
          if (task && visitMinutes(visit) > task.durationMin) app.updateTask(task.id, { durationMin: visitMinutes(visit) })
        }
        if (isNew) {
          const place = app.places.find((item) => item.id === visit.placeId)
          useChatStore.getState().add({
            who: 'aura',
            key: visit.id,
            visitId: visit.id,
            text: place
              ? `Veo que estás en ${place.name} desde las ${formatTime(new Date(visit.startAt))} y no lo tenías planeado. ¿Lo registro?`
              : `Llevas un rato en un lugar que no conozco, desde las ${formatTime(new Date(visit.startAt))}. ¿Lo registro?`,
          })
        }
      },
      confirm: (id, named) => {
        const visit = get().visits.find((item) => item.id === id)
        if (!visit || visit.status !== 'pendiente') return null
        const app = useAppStore.getState()
        let place = app.places.find((item) => item.id === visit.placeId)
        let addedPlaceId: string | null = null
        if (!place && named?.save) {
          place = app.addPlace({ name: named.name, kind: named.kind, radiusM: 150, lat: visit.lat, lng: visit.lng })
          addedPlaceId = place.id
        }
        const title = place?.name ?? named?.name
        if (!title) return null
        const task = app.addTask({
          title,
          category: inferCategory(place?.kind ?? named?.kind ?? 'otro'),
          priority: 'media',
          status: 'completada',
          durationMin: visitMinutes(visit),
          scheduledAt: new Date(visit.startAt).toISOString(),
          deadline: null,
          locked: false,
          source: 'manual',
          ...(place ? { placeId: place.id } : {}),
        })
        const patch = (next: Partial<Visit>) => set((state) => ({ visits: state.visits.map((item) => (item.id === id ? { ...item, ...next } : item)) }))
        patch({ status: 'confirmada', taskId: task.id, placeId: place?.id ?? null })
        logActivity('aviso', `Registré tu visita: ${title}`)
        return () => {
          useAppStore.getState().removeTask(task.id)
          if (addedPlaceId) useAppStore.getState().removePlace(addedPlaceId)
          patch({ status: 'pendiente', taskId: undefined, placeId: addedPlaceId ? null : visit.placeId })
        }
      },
      discard: (id) => set((state) => ({ visits: state.visits.map((item) => (item.id === id ? { ...item, status: 'descartada' } : item)) })),
      prune: (now = Date.now()) => {
        const { visits, stay } = get()
        const kept = visits.filter((visit) => now - visit.endAt < KEEP_MS)
        const old = stay && now - stay.lastAt > KEEP_MS
        if (kept.length !== visits.length || old) set({ visits: kept, ...(old ? { stay: null } : {}) })
      },
      clear: () => set({ enabled: false, stay: null, visits: [], naming: null }),
    }),
    { name: 'aoraa-visitas', partialize: (state) => ({ enabled: state.enabled, stay: state.stay, visits: state.visits }) },
  ),
)
