import { useEffect, useRef } from 'react'
import { useAppStore, visibleTasks } from '@/store/useAppStore'
import { getTravelLookup } from '@/lib/travel/cache'
import { planNotifications } from './schedule'
import { planNudges } from '../nudges'
import { notificationPermission, scheduleLocalNotifications } from './local'
import { hasPushSubscription, syncServerNotifications } from './push'

/**
 * Programa los avisos (recordatorio, "sal pronto", "sal ahora") mientras la app está
 * abierta, y en modo nube con push los deja también en el servidor. Se recalcula cuando
 * cambian las tareas, el perfil o los lugares, y cada 10 minutos.
 */
export function useNotifications(): void {
  const enabled = useAppStore((state) => Boolean(state.profile.notificationsEnabled))
  const tasks = useAppStore((state) => state.tasks)
  const integrations = useAppStore((state) => state.integrations)
  const profile = useAppStore((state) => state.profile)
  const places = useAppStore((state) => state.places)
  const transport = useAppStore((state) => state.transport)
  const availability = useAppStore((state) => state.availability)
  const reminders = useAppStore((state) => state.locationReminders)
  const serverKeys = useRef<string[]>([])

  useEffect(() => {
    if (!enabled || notificationPermission() !== 'granted') return
    let cancel: () => void = () => undefined
    const plan = () => {
      cancel()
      const lookup = getTravelLookup()
      const visible = visibleTasks(tasks, integrations)
      const items = [
        ...planNotifications(visible, {
          profile,
          places,
          transport,
          availability,
          locationReminders: reminders,
          travelLookup: lookup.size > 0 ? lookup : undefined,
        }),
        // Los de Aura por su cuenta, según el nivel que eligió (docs/17 §3.4).
        ...planNudges(visible, { profile, availability, goals: profile.goals }),
      ].sort((a, b) => a.at - b.at)
      cancel = scheduleLocalNotifications(items)
      void hasPushSubscription().then(async (subscribed) => {
        if (subscribed) serverKeys.current = await syncServerNotifications(items, serverKeys.current)
      })
    }
    plan()
    const timer = window.setInterval(plan, 10 * 60 * 1000)
    return () => {
      cancel()
      window.clearInterval(timer)
    }
  }, [enabled, tasks, integrations, profile, places, transport, availability, reminders])
}
