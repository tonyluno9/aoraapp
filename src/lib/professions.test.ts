import { describe, expect, it } from 'vitest'
import { PROFESSIONS, kindsOf, matchProfessions, searchProfessions } from './professions'

describe('searchProfessions', () => {
  it('busca por nombre y por otras formas, sin acentos', () => {
    expect(searchProfessions('enfer')[0].label).toBe('Enfermero')
    expect(searchProfessions('doctora').map((p) => p.label)).toContain('Médico')
    expect(searchProfessions('disenador')[0].label).toBe('Diseñador')
    expect(searchProfessions('')).toEqual([])
  })

  it('hay muchas para elegir', () => {
    expect(PROFESSIONS.length).toBeGreaterThan(60)
  })
})

describe('matchProfessions', () => {
  it('varias en una frase, y la que no está se queda como la dijo', () => {
    const answer = matchProfessions('Soy estudiante, trabajo de mesero y también soy veterinaria')
    expect(answer.found.map((p) => p.label)).toEqual(['Estudiante universitario', 'Mesero'])
    expect(answer.custom).toEqual(['Veterinaria'])
  })

  it('solo una que no está', () => {
    expect(matchProfessions('me dedico a la apicultura')).toEqual({ found: [], custom: ['Apicultura'] })
  })
})

describe('kindsOf', () => {
  it('lo que no está cuenta como "otro"; sin repetir, hasta dos', () => {
    expect(kindsOf(['Enfermero', 'Médico', 'Veterinaria'])).toEqual(['turnos', 'otro'])
  })
})
