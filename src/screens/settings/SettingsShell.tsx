import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { Screen } from '@/components/layout/Screen'
import { useIsDesktop } from '@/lib/useMediaQuery'
import { cn } from '@/lib/cn'
import { SETTINGS_GROUPS, useSettingsSummaries } from './sections'

/**
 * Ajustes (docs/09 §11). En escritorio: índice a la izquierda y la sección a la derecha. En
 * móvil: el índice es su propia pantalla y cada sección tiene "Ajustes" para regresar.
 */
export function SettingsShell() {
  const isDesktop = useIsDesktop()
  const location = useLocation()
  const atIndex = location.pathname.replace(/\/$/, '') === '/ajustes'

  if (!isDesktop) {
    return (
      <Screen>
        {atIndex ? <SettingsIndex /> : <Outlet />}
      </Screen>
    )
  }

  return (
    <Screen wide className="max-w-5xl">
      <div className="grid grid-cols-[240px_1fr] items-start gap-8">
        <SettingsNav />
        <div className="min-w-0">{atIndex ? <SettingsWelcome /> : <Outlet />}</div>
      </div>
    </Screen>
  )
}

function SettingsWelcome() {
  return (
    <div className="flex flex-col gap-2 rounded-card border border-dashed border-lineStrong p-6">
      <h2 className="text-subtitle font-medium text-text">Ajustes</h2>
      <p className="text-aux text-muted">
        Mientras más me cuentes, mejor planeo: tu sueño, tus lugares, cómo te mueves y lo que usas. Elige una sección.
      </p>
    </div>
  )
}

function SettingsNav() {
  const summaries = useSettingsSummaries()
  return (
    <nav aria-label="Secciones de ajustes" className="sticky top-20 flex flex-col gap-4">
      {SETTINGS_GROUPS.map((group) => (
        <div key={group.title} className="flex flex-col gap-0.5">
          <p className="px-3 pb-1 text-micro uppercase tracking-[0.08em] text-muted">{group.title}</p>
          {group.items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'flex items-center justify-between gap-2 rounded-button px-3 py-1.5 text-aux transition-colors duration-150 ease-out',
                  isActive ? 'bg-elevated text-text' : 'text-muted hover:bg-elevated hover:text-text',
                )
              }
            >
              <span className="flex items-center gap-2">
                <item.icon size={14} aria-hidden="true" />
                {item.label}
              </span>
              {summaries[item.to] && <span className="truncate text-micro text-muted">{summaries[item.to]}</span>}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  )
}

/** Índice de móvil: grupos con el resumen de cada sección. */
export function SettingsIndex() {
  const summaries = useSettingsSummaries()
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h2 className="text-title font-medium text-text">Tú</h2>
        <p className="text-aux text-muted">Mientras más me cuentes, mejor planeo.</p>
      </header>
      {SETTINGS_GROUPS.map((group) => (
        <section key={group.title} className="flex flex-col gap-2" aria-labelledby={`grupo-${group.title}`}>
          <h3 id={`grupo-${group.title}`} className="px-1 text-micro uppercase tracking-[0.08em] text-muted">
            {group.title}
          </h3>
          <ul className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
            {group.items.map((item) => (
              <li key={item.to} className="border-b border-line last:border-b-0">
                <Link
                  to={item.to}
                  className="flex min-h-[52px] items-center gap-3 px-4 py-2 transition-colors duration-150 ease-out hover:bg-elevated"
                >
                  <item.icon size={16} className="text-muted" aria-hidden="true" />
                  <span className="flex-1 text-body text-text">{item.label}</span>
                  {summaries[item.to] && (
                    <span className="max-w-[40%] truncate text-aux text-muted">{summaries[item.to]}</span>
                  )}
                  <ChevronRight size={16} className="text-muted" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/**
 * Encabezado de cada sección; en móvil, con "Ajustes" para regresar. Solo el título: el dueño no
 * quiere frases debajo de los títulos. `description` se acepta pero no se muestra (se queda en el
 * código como nota de qué es cada sección).
 */
export function SettingsPage({
  title,
  children,
}: {
  title: string
  description?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-2">
        <Link
          to="/ajustes"
          className="-ml-2 flex w-fit min-h-[40px] items-center gap-1 rounded-button px-2 text-aux text-muted hover:text-text nav:hidden"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          Tú
        </Link>
        <h2 className="text-title font-medium text-text">{title}</h2>
      </header>
      {children}
    </div>
  )
}
