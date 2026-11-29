import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUIStore } from '@/store/useUIStore'

/** Atajos globales: ⌘K paleta, N nueva tarea, T Inicio, W semana, Espacio dicta en Inicio. */
export function useShortcuts(): void {
  const navigate = useNavigate()
  const togglePalette = useUIStore((state) => state.togglePalette)
  const openCapture = useUIStore((state) => state.openCapture)
  const startCapture = useUIStore((state) => state.startCapture)

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        togglePalette()
        return
      }

      if (typing || event.metaKey || event.ctrlKey || event.altKey) return
      if (document.querySelector('[role="dialog"]')) return

      const key = event.key.toLowerCase()
      // Espacio en Inicio empieza a dictar (sin robarle el Espacio a un botón o enlace enfocado).
      const onControl = !!target && target.closest('button, a, [role="button"], [role="switch"], summary') !== null
      if (key === ' ' && !onControl && /\/(hoy|capturar)\/?$/.test(window.location.pathname)) {
        event.preventDefault()
        startCapture({ mode: 'voz' })
        return
      }
      if (key === 'n') {
        event.preventDefault()
        openCapture()
      } else if (key === 't') {
        navigate('/hoy')
      } else if (key === 'w') {
        navigate('/semana')
      }
    }

    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [navigate, openCapture, startCapture, togglePalette])
}
