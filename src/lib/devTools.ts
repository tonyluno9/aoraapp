/**
 * Herramientas de desarrollador (Ajustes → Desarrollador): Pro para pruebas, reiniciar todo y
 * volver a ver la bienvenida. Aparecen con `npm run dev`, con `VITE_DEV_TOOLS=true` en el
 * build, o en cualquier copia abriendo una vez `?dev=1` (y se quitan con `?dev=0`).
 */

const FLAG = 'aoraa-dev'

function readFlag(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const param = new URLSearchParams(window.location.search).get('dev')
    if (param === '1') window.localStorage.setItem(FLAG, '1')
    if (param === '0') window.localStorage.removeItem(FLAG)
    return window.localStorage.getItem(FLAG) === '1'
  } catch {
    return false
  }
}

export const DEV_TOOLS_ENABLED =
  import.meta.env.DEV ||
  ((import.meta.env as Record<string, string | undefined>).VITE_DEV_TOOLS ?? '') === 'true' ||
  readFlag()

/** Borra todo lo que AORA guarda en este navegador y vuelve a la bienvenida, como la primera vez. */
export function wipeLocalData(): void {
  try {
    const keys: string[] = []
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index)
      // Se queda la bandera de desarrollador para no perder este panel.
      if (key && key.startsWith('aoraa') && key !== FLAG) keys.push(key)
    }
    keys.forEach((key) => window.localStorage.removeItem(key))
    window.sessionStorage.clear()
  } catch {
    // Sin almacenamiento: no hay nada que borrar.
  }
  // Con la ruta de la app (en GitHub Pages vive en /aoraapp/, no en la raíz).
  window.location.assign(`${import.meta.env.BASE_URL}bienvenida`)
}
