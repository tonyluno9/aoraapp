import { describe, expect, it } from 'vitest'
import { CATALOG, catalogGoal, catalogQuestion, catalogSession, detectCatalog, nextCatalogStep } from './presetCatalog'
import { parseVoiceCommand } from './voice/commands'
import { FRASES } from './voice/frases'
import type { Goal, Place } from './types'

const NOW = new Date(2026, 11, 2, 10, 0)
const school: Place = { id: 'e', name: 'Escuela', kind: 'escuela', radiusM: 150 }

describe('más presets: correr, fútbol, idiomas y escuela', () => {
  it('se reconocen y no se confunden con el gimnasio ni con una tarea', () => {
    const preset = (said: string) => {
      const intent = parseVoiceCommand(said, NOW)
      return intent.kind === 'preset' ? intent.preset : intent.kind
    }
    expect(preset('quiero empezar a correr')).toBe('correr')
    expect(preset('me quiero preparar para un 10k')).toBe('correr')
    expect(preset('quiero empezar a jugar futbol')).toBe('futbol')
    expect(preset('me metí a una liga de futbol')).toBe('futbol')
    expect(preset('quiero aprender inglés')).toBe('idioma')
    expect(preset('me inscribí a clases de francés')).toBe('idioma')
    expect(preset('ya entré a la uni')).toBe('escuela')
    expect(preset('empiezo el semestre el lunes')).toBe('escuela')
    expect(preset('quiero empezar a ir al gimnasio')).toBe('gimnasio')
    expect(preset('mañana voy a correr a las 7')).not.toBe('correr')
  })

  it('lo que ya dijo no se pregunta', () => {
    expect(detectCatalog('quiero prepararme para un 10k corriendo en las mañanas')?.answers).toMatchObject({ variant: '10k', window: 'manana' })
    expect(detectCatalog('quiero aprender francés con una app')?.answers).toMatchObject({ variant: 'solo', language: 'francés' })
  })

  it('las preguntas van en orden y entienden lo que contestas', () => {
    expect(nextCatalogStep('correr', {}, [])).toBe('tipo')
    expect(nextCatalogStep('correr', { variant: '5k' }, [])).toBe('hora')
    expect(nextCatalogStep('correr', { variant: '5k', window: 'manana' }, [])).toBe('dias')
    expect(nextCatalogStep('idioma', { variant: 'solo', timeMin: 8 * 60 }, [])).toBeNull()
    expect(nextCatalogStep('escuela', {}, [school])).toBe('horario')
    expect(nextCatalogStep('escuela', { horario: 'listo' }, [school])).toBe('tipo')
    expect(nextCatalogStep('escuela', { horario: 'listo', variant: '2h' }, [school])).toBe('viaje')
    expect(nextCatalogStep('escuela', { horario: 'listo', variant: '2h', mode: 'transporte' }, [school])).toBeNull()
    expect(catalogQuestion('correr', 'tipo', {}).parse('para un medio maratón')).toEqual({ variant: '21k' })
    expect(catalogQuestion('futbol', 'tipo', {}).parse('con mis amigos, cascaritas')).toEqual({ variant: 'cascarita' })
    expect(catalogQuestion('escuela', 'horario', {}).parse('te mando una foto')).toEqual({ horario: 'foto' })
  })

  it('las sesiones alternan y el largo dura más', () => {
    const goal = { ...catalogGoal('correr', { variant: '5k' }, 7 * 60), id: 'g', createdAt: NOW.toISOString() } as Goal
    expect(goal.days).toEqual([2, 4, 6])
    expect([0, 1, 2].map((n) => catalogSession(goal, n)?.title)).toEqual(['Correr · Suave', 'Correr · Intervalos', 'Correr · Largo'])
    expect(catalogSession(goal, 2)?.durationMin).toBe(50)
    const english = { ...catalogGoal('idioma', { variant: 'solo', language: 'inglés' }, 8 * 60), id: 'i', createdAt: NOW.toISOString() } as Goal
    expect(english.title).toBe('Inglés')
    expect(catalogSession(english, 0)?.title).toBe('Inglés · Práctica')
  })

  it('cada pregunta y cada cierre tiene su frase grabada', () => {
    const ids = new Set(FRASES.map((frase) => frase.id))
    for (const def of Object.values(CATALOG)) {
      expect(ids.has(def.ask.line), def.ask.line).toBe(true)
      if (def.hourLine) expect(ids.has(def.hourLine), def.hourLine).toBe(true)
      for (const key of Object.keys(def.variants)) {
        expect(ids.has(`${def.id}-listo-${key}`), `${def.id}-listo-${key}`).toBe(true)
        if (!def.variants[key].fixedDays) expect(ids.has(`${def.id}-dias-${key}`), `${def.id}-dias-${key}`).toBe(true)
      }
    }
  })
})
