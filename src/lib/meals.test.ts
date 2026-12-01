import { describe, expect, it } from 'vitest'
import { isMealBlock, mealEndsOn, mealTemplate, mealsOf, replaceMeals } from './meals'
import { nextStep, presetQuestion } from './presets'
import { recommendSlots } from './recommend'
import type { FixedBlock } from './types'

describe('tus comidas', () => {
  it('sugiere las horas según tu sueño: desayuno al levantarte, cena 3 h antes de dormir', () => {
    expect(mealTemplate(3, 7 * 60, 23 * 60)).toEqual([
      { label: 'Desayuno', startMin: 7 * 60 + 30, durationMin: 30 },
      { label: 'Comida', startMin: 14 * 60 + 30, durationMin: 60 },
      { label: 'Cena', startMin: 19 * 60 + 15, durationMin: 45 },
    ])
    expect(mealTemplate(5, 7 * 60, 23 * 60).map((meal) => meal.label)).toEqual(['Desayuno', 'Colación', 'Comida', 'Colación de la tarde', 'Cena'])
  })

  it('se guardan como bloques fijos y se cambian sin tocar los demás', () => {
    const clases: FixedBlock = { id: 'c', label: 'Clases', days: [1, 2, 3], startMin: 8 * 60, endMin: 14 * 60 }
    let n = 0
    const blocks = replaceMeals([clases], mealTemplate(2, 7 * 60, 23 * 60), () => `m${n++}`)
    expect(blocks.map((block) => block.label)).toEqual(['Clases', 'Desayuno', 'Comida'])
    expect(isMealBlock(clases)).toBe(false)
    expect(mealsOf(blocks)).toHaveLength(2)
    expect(mealEndsOn(blocks, 3)).toEqual([8 * 60, 15 * 60 + 30])
    expect(replaceMeals(blocks, [], () => 'x').map((block) => block.label)).toEqual(['Clases'])
  })

  it('el recomendador del gimnasio deja 2 h después de tu comida', () => {
    let n = 0
    const state = {
      tasks: [],
      availability: { days: [0, 1, 2, 3, 4, 5, 6], startMin: 15 * 60, endMin: 22 * 60, fixedBlocks: replaceMeals([], [{ label: 'Comida', startMin: 15 * 60, durationMin: 60 }], () => `m${n++}`) },
      profile: { bedtimeMin: 23 * 60, wakeMin: 7 * 60, preferredWindows: {} },
    }
    const rec = recommendSlots('ir al gimnasio', { count: 1, durationMin: 60, bedBufferMin: 120, afterMealMin: 120, ideal: 16 * 60 }, state, new Date(2026, 11, 2, 9, 0))
    const at = new Date(rec?.slots[0] as string)
    expect(at.getHours() * 60 + at.getMinutes()).toBeGreaterThanOrEqual(18 * 60)
    expect(rec?.why).toMatch(/2 h después de comer/)
  })

  it('si no sabe a qué hora comes y te va a recomendar la hora, te lo pregunta', () => {
    expect(nextStep({ window: 'recomienda' }, [], false)).toBe('comida')
    expect(nextStep({ window: 'recomienda' }, [], true)).toBe('viaje')
    expect(nextStep({ timeMin: 18 * 60 }, [], false)).toBe('viaje')
    const question = presetQuestion('comida', {})
    expect(question.parse('a las 2')).toEqual({ lunchMin: 14 * 60 })
    expect(question.parse('como a las 3:30')).toEqual({ lunchMin: 15 * 60 + 30 })
    expect(question.parse('no tengo hora fija')).toEqual({ lunchMin: -1 })
  })
})
