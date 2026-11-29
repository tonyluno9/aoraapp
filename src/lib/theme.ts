import { useEffect } from 'react'

/** Lo que elige la persona en Ajustes → Apariencia. */
export type ThemePreference = 'sistema' | 'claro' | 'oscuro'
/** Lo que se pinta: `data-theme` en `<html>`. */
export type ResolvedTheme = 'dark' | 'light'

export const THEME_LABEL: Record<ThemePreference, string> = {
  sistema: 'Sistema',
  oscuro: 'Oscuro',
  claro: 'Claro',
}

/** Color de la barra del navegador y de la PWA (el `ink` de cada tema). */
export const THEME_COLOR: Record<ResolvedTheme, string> = {
  dark: '#0B0B0B',
  light: '#F6F5F2',
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'sistema' || value === 'claro' || value === 'oscuro'
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === 'claro') return 'light'
  if (preference === 'oscuro') return 'dark'
  return systemPrefersDark ? 'dark' : 'light'
}

export function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

/** Pone el tema en `<html>` y en `<meta name="theme-color">`. */
export function applyTheme(theme: ResolvedTheme): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (root.dataset.theme !== theme) root.dataset.theme = theme
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) meta.content = THEME_COLOR[theme]
}

/**
 * Mantiene el tema al día: la preferencia guardada y, en "Sistema", el modo del sistema
 * operativo (escucha cambios en vivo). El script en línea de `index.html` ya lo puso antes
 * de pintar, para que no parpadee el tema equivocado.
 */
export function useThemeSync(preference: ThemePreference): void {
  useEffect(() => {
    applyTheme(resolveTheme(preference, systemPrefersDark()))
    if (preference !== 'sistema' || !window.matchMedia) return
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme(resolveTheme('sistema', query.matches))
    query.addEventListener?.('change', onChange)
    return () => query.removeEventListener?.('change', onChange)
  }, [preference])
}
