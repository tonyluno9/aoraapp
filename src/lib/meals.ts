import type { FixedBlock } from './types'

/**
 * Tus comidas (docs/19 §Comidas): bloques fijos de todos los días ("Desayuno", "Comida",
 * "Cena"…). Se ven en el calendario, el motor no te pone nada encima y el recomendador deja
 * 2 h después de comer para entrenar. Se reconocen por su nombre, así no hace falta otra columna.
 */

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

export interface Meal {
  label: string
  startMin: number
  durationMin: number
}

const MEAL_LABEL = /^(?:desayuno|comida|cena|colaci[oó]n|almuerzo|lunch|merienda)\b/i

/** ¿Este bloque fijo es una comida? */
export function isMealBlock(block: Pick<FixedBlock, 'label'>): boolean {
  return MEAL_LABEL.test(block.label.trim())
}

/** Las comidas guardadas, en orden del día. */
export function mealsOf(blocks: FixedBlock[]): FixedBlock[] {
  return blocks.filter(isMealBlock).sort((a, b) => a.startMin - b.startMin)
}

const round15 = (minutes: number) => Math.round(minutes / 15) * 15

/**
 * Comidas sugeridas según cuántas haces y tu horario de sueño. La cena termina 3 h antes de
 * dormir (docs/18) y el desayuno, media hora después de levantarte.
 */
export function mealTemplate(count: number, wakeMin: number, bedtimeMin: number): Meal[] {
  const bed = bedtimeMin < 6 * 60 ? bedtimeMin + 24 * 60 : bedtimeMin
  const breakfast = { label: 'Desayuno', startMin: round15(wakeMin + 30), durationMin: 30 }
  const lunch = { label: 'Comida', startMin: 14 * 60 + 30, durationMin: 60 }
  const dinner = { label: 'Cena', startMin: Math.min(21 * 60, Math.max(19 * 60, round15(bed - 180 - 45))), durationMin: 45 }
  const snackAm = { label: 'Colación', startMin: Math.max(breakfast.startMin + 150, 11 * 60), durationMin: 15 }
  const snackPm = { label: 'Colación de la tarde', startMin: 17 * 60 + 30, durationMin: 15 }
  switch (Math.max(1, Math.min(5, count))) {
    case 1:
      return [lunch]
    case 2:
      return [breakfast, lunch]
    case 4:
      return [breakfast, snackAm, lunch, dinner]
    case 5:
      return [breakfast, snackAm, lunch, snackPm, dinner]
    default:
      return [breakfast, lunch, dinner]
  }
}

/** Los bloques de esas comidas (todos los días). */
export function mealBlocks(meals: Meal[]): Array<Omit<FixedBlock, 'id'>> {
  return meals.map((meal) => ({ label: meal.label, days: ALL_DAYS, startMin: meal.startMin, endMin: meal.startMin + meal.durationMin }))
}

/** Cambia las comidas guardadas por estas, sin tocar los demás bloques (clases, turnos…). */
export function replaceMeals(blocks: FixedBlock[], meals: Meal[], newId: () => string): FixedBlock[] {
  return [...blocks.filter((block) => !isMealBlock(block)), ...mealBlocks(meals).map((block) => ({ ...block, id: newId() }))]
}

/** Las comidas de un día como "terminan a los X minutos" (para entrenar 2 h después). */
export function mealEndsOn(blocks: FixedBlock[], weekday: number): number[] {
  return mealsOf(blocks)
    .filter((block) => block.days.includes(weekday))
    .map((block) => block.endMin)
}
