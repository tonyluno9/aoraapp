import { describe, expect, it } from 'vitest'
import { matchOccupations, nearestGoal, parseNameAnswer, parseSleepHours } from './onboardingVoice'

describe('nombre dicho en voz', () => {
  it('quita "me llamo", "dime", "soy"', () => {
    expect(parseNameAnswer('Me llamo ana maría')).toBe('Ana María')
    expect(parseNameAnswer('dime Tony')).toBe('Tony')
    expect(parseNameAnswer('Hola, soy Marcelo.')).toBe('Marcelo')
    expect(parseNameAnswer('Luis')).toBe('Luis')
  })

  it('vacío si no hay nombre', () => {
    expect(parseNameAnswer('   ')).toBe('')
  })
})

describe('ocupación dicha en voz', () => {
  it('reconoce una o dos opciones', () => {
    expect(matchOccupations('Soy estudiante de la universidad').ids).toEqual(['estudiante'])
    expect(matchOccupations('estudio y trabajo de mesero en un restaurante').ids).toEqual(['estudiante', 'turnos'])
    expect(matchOccupations('tengo un taller de impresión 3D').ids).toEqual(['maquinas'])
    expect(matchOccupations('soy freelance').ids).toEqual(['independiente'])
  })

  it('si no coincide, "otro" con lo que dijo', () => {
    expect(matchOccupations('Me dedico a la veterinaria')).toEqual({ ids: ['otro'], other: 'Veterinaria' })
    expect(matchOccupations('soy piloto aviador')).toEqual({ ids: ['otro'], other: 'Piloto aviador' })
  })
})

describe('horas de sueño dichas en voz', () => {
  it('palabras, números y medias', () => {
    expect(parseSleepHours('ocho horas')).toBe(480)
    expect(parseSleepHours('siete y media')).toBe(450)
    expect(parseSleepHours('como 9')).toBe(540)
    expect(parseSleepHours('7.5 horas')).toBe(450)
  })

  it('fuera de rango o sin número', () => {
    expect(parseSleepHours('dos horas')).toBeNull()
    expect(parseSleepHours('mucho')).toBeNull()
  })

  it('la opción más cercana', () => {
    expect(nearestGoal(470, [360, 420, 450, 480, 540])).toBe(480)
  })
})
