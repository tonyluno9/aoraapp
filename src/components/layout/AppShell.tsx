import { useEffect, useRef } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { BottomNav } from './BottomNav'
import { TopBar } from './TopBar'
import { CommandPalette } from './CommandPalette'
import { CaptureSheet } from '@/components/capture/CaptureSheet'
import { useAppStore, useVisibleTasks } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'
import { useShortcuts } from '@/lib/useShortcuts'
import { computeDayCapacity } from '@/lib/capacity'
import { useLocationEngine } from '@/lib/location/useLocationEngine'
import { useNotifications } from '@/lib/notifications/useNotifications'
import { usePlanContext } from '@/lib/usePlanContext'
import { useNotificationActions } from '@/lib/notifications/useNotificationActions'
import { ArrivalPrompt } from '@/components/location/ArrivalPrompt'
import { AssistantOverlay } from '@/components/voice/Assistant'
import { NameVisitSheet } from '@/components/visits/NameVisitSheet'
import { PlacePickerSheet } from '@/components/places/PlacePickerSheet'
import { useVoiceAssistant } from '@/lib/voice/useVoiceAssistant'
import { Tour } from '@/components/tour/Tour'
import { DeepSetup } from '@/components/tour/DeepSetup'
import { useGoalEngine } from '@/lib/useGoalEngine'
import { useProactive } from '@/lib/chat/useProactive'
import { isChatPath } from '@/lib/chat/path'
import { cn } from '@/lib/cn'

export function AppShell() {
  const location = useLocation()
  const navigate = useNavigate()
  const captureOpen = useUIStore((state) => state.captureOpen)
  const openCapture = useUIStore((state) => state.openCapture)
  const closeCapture = useUIStore((state) => state.closeCapture)
  const setPalette = useUIStore((state) => state.setPalette)
  const availability = useAppStore((state) => state.availability)
  const refreshStatuses = useAppStore((state) => state.refreshStatuses)
  const tasks = useVisibleTasks()
  const onboarded = useAppStore((state) => state.onboarded)
  const authed = useAppStore((state) => state.authed)

  useShortcuts()
  // El asistente que escucha con la app abierta, si la persona lo encendió (docs/09 §4.4).
  useVoiceAssistant()

  // El tutorial sale solo la primera vez que llega al chat (docs/09 §4.6).
  const tourDone = useAppStore((state) => state.tourDone)
  const setTour = useUIStore((state) => state.setTour)
  useEffect(() => {
    if (tourDone || captureOpen || location.pathname !== '/hoy') return
    const timer = window.setTimeout(() => setTour(true), 1200)
    return () => window.clearTimeout(timer)
  }, [tourDone, captureOpen, location.pathname, setTour])
  // Lo que se repite ("todas las tardes de 6 a 9") aparece en todos sus días al instante, sin
  // esperar al trabajo nocturno del servidor. Si no falta ninguna, no cambia nada.
  const allTasks = useAppStore((state) => state.tasks)
  const expandRecurrences = useAppStore((state) => state.expandRecurrences)
  useEffect(() => {
    if (authed && onboarded) expandRecurrences(28)
  }, [allTasks, authed, onboarded, expandRecurrences])
  // Las metas avanzan solas (docs/17 §3.3): una vez al día agenda lo que falta de la semana.
  useGoalEngine(authed && onboarded)
  // Aura empieza la plática: tu día, mañana y lo que quedó sin marcar (docs/20 §6).
  useProactive(authed && onboarded)
  // Ubicación (solo si la persona la activó) y avisos con la app abierta.
  useLocationEngine()
  useNotifications()
  // Botones de los avisos (?accion=hecho, posponer…).
  useNotificationActions()

  // Al cambiar de pantalla, el foco va al contenido para que el lector de pantalla
  // anuncie la nueva vista en lugar de quedarse en el enlace que se pulsó.
  const mainRef = useRef<HTMLElement | null>(null)
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    mainRef.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  }, [location.pathname])

  // Revisa vencidas al entrar y cada minuto: una pestaña abierta todo el día no se queda vieja.
  useEffect(() => {
    refreshStatuses()
    const timer = window.setInterval(refreshStatuses, 60000)
    return () => window.clearInterval(timer)
  }, [refreshStatuses])

  useEffect(() => {
    if (location.pathname === '/capturar') openCapture()
  }, [location.pathname, openCapture])

  const closeSheet = () => {
    closeCapture()
    if (location.pathname === '/capturar') navigate('/hoy')
  }

  const { capacity: capacityOptions } = usePlanContext()
  const todayCapacity = computeDayCapacity(new Date(), tasks, availability, capacityOptions)

  // Las pantallas de adentro solo se ven con sesión iniciada.
  if (!onboarded) return <Navigate to="/bienvenida" replace />
  if (!authed) return <Navigate to="/entrar" replace />

  return (
    <div className="flex min-h-screen bg-ink">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-button focus:bg-accent focus:px-4 focus:py-2 focus:text-aux focus:font-medium focus:text-ink"
      >
        Saltar al contenido
      </a>
      <Sidebar today={todayCapacity} />

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <TopBar onSearch={() => setPalette(true)} />
        <main
          id="contenido"
          ref={mainRef}
          tabIndex={-1}
          className={cn(
            'flex-1 focus:outline-none focus-visible:ring-0',
            // El chat llega hasta la barra: su caja para escribir va pegada a ella.
            isChatPath(location.pathname) ? 'pb-[calc(4.5rem+env(safe-area-inset-bottom))] nav:pb-0' : 'pb-28 nav:pb-10',
          )}
        >
          <Outlet />
        </main>
      </div>

      <BottomNav />
      <CaptureSheet open={captureOpen} onClose={closeSheet} />
      <AssistantOverlay />
      <PlacePickerSheet />
      <NameVisitSheet />
      <CommandPalette />
      <ArrivalPrompt />
      <Tour />
      <DeepSetup />
    </div>
  )
}
