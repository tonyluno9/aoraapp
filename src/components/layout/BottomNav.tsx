import { NavLink, useLocation } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import { ListeningRing } from '@/components/brand/ListeningRing'
import { VOICE_COPY, isLive, useAssistantPress } from '@/components/voice/Assistant'
import { useVoiceStore } from '@/store/useVoiceStore'
import { cn } from '@/lib/cn'
import { HOME_PATH, MOBILE_NAV } from './navItems'

/**
 * Inicio · Calendario · (el aro) · Pendientes · Tú (docs/09 §3.2). El centro es el asistente que
 * escucha (docs/09 §4.4); en Inicio se oculta porque ya está el aro grande.
 */
export function BottomNav() {
  const location = useLocation()
  const onHome = location.pathname === HOME_PATH || location.pathname === '/capturar'
  const status = useVoiceStore((state) => state.status)
  const press = useAssistantPress()

  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-end border-t border-line bg-surface/95 px-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur nav:hidden"
    >
      {MOBILE_NAV.slice(0, 2).map((item) => (
        <NavItem key={item.to} {...item} />
      ))}

      <div className="flex justify-center">
        {!onHome && (
          <button
            type="button"
            onClick={press}
            data-tour="aura-pill"
            aria-label={VOICE_COPY[status].action}
            className="-mt-7 flex h-16 w-16 items-center justify-center rounded-full border-4 border-ink bg-surface shadow-modal transition-transform duration-150 ease-out active:scale-95"
          >
            <ListeningRing size={44} live={isLive(status)} awake={status === 'atento'} />
          </button>
        )}
      </div>

      {MOBILE_NAV.slice(2).map((item) => (
        <NavItem key={item.to} {...item} />
      ))}
    </nav>
  )
}

function NavItem({ to, label, icon: Icon }: { to: string; label: string; icon: LucideIcon }) {
  const location = useLocation()
  // "Tú" también queda activo en sus subpantallas y en Conexiones y Planes.
  const forceActive =
    to === '/ajustes' && (location.pathname.startsWith('/conexiones') || location.pathname.startsWith('/planes'))
  return (
    <NavLink
      to={to}
      data-tour={`nav-${to.split('/').filter(Boolean).join('-')}`}
      className={({ isActive }) =>
        cn(
          'flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-button text-micro transition-colors duration-150 ease-out',
          isActive || forceActive ? 'text-text' : 'text-muted hover:text-text',
        )
      }
    >
      {({ isActive }) => (
        <>
          <span
            className={cn(
              'flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-150 ease-out',
              (isActive || forceActive) && 'bg-accentDim text-accent',
            )}
          >
            <Icon size={18} aria-hidden="true" />
          </span>
          {label}
        </>
      )}
    </NavLink>
  )
}
