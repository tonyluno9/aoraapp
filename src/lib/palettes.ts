import { useEffect } from 'react'

/**
 * Estilos de color (Ajustes → Apariencia). Son presets cerrados a propósito: la persona
 * escoge uno y cambia todo junto (aros, logo, botones, acentos), sin decidir color por color.
 *
 * Los valores viven en src/index.css (`[data-palette='…']`), así el script de index.html
 * los aplica antes de pintar. Aquí van el nombre, la descripción y los colores de la
 * muestra del selector. `from`/`to` son el acento en tema oscuro; si son iguales, es un
 * estilo de un solo color, y si no, los aros llevan degradado.
 */
export type PaletteId = 'classic' | 'sakura' | 'onix' | 'lavanda' | 'jade' | 'aurora' | 'oceano' | 'atardecer'

export interface Palette {
  id: PaletteId
  name: string
  description: string
  /** Colores de la muestra: inicio y fin del aro. */
  swatch: { from: string; to: string }
}

export const PALETTES: Palette[] = [
  { id: 'classic', name: 'Classic', description: 'El azul de AORA.', swatch: { from: '#5E8EF7', to: '#5E8EF7' } },
  { id: 'sakura', name: 'Sakura', description: 'Rosa flor de cerezo.', swatch: { from: '#F28AB3', to: '#F28AB3' } },
  { id: 'onix', name: 'Ónix', description: 'Blanco y negro, sin color.', swatch: { from: '#F5F5F3', to: '#F5F5F3' } },
  { id: 'lavanda', name: 'Lavanda', description: 'El violeta de siempre.', swatch: { from: '#8B82F0', to: '#8B82F0' } },
  { id: 'jade', name: 'Jade', description: 'Verde tranquilo.', swatch: { from: '#4FC79A', to: '#4FC79A' } },
  { id: 'aurora', name: 'Aurora', description: 'Violeta que se vuelve turquesa.', swatch: { from: '#8B82F0', to: '#4FD1C5' } },
  { id: 'oceano', name: 'Océano', description: 'Azul profundo a turquesa.', swatch: { from: '#5E8EF7', to: '#4FD1C5' } },
  { id: 'atardecer', name: 'Atardecer', description: 'Rosa que cae en violeta.', swatch: { from: '#F28AB3', to: '#A78BFA' } },
]

export const DEFAULT_PALETTE: PaletteId = 'classic'

export function isPaletteId(value: unknown): value is PaletteId {
  return PALETTES.some((palette) => palette.id === value)
}

export function paletteById(id: PaletteId): Palette {
  return PALETTES.find((palette) => palette.id === id) ?? PALETTES[0]
}

/** Pone el estilo en `<html>`; el CSS hace el resto. */
export function applyPalette(id: PaletteId): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (root.dataset.palette !== id) root.dataset.palette = id
}

export function usePaletteSync(id: PaletteId): void {
  useEffect(() => applyPalette(id), [id])
}
