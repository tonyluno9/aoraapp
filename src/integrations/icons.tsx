import type { ReactElement } from 'react'
import type { IntegrationId } from '@/lib/types'
import { cn } from '@/lib/cn'

interface GlyphProps {
  className?: string
}

/**
 * Glifos propios, monocromáticos y genéricos: dicen de qué tipo es cada servicio (calendario,
 * salón, correo, página, lista) sin copiar el logotipo de nadie. Todos heredan currentColor y
 * comparten el mismo trazo de 1.6.
 */

const STROKE = { stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const

/** Calendario con una "G" de trazo: Google Calendar. */
export function GoogleGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" {...STROKE} />
      <path d="M8 3.5v3M16 3.5v3M3.5 9.5h17" {...STROKE} />
      <path d="M14.6 13.4h-2.4M14.6 13.4a2.8 2.8 0 1 1-.8-2" {...STROKE} />
    </svg>
  )
}

/** Pizarrón con una persona al frente: Classroom. */
export function ClassroomGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="12" rx="2" {...STROKE} />
      <circle cx="12" cy="9.3" r="1.9" {...STROKE} />
      <path d="M8.6 16.5c.5-2 1.8-3.1 3.4-3.1s2.9 1.1 3.4 3.1M8 20h8" {...STROKE} />
    </svg>
  )
}

/** Sobre con una hoja de calendario: Outlook / Microsoft 365. */
export function MicrosoftGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="3.5" y="7" width="12" height="10" rx="1.8" {...STROKE} />
      <path d="m4 8 5.5 4.2L15 8" {...STROKE} />
      <path d="M15.5 9.5h3.2c1 0 1.8.8 1.8 1.8v5.4c0 1-.8 1.8-1.8 1.8h-7" {...STROKE} />
      <path d="M17.2 12.5h1.3M17.2 15h1.3" {...STROKE} />
    </svg>
  )
}

/** Página con la esquina doblada: Notion. */
export function NotionGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M6.5 3.5h7.5l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-10.5a1.5 1.5 0 0 1-1.5-1.5V5a1.5 1.5 0 0 1 1.5-1.5Z" {...STROKE} />
      <path d="M14 3.5V8h4.5M8.5 12h7M8.5 15h7M8.5 18h4" {...STROKE} />
    </svg>
  )
}

/** Lista con palomitas: Todoist. */
export function TodoistGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="m4.5 7.5 1.5 1.5 3-3M4.5 14.5l1.5 1.5 3-3" {...STROKE} />
      <path d="M12 7.5h7.5M12 14.5h7.5M12 19.5h5" {...STROKE} />
    </svg>
  )
}

/** Nube con una cuadrícula de días: calendario de iCloud. */
export function AppleGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M7.2 18.5h10a3.8 3.8 0 0 0 .5-7.6 5.6 5.6 0 0 0-10.7-1.2A4.4 4.4 0 0 0 7.2 18.5Z" {...STROKE} />
      <path d="M9.5 13.5h.01M12 13.5h.01M14.5 13.5h.01M9.5 16h.01M12 16h.01" {...STROKE} strokeWidth={2.2} />
    </svg>
  )
}

/** Enlace de suscripción (ICS): calendario con una onda de transmisión. */
export function FeedGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="3.5" y="6" width="12" height="13.5" rx="2.5" {...STROKE} />
      <path d="M7 4v3.5M12 4v3.5M3.5 10.5h12" {...STROKE} />
      <path d="M18 9.5a4 4 0 0 1 0 6M20 7.5a7 7 0 0 1 0 10" {...STROKE} />
    </svg>
  )
}

/** Mensaje con un numeral: Slack (próximamente). */
export function SlackGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4 3.5v-3.5h0a1.5 1.5 0 0 1-1.5-1.5Z" {...STROKE} />
      <path d="M10.5 8l-1 6M14.5 8l-1 6M8.5 10h7M8 12.5h7" {...STROKE} strokeWidth={1.3} />
    </svg>
  )
}

/** Círculo con palomita: listas de tareas (Google Tasks, To Do). */
export function TasksGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" {...STROKE} />
      <path d="m8.5 12.2 2.4 2.3 4.6-4.8" {...STROKE} />
    </svg>
  )
}

/** Dos personas: reuniones (Teams). */
export function TeamsGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="9" cy="8.5" r="2.6" {...STROKE} />
      <circle cx="16.5" cy="9.5" r="2" {...STROKE} />
      <path d="M4 18.5c.6-2.8 2.5-4.4 5-4.4s4.4 1.6 5 4.4M14.5 14.3c.6-.2 1.3-.3 2-.3 2 0 3.5 1.3 4 3.5" {...STROKE} />
    </svg>
  )
}

/** Inicial en un círculo, para "Continuar con…" sin usar el logotipo de nadie. */
export function MonogramGlyph({ letter, className }: GlyphProps & { letter: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" {...STROKE} />
      <text x="12" y="16.2" textAnchor="middle" fontSize="11.5" fontWeight="500" fill="currentColor" fontFamily="Host Grotesk, system-ui, sans-serif">
        {letter}
      </text>
    </svg>
  )
}

export type GlyphId =
  | IntegrationId
  | 'google_calendar'
  | 'google_classroom'
  | 'google_tasks'
  | 'microsoft'
  | 'apple_ics'
  | 'apple_caldav'

const GLYPHS: Record<GlyphId, (props: GlyphProps) => ReactElement> = {
  google: GoogleGlyph,
  google_calendar: GoogleGlyph,
  google_classroom: ClassroomGlyph,
  google_tasks: TasksGlyph,
  microsoft: MicrosoftGlyph,
  apple: AppleGlyph,
  apple_caldav: AppleGlyph,
  apple_ics: FeedGlyph,
  notion: NotionGlyph,
  slack: SlackGlyph,
  todoist: TodoistGlyph,
  teams: TeamsGlyph,
}

interface IntegrationIconProps {
  id: GlyphId
  className?: string
  size?: number
}

/** Contenedor cuadrado (32 px por defecto) con el glifo dentro. */
export function IntegrationIcon({ id, className, size = 32 }: IntegrationIconProps) {
  const Glyph = GLYPHS[id]
  return (
    <span
      className={cn('inline-flex shrink-0 items-center justify-center rounded-card border border-line bg-elevated text-text', className)}
      style={{ width: size, height: size }}
    >
      <Glyph className="h-[62%] w-[62%]" />
    </span>
  )
}
