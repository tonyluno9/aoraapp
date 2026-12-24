/** El chat es la pantalla principal (docs/20): `/hoy`, y `/capturar` de los atajos de la app. */
export function isChatPath(pathname: string): boolean {
  return pathname === '/hoy' || pathname === '/capturar'
}
