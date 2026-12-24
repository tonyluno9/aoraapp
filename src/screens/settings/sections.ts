import {
  Bell,
  BellRing,
  Brain,
  Target,
  AudioLines,
  BarChart3,
  Gauge,
  Inbox,
  CalendarClock,
  Car,
  Link2,
  LocateFixed,
  MapPin,
  Moon,
  Palette,
  Printer,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  Wallet,
  Wrench,
  GraduationCap,
} from 'lucide-react'
import { DEV_TOOLS_ENABLED } from '@/lib/devTools'
import type { LucideIcon } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { THEME_LABEL } from '@/lib/theme'
import { MODE_LABEL, isModeAvailable } from '@/lib/travel'
import { formatDuration } from '@/lib/dates'

export interface SettingsItem {
  to: string
  label: string
  icon: LucideIcon
}

export const SETTINGS_GROUPS: Array<{ title: string; items: SettingsItem[] }> = [
  {
    title: 'Tu semana',
    items: [
      { to: '/resumen', label: 'Resumen', icon: Gauge },
      { to: '/pendientes', label: 'Pendientes', icon: Inbox },
      { to: '/metas', label: 'Metas', icon: Target },
      { to: '/repaso', label: 'Repaso semanal', icon: BarChart3 },
    ],
  },
  {
    title: 'Tú',
    items: [
      { to: '/ajustes/perfil', label: 'Perfil', icon: UserRound },
      { to: '/ajustes/sueno', label: 'Sueño', icon: Moon },
      { to: '/ajustes/horario', label: 'Horario', icon: CalendarClock },
      { to: '/ajustes/preferencias', label: 'Preferencias', icon: SlidersHorizontal },
      { to: '/ajustes/memoria', label: 'Lo que Aura sabe de ti', icon: Brain },
      { to: '/aura', label: 'Aura: avisos y lo que hizo', icon: AudioLines },
    ],
  },
  {
    title: 'Moverte',
    items: [
      { to: '/ajustes/lugares', label: 'Lugares', icon: MapPin },
      { to: '/ajustes/transporte', label: 'Transporte', icon: Car },
      { to: '/ajustes/recursos', label: 'Recursos', icon: Printer },
      { to: '/ajustes/recordatorios', label: 'Recordatorios por lugar', icon: BellRing },
      { to: '/ajustes/ubicacion', label: 'Ubicación', icon: LocateFixed },
    ],
  },
  {
    title: 'App',
    items: [
      { to: '/ajustes/notificaciones', label: 'Notificaciones', icon: Bell },
      { to: '/ajustes/apariencia', label: 'Apariencia', icon: Palette },
      { to: '/ajustes/tutorial', label: 'Tutorial', icon: GraduationCap },
      { to: '/conexiones', label: 'Conexiones', icon: Link2 },
    ],
  },
  {
    title: 'Plan y datos',
    items: [
      { to: '/ajustes/plan', label: 'Plan y uso de IA', icon: Sparkles },
      { to: '/ajustes/cuenta', label: 'Cuenta', icon: Wallet },
    ],
  },
  // Solo en desarrollo o con ?dev=1 (src/lib/devTools.ts).
  ...(DEV_TOOLS_ENABLED
    ? [{ title: 'Pruebas', items: [{ to: '/ajustes/desarrollador', label: 'Desarrollador', icon: Wrench }] }]
    : []),
]

/** El resumen corto a la derecha de cada sección ("4", "Coche en taller", "Sistema"). */
export function useSettingsSummaries(): Record<string, string> {
  const user = useAppStore((state) => state.user)
  const profile = useAppStore((state) => state.profile)
  const places = useAppStore((state) => state.places)
  const transport = useAppStore((state) => state.transport)
  const resources = useAppStore((state) => state.resources)
  const reminders = useAppStore((state) => state.locationReminders)
  const theme = useAppStore((state) => state.theme)
  const integrations = useAppStore((state) => state.integrations)

  const now = new Date()
  const off = transport.find((item) => !isModeAvailable(item, now))
  const connected = integrations.filter((item) => item.connected).length

  return {
    '/ajustes/perfil': user.name.split(' ')[0],
    '/ajustes/sueno': formatDuration(profile.sleepTargetMin),
    '/metas': profile.goals?.filter((goal) => goal.status === 'activa').length ? String(profile.goals.filter((goal) => goal.status === 'activa').length) : '',
    '/aura': { apagado: 'Apagado', poco: 'Poco', normal: 'Normal', mucho: 'Mucho' }[profile.auraNudges ?? 'normal'],
    '/ajustes/memoria': profile.memoryEnabled === false ? 'Apagado' : profile.memories?.length ? String(profile.memories.length) : '',
    '/ajustes/lugares': String(places.length),
    '/ajustes/transporte': off ? `${capitalize(MODE_LABEL[off.mode])} no disponible` : `${transport.length} medios`,
    '/ajustes/recursos': resources.length > 0 ? String(resources.length) : '',
    '/ajustes/recordatorios': reminders.length > 0 ? String(reminders.length) : '',
    '/ajustes/ubicacion': profile.locationEnabled ? 'Activada' : 'Apagada',
    '/ajustes/notificaciones': profile.notificationsEnabled ? 'Activadas' : 'Apagadas',
    '/ajustes/apariencia': THEME_LABEL[theme],
    '/conexiones': connected > 0 ? `${connected} activas` : '',
    '/ajustes/plan': user.plan === 'pro' ? 'Pro' : 'Gratis',
    '/ajustes/desarrollador': user.plan === 'pro' ? 'Pro de prueba' : '',
  }
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}
