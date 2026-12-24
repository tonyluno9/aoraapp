import { useEffect, useMemo, useRef, useState } from 'react'
import { useToast } from '@/components/ui'
import { useAppStore } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'
import type { Place, Task } from '@/lib/types'
import { toDate } from '@/lib/dates'
import { showLocalNotification } from '@/lib/notifications/local'
import { createArrivalTracker, type ArrivalEvent, type GeoPlace, type PositionFix } from './arrival'
import { evaluateReminders, nearAnyCandidate } from './proximity'
import { createLocationWatcher } from './watcher'
import { useVisitStore } from '@/store/useVisitStore'

/** Con las visitas encendidas, una lectura cada 3 minutos aunque no te muevas. */
const VISIT_POLL_MS = 3 * 60_000

/** Ventana de tareas candidatas: de 60 min antes a 120 min después de su inicio. */
const BEFORE_MS = 60 * 60 * 1000
const AFTER_MS = 120 * 60 * 1000

function geoPlace(place: Place): GeoPlace | null {
  return typeof place.lat === 'number' && typeof place.lng === 'number'
    ? { id: place.id, lat: place.lat, lng: place.lng, radiusM: place.radiusM }
    : null
}

/** Tareas del lugar con inicio en [inicio − 45 min, fin + 30 min], no completadas (docs/06 §7.3). */
export function tasksAtArrival(tasks: Task[], placeId: string, at: number): Task[] {
  return tasks.filter((task) => {
    if (task.placeId !== placeId || !task.scheduledAt || task.status === 'completada') return false
    const start = toDate(task.scheduledAt).getTime()
    const end = start + task.durationMin * 60000
    return at >= start - 45 * 60000 && at <= end + 30 * 60000
  })
}

/**
 * Une la ubicación con el store: al llegar al lugar de una tarea la completa (si así lo
 * pidió la persona) o pregunta, dispara los recordatorios por lugar y nota las visitas que no
 * estaban planeadas. Solo corre si la persona activó la ubicación y hay candidatos (o encendió
 * las visitas); nunca guarda el recorrido.
 */
export function useLocationEngine(): void {
  const toast = useToast()
  const enabled = useAppStore((state) => Boolean(state.profile.locationEnabled))
  const tasks = useAppStore((state) => state.tasks)
  const places = useAppStore((state) => state.places)
  const reminders = useAppStore((state) => state.locationReminders)
  const tracker = useRef(createArrivalTracker())
  const history = useRef<PositionFix[]>([])
  /** "Todavía no": no se vuelve a preguntar por esa tarea en esta visita. */
  const silenced = useRef(new Set<string>())

  // Revisa los candidatos cada minuto: una tarea entra a la ventana con el tiempo.
  const minute = useMinute()
  const candidates = useMemo(() => {
    const now = Date.now()
    const ids = new Set<string>()
    for (const task of tasks) {
      if (!task.placeId || !task.scheduledAt || task.status === 'completada') continue
      const start = toDate(task.scheduledAt).getTime()
      if (start - now <= AFTER_MS && now - start <= BEFORE_MS + task.durationMin * 60000) ids.add(task.placeId)
    }
    for (const reminder of reminders) if (reminder.active) ids.add(reminder.placeId)
    return places
      .filter((place) => ids.has(place.id))
      .map(geoPlace)
      .filter((place): place is GeoPlace => place !== null)
    // `minute` fuerza el recálculo aunque no cambien las tareas.
  }, [tasks, places, reminders, minute])

  const visitsOn = useVisitStore((state) => state.enabled)
  useEffect(() => useVisitStore.getState().prune(), [minute])

  const candidateKey = candidates.map((place) => `${place.id}:${place.lat}:${place.lng}:${place.radiusM}`).join('|')

  useEffect(() => {
    if (!enabled || (candidates.length === 0 && !visitsOn)) return
    const watcher = createLocationWatcher({
      pollMs: () => (visitsOn ? VISIT_POLL_MS : null),
      onFix: (fix) => {
        if (visitsOn) useVisitStore.getState().observe(fix)
        const state = useAppStore.getState()
        const events = tracker.current.update(fix, candidates, Date.now())
        for (const event of events) if (event.type === 'llegada') onArrival(event)
        const fired = evaluateReminders({
          fix,
          history: history.current,
          reminders: state.locationReminders,
          places: candidates,
          arrivals: events,
          now: Date.now(),
        })
        for (const item of fired) {
          const place = state.places.find((entry) => entry.id === item.placeId)
          const title =
            item.trigger === 'cerca'
              ? `Estás cerca de ${place?.name ?? 'tu lugar'}`
              : item.trigger === 'en'
                ? `Llegaste a ${place?.name ?? 'tu lugar'}`
                : `Vas hacia ${place?.name ?? 'tu lugar'}`
          toast({ message: `${title}: ${item.text}` })
          void showLocalNotification({ title, body: item.text, tag: `recordatorio:${item.reminderId}` })
          state.updateLocationReminder(item.reminderId, { lastFiredAt: new Date().toISOString() })
        }
        history.current = [...history.current, fix].slice(-5)
        watcher.setHighAccuracy(nearAnyCandidate(fix, candidates))
      },
    })
    if (!watcher.supported) return
    watcher.start()
    return () => watcher.stop()

    function onArrival(event: ArrivalEvent) {
      const state = useAppStore.getState()
      const place = state.places.find((entry) => entry.id === event.placeId)
      // "No preguntar otra vez aquí": en ese lugar no se pregunta ni se completa sola.
      if (state.arrivalMutedPlaceIds.includes(event.placeId)) return
      const due = tasksAtArrival(state.tasks, event.placeId, event.at).filter((task) => !silenced.current.has(task.id))
      for (const task of due) {
        if (state.profile.autoCompleteOnArrival === 'automatico') {
          state.toggleComplete(task.id)
          toast({
            message: `Marqué "${task.title}" como hecha`,
            actionLabel: 'Deshacer',
            durationMs: 10000,
            onAction: () => useAppStore.getState().toggleComplete(task.id),
          })
        } else {
          silenced.current.add(task.id)
          // Tarjeta con "Sí, ya", "Todavía no" y "No preguntar otra vez aquí" (docs/09 §10).
          useUIStore.getState().pushArrival({
            taskId: task.id,
            taskTitle: task.title,
            placeId: event.placeId,
            placeName: place?.name ?? 'tu lugar',
          })
          void showLocalNotification({
            title: `Llegaste a ${place?.name ?? 'tu lugar'}`,
            body: `¿Ya hiciste "${task.title}"?`,
            tag: `${task.id}:llegada`,
            url: `/tarea/${task.id}`,
            actions: [
              { action: 'hecho', title: 'Sí, ya' },
              { action: 'todavia', title: 'Todavía no' },
            ],
          })
        }
      }
    }
    // Se reinicia solo si cambian los lugares candidatos o el permiso.
  }, [enabled, visitsOn, candidateKey])
}

/** Minuto actual; cambia cada 60 s para volver a revisar los candidatos. */
function useMinute(): number {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60000))
  useEffect(() => {
    const timer = window.setInterval(() => setMinute(Math.floor(Date.now() / 60000)), 60000)
    return () => window.clearInterval(timer)
  }, [])
  return minute
}
