import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import { ToastProvider } from '@/components/ui'
import { AppShell } from '@/components/layout/AppShell'
import { WelcomeScreen } from '@/screens/WelcomeScreen'
import { SignInScreen } from '@/screens/SignInScreen'
import { ScheduleSetupScreen } from '@/screens/ScheduleSetupScreen'
import { HomeScreen } from '@/screens/HomeScreen'
import { ChatScreen } from '@/screens/ChatScreen'
import { DayScreen } from '@/screens/DayScreen'
import { ReviewScreen } from '@/screens/ReviewScreen'
import { WeekScreen } from '@/screens/WeekScreen'
import { OverloadScreen } from '@/screens/OverloadScreen'
import { TaskDetailScreen } from '@/screens/TaskDetailScreen'
import { PendingScreen } from '@/screens/PendingScreen'
import { ConnectionsScreen } from '@/screens/ConnectionsScreen'
import { PlansScreen } from '@/screens/PlansScreen'
import { SettingsShell } from '@/screens/settings/SettingsShell'
import { PreferencesSettings, ProfileSettings, ScheduleSettings, SleepSettings } from '@/screens/settings/TuSettings'
import { PlacesSettings } from '@/screens/settings/PlacesSettings'
import { LocationSettings, RemindersSettings, ResourcesSettings, TransportSettings } from '@/screens/settings/MoveSettings'
import { AccountSettings, AppearanceSettings, NotificationsSettings, PlanSettings } from '@/screens/settings/AppSettings'
import { useAppStore } from '@/store/useAppStore'
import { useThemeSync } from '@/lib/theme'
import { usePaletteSync } from '@/lib/palettes'
import { DEV_TOOLS_ENABLED } from '@/lib/devTools'
import { DevSettings } from '@/screens/settings/DevSettings'
import { TutorialSettings } from '@/screens/settings/TutorialSettings'
import { MemorySettings } from '@/screens/settings/MemorySettings'
import { GoalsScreen } from '@/screens/GoalsScreen'
import { AuraScreen } from '@/screens/AuraScreen'

function Start() {
  const onboarded = useAppStore((state) => state.onboarded)
  const authed = useAppStore((state) => state.authed)
  if (!onboarded) return <Navigate to="/bienvenida" replace />
  if (!authed) return <Navigate to="/entrar" replace />
  return <Navigate to="/hoy" replace />
}

/** /calendario es alias de /semana y conserva la vista y la fecha (?vista=mes&fecha=…). */
function CalendarAlias() {
  const { search } = useLocation()
  return <Navigate to={`/semana${search}`} replace />
}

export default function App() {
  const theme = useAppStore((state) => state.theme)
  useThemeSync(theme)
  const palette = useAppStore((state) => state.palette)
  usePaletteSync(palette)
  // Pro de prueba (Ajustes → Desarrollador): si la nube trae el plan real, se vuelve a poner.
  const planOverride = useAppStore((state) => state.planOverride)
  const plan = useAppStore((state) => state.user.plan)
  const setPlanForTesting = useAppStore((state) => state.setPlanForTesting)
  useEffect(() => {
    if (planOverride && plan !== planOverride) setPlanForTesting(planOverride)
  }, [planOverride, plan, setPlanForTesting])
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter
        basename={import.meta.env.BASE_URL.replace(/\/$/, '')}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <ToastProvider>
          <Routes>
            <Route path="/" element={<Start />} />
            <Route path="/bienvenida" element={<WelcomeScreen />} />
            <Route path="/entrar" element={<SignInScreen />} />

            <Route element={<AppShell />}>
              <Route path="/hoy" element={<ChatScreen />} />
              <Route path="/resumen" element={<HomeScreen />} />
              <Route path="/chat" element={<Navigate to="/hoy" replace />} />
              <Route path="/inicio" element={<Navigate to="/hoy" replace />} />
              <Route path="/capturar" element={<ChatScreen />} />
              <Route path="/semana" element={<WeekScreen />} />
              <Route path="/calendario" element={<CalendarAlias />} />
              <Route path="/dia/:fecha" element={<DayScreen />} />
              <Route path="/repaso" element={<ReviewScreen />} />
              <Route path="/sobrecarga" element={<OverloadScreen />} />
              <Route path="/pendientes" element={<PendingScreen />} />
              <Route path="/metas" element={<GoalsScreen />} />
              <Route path="/aura" element={<AuraScreen />} />
              <Route path="/tarea/:id" element={<TaskDetailScreen />} />
              <Route path="/configurar-horario" element={<ScheduleSetupScreen />} />
              <Route path="/conexiones" element={<ConnectionsScreen />} />
              <Route path="/planes" element={<PlansScreen />} />
              <Route path="/perfil" element={<Navigate to="/ajustes" replace />} />
              <Route path="/ajustes" element={<SettingsShell />}>
                <Route path="perfil" element={<ProfileSettings />} />
                <Route path="sueno" element={<SleepSettings />} />
                <Route path="horario" element={<ScheduleSettings />} />
                <Route path="preferencias" element={<PreferencesSettings />} />
                <Route path="memoria" element={<MemorySettings />} />
                <Route path="lugares" element={<PlacesSettings />} />
                <Route path="transporte" element={<TransportSettings />} />
                <Route path="recursos" element={<ResourcesSettings />} />
                <Route path="recordatorios" element={<RemindersSettings />} />
                <Route path="ubicacion" element={<LocationSettings />} />
                <Route path="notificaciones" element={<NotificationsSettings />} />
                <Route path="apariencia" element={<AppearanceSettings />} />
                <Route path="tutorial" element={<TutorialSettings />} />
                <Route path="plan" element={<PlanSettings />} />
                <Route path="cuenta" element={<AccountSettings />} />
                {DEV_TOOLS_ENABLED && <Route path="desarrollador" element={<DevSettings />} />}
                <Route path="*" element={<Navigate to="/ajustes" replace />} />
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/hoy" replace />} />
          </Routes>
        </ToastProvider>
      </BrowserRouter>
    </MotionConfig>
  )
}
