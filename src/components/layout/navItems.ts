import { BarChart3, CalendarDays, House, Inbox, Link2, Sparkles, UserRound } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

/** Inicio vive en /hoy (docs/09 §3.1): así no se rompen enlaces viejos ni avisos ya enviados. */
export const HOME_PATH = '/hoy'

const INICIO: NavItem = { to: HOME_PATH, label: 'Inicio', icon: House }
const SEMANA: NavItem = { to: '/semana', label: 'Semana', icon: CalendarDays }
const PENDIENTES: NavItem = { to: '/pendientes', label: 'Pendientes', icon: Inbox }
const TU: NavItem = { to: '/ajustes', label: 'Tú', icon: UserRound }

/** Barra inferior en móvil: dos a cada lado del micrófono. */
export const MOBILE_NAV: NavItem[] = [INICIO, SEMANA, PENDIENTES, TU]

/** Barra lateral en escritorio: lo mismo más Repaso, Conexiones y Planes. */
export const NAV_ITEMS: NavItem[] = [
  INICIO,
  SEMANA,
  PENDIENTES,
  { to: '/repaso', label: 'Repaso', icon: BarChart3 },
  { to: '/conexiones', label: 'Conexiones', icon: Link2 },
  { to: '/planes', label: 'Planes', icon: Sparkles },
  TU,
]

export const SCREEN_TITLE: Record<string, string> = {
  '/hoy': 'Inicio',
  '/semana': 'Semana',
  '/capturar': 'Capturar',
  '/pendientes': 'Pendientes',
  '/repaso': 'Repaso',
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
  '/ajustes/cuenta': 'Cuenta',
  '/ajustes/desarrollador': 'Desarrollador',
}

export function screenTitle(pathname: string): string {
  if (pathname.startsWith('/tarea/')) return 'Tarea'
  if (pathname.startsWith('/dia/')) return 'Día'
  return SCREEN_TITLE[pathname.replace(/\/$/, '')] ?? 'AORA Task'
}
