import { NavLink, useLocation } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import { ListeningRing } from '@/components/brand/ListeningRing'
import { VOICE_COPY, isLive, useAssistantPress } from '@/components/voice/Assistant'
import { useVoiceStore } from '@/store/useVoiceStore'
import { cn } from '@/lib/cn'
import { isChatPath } from '@/lib/chat/path'
import { useUnseen } from '@/lib/chat/useUnseen'
import { HOME_PATH, MAIN_NAV } from './navItems'

/**
 * Chat · Calendario · Tú (docs/20 §2) y, fuera del chat, el aro para hablarle a Aura sin cambiar
 * de pantalla. En el chat no hace falta: el aro ya está junto a la caja.
 */
export function BottomNav() {
  const location = useLocation()
  const onChat = isChatPath(location.pathname)
  const status = useVoiceStore((state) => state.status)
  const press = useAssistantPress()

  return (
    <nav
      aria-label="Navegación principal"
      className={cn(
        onChat ? 'grid-cols-3' : 'grid-cols-4',
        'fixed inset-x-0 bottom-0 z-30 grid items-end border-t border-line bg-surface/95 px-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur nav:hidden',
      )}
    >
      {MAIN_NAV.map((item) => (
        <NavItem key={item.to} {...item} />
      ))}

      {!onChat && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={press}
            data-tour="aura-pill"
            aria-label={VOICE_COPY[status].action}
            className="-mt-7 flex h-16 w-16 items-center justify-center rounded-full border-4 border-ink bg-surface shadow-modal transition-transform duration-150 ease-out active:scale-95"
          >
            <ListeningRing size={44} live={isLive(status)} awake={status === 'atento'} />
          </button>
        </div>
      )}
    </nav>
  )
}

function NavItem({ to, label, icon: Icon }: { to: string; label: string; icon: LucideIcon }) {
  const location = useLocation()
  const unseen = useUnseen()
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
              'relative flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-150 ease-out',
              (isActive || forceActive) && 'bg-accentDim text-accent',
            )}
          >
            <Icon size={18} aria-hidden="true" />
            {to === HOME_PATH && unseen && !isActive && (
              <span className="absolute right-2.5 top-0.5 h-2 w-2 rounded-full bg-accent">
                <span className="sr-only">Mensaje nuevo</span>
              </span>
            )}
          </span>
          {label}
        </>
      )}
    </NavLink>
  )
}
