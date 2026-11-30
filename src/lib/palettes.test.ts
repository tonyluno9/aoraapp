import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_PALETTE, PALETTES, isPaletteId, paletteById } from './palettes'

const css = readFileSync(join(__dirname, '..', 'index.css'), 'utf8')

describe('estilos de color', () => {
  it('cada estilo tiene un id único y Classic va por defecto', () => {
    const ids = PALETTES.map((palette) => palette.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(DEFAULT_PALETTE).toBe('classic')
    expect(ids).toEqual(expect.arrayContaining(['classic', 'sakura', 'onix']))
  })

  it('cada estilo tiene sus colores en index.css para los dos temas', () => {
    for (const { id } of PALETTES) {
      const block = css.match(new RegExp(`\\[data-palette='${id}'\\]\\s*\\{([^}]*)\\}`))?.[1]
      expect(block, id).toBeDefined()
      for (const name of ['pd-accent', 'pd-accent-2', 'pd-accent-dim', 'pl-accent', 'pl-accent-2', 'pl-accent-dim']) {
        expect(block, `${id} → --${name}`).toMatch(new RegExp(`--${name}:\\s*\\d+ \\d+ \\d+`))
      }
    }
  })

  it('reconoce solo los ids que existen', () => {
    expect(isPaletteId('sakura')).toBe(true)
    expect(isPaletteId('rosa')).toBe(false)
    expect(isPaletteId(undefined)).toBe(false)
    expect(paletteById('onix').name).toBe('Ónix')
  })
})
