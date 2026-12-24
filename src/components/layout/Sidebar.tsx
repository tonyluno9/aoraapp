import { NavLink } from 'react-router-dom'
import { Logo } from '@/components/brand/Logo'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { AssistantPill } from '@/components/voice/Assistant'
import { HOME_PATH, MAIN_NAV, MORE_NAV } from './navItems'
import { useUnseen } from '@/lib/chat/useUnseen'
import { cn } from '@/lib/cn'
import { formatDuration } from '@/lib/dates'
import { PALETTE_SHORTCUT } from '@/lib/platform'
import type { DayCapacity } from '@/lib/capacity'

interface SidebarProps {
  today: DayCapacity
}

export function Sidebar({ today }: SidebarProps) {
  const unseen = useUnseen()
  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-6 border-r border-line bg-surface px-4 py-6 nav:flex">
      <Logo />

      {/* El asistente que escucha reemplaza el botón "Capturar" (docs/09 §4.4). */}
      <AssistantPill />

      <nav className="flex flex-col gap-1" aria-label="Navegación principal">
        {[...MAIN_NAV, ...MORE_NAV].map((item, index) => (
          <NavLink
            key={item.to}
            to={item.to}
            data-tour={`nav-${item.to.split('/').filter(Boolean).join('-')}`}
            className={({ isActive }) =>
              cn(
                'relative flex items-center gap-3 rounded-button px-3 py-2 text-aux transition-colors duration-150 ease-out',
                index === MAIN_NAV.length && 'mt-4',
                isActive ? 'bg-elevated text-text' : 'text-muted hover:bg-elevated hover:text-text',
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-accent" />
                )}
                <item.icon size={16} aria-hidden="true" className={isActive ? 'text-accent' : undefined} />
                {item.label}
                {item.to === HOME_PATH && unseen && !isActive && <UnseenDot />}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-4">
        <NavLink
          to="/resumen"
          className="flex items-center gap-3 rounded-card border border-line bg-elevated p-3 transition-colors duration-150 ease-out hover:border-lineStrong"
        >
          <CapacityRing value={today.percent} overloaded={today.overloaded} size="sm" label="Carga de hoy" />
          <span className="flex flex-col">
            <span className="text-aux text-text">Hoy al {today.percent}%</span>
            <span className="text-micro text-muted">{formatDuration(today.freeMin)} libres</span>
          </span>
        </NavLink>
        <p className="px-1 text-micro text-muted">
          Presiona <kbd className="font-sans text-text">{PALETTE_SHORTCUT}</kbd> para buscar o saltar.
        </p>
      </div>
    </aside>
  )
}

/** Aura dijo algo que no has visto. */
export function UnseenDot() {
  return (
    <span className="ml-auto h-2 w-2 rounded-full bg-accent">
      <span className="sr-only">Mensaje nuevo</span>
    </span>
  )
}
