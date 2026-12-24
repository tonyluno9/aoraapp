import { AudioLines, BarChart3, CalendarDays, Gauge, Inbox, Link2, MessageCircle, Sparkles, Target, UserRound } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

/** El chat vive en /hoy (docs/20): así no se rompen enlaces viejos ni avisos ya enviados. */
export const HOME_PATH = '/hoy'

const CHAT: NavItem = { to: HOME_PATH, label: 'Chat', icon: MessageCircle }
/** Calendario vive en /semana: los comandos de voz de Aura llevan ahí. /calendario es alias. */
const CALENDARIO: NavItem = { to: '/semana', label: 'Calendario', icon: CalendarDays }
const TU: NavItem = { to: '/ajustes', label: 'Tú', icon: UserRound }

/** Las tres secciones de la app (docs/20 §2); todo lo demás se abre desde ellas o se le pide a Aura. */
export const MAIN_NAV: NavItem[] = [CHAT, CALENDARIO, TU]

/** En escritorio hay lugar para tener a la mano las otras vistas. */
export const MORE_NAV: NavItem[] = [
  { to: '/resumen', label: 'Resumen', icon: Gauge },
  { to: '/pendientes', label: 'Pendientes', icon: Inbox },
  { to: '/metas', label: 'Metas', icon: Target },
  { to: '/aura', label: 'Lo que hizo Aura', icon: AudioLines },
  { to: '/repaso', label: 'Repaso semanal', icon: BarChart3 },
  { to: '/conexiones', label: 'Conexiones', icon: Link2 },
  { to: '/planes', label: 'Planes', icon: Sparkles },
]

export const SCREEN_TITLE: Record<string, string> = {
  '/hoy': 'Chat',
  '/resumen': 'Resumen',
  '/semana': 'Calendario',
  '/calendario': 'Calendario',
  '/capturar': 'Capturar',
  '/pendientes': 'Pendientes',
  '/repaso': 'Repaso semanal',
  '/metas': 'Metas',
  '/aura': 'Aura',
  '/conexiones': 'Conexiones',
  '/planes': 'Planes',
  '/sobrecarga': 'Sobrecarga',
  '/configurar-horario': 'Tu horario',
  '/ajustes': 'Ajustes',
  '/ajustes/perfil': 'Perfil',
  '/ajustes/sueno': 'Sueño',
  '/ajustes/horario': 'Horario',
  '/ajustes/preferencias': 'Preferencias',
  '/ajustes/lugares': 'Lugares',
  '/ajustes/transporte': 'Transporte',
  '/ajustes/recursos': 'Recursos',
  '/ajustes/recordatorios': 'Recordatorios por lugar',
  '/ajustes/notificaciones': 'Notificaciones',
  '/ajustes/ubicacion': 'Ubicación',
  '/ajustes/plan': 'Plan y uso de IA',
  '/ajustes/apariencia': 'Apariencia',
  '/ajustes/tutorial': 'Tutorial',
  '/ajustes/cuenta': 'Cuenta',
  '/ajustes/desarrollador': 'Desarrollador',
}

export function screenTitle(pathname: string): string {
  if (pathname.startsWith('/tarea/')) return 'Tarea'
  if (pathname.startsWith('/dia/')) return 'Día'
  return SCREEN_TITLE[pathname.replace(/\/$/, '')] ?? 'AORA Task'
}
