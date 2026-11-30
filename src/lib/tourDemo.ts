import { useEffect, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { useUIStore, type TourDemo } from '@/store/useUIStore'

/**
 * Demostraciones del tutorial (docs/09 §4.6): mientras un paso explica algo, la parte iluminada
 * lo hace de verdad (el aro se llena y se pone naranja, Aura escucha, se escribe una tarea). Solo
 * cambia lo que se ve: ningún dato del store se toca.
 */

/** La demostración del paso actual, o null fuera del tutorial. */
export function useTourDemo(): TourDemo | null {
  return useUIStore((state) => (state.tourOpen ? state.tourDemo : null))
}

/** Cuenta de `from` a `to` en `ms` mientras `active` (con movimiento reducido, salta al final). */
export function useCountTo(from: number, to: number, active: boolean, ms = 1400): number {
  const reduceMotion = useReducedMotion()
  const [value, setValue] = useState(from)
  useEffect(() => {
    if (!active) return
    if (reduceMotion) {
      setValue(to)
      return
    }
    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms)
      // Sale rápido y frena al llegar (ease-out cúbica).
      const eased = 1 - Math.pow(1 - t, 3)
      setValue(from + (to - from) * eased)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    setValue(from)
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [from, to, active, ms, reduceMotion])
  return active ? value : from
}

/** El texto letra por letra mientras `active`; '' si no. */
export function useTypewriter(text: string, active: boolean, { delayMs = 500, perCharMs = 55 } = {}): string {
  const reduceMotion = useReducedMotion()
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!active) {
      setCount(0)
      return
    }
    if (reduceMotion) {
      setCount(text.length)
      return
    }
    setCount(0)
    let timer = window.setTimeout(function step() {
      setCount((current) => {
        if (current + 1 < text.length) timer = window.setTimeout(step, perCharMs)
        return current + 1
      })
    }, delayMs)
    return () => window.clearTimeout(timer)
  }, [text, active, delayMs, perCharMs, reduceMotion])
  return active ? text.slice(0, count) : ''
}

/**
 * Un volumen de voz inventado (0–1) para que el aro de Aura se mueva como si escuchara: sílabas
 * que suben y bajan, con pausas entre palabras.
 */
export function fakeVoiceLevel(timeMs: number): number {
  const t = timeMs / 1000
  const syllables = Math.abs(Math.sin(t * 9.5)) * 0.55 + Math.abs(Math.sin(t * 3.7 + 1)) * 0.35
  const words = Math.sin(t * 1.6) > -0.55 ? 1 : 0.15
  return Math.min(1, 0.08 + syllables * words)
}
