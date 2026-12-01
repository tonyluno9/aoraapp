import { describe, expect, it } from 'vitest'
import { detectPreset, gymGoal, gymLateWarning, nextStep, presetQuestion, presetSession } from './presets'
import { parseVoiceCommand } from './voice/commands'
import { planGoalSessions } from './goals'
import { recommendSlots } from './recommend'
import { activityKind, bedtimeBufferMin } from './science'
import { useAppStore } from '@/store/useAppStore'
import type { Goal, Place, Task } from './types'

// Martes 1 de diciembre de 2026, 10:00.
const NOW = new Date(2026, 11, 1, 10, 0)
const gym: Place = { id: 'g', name: 'Smart Fit', kind: 'gimnasio', radiusM: 150 }

describe('preset del gimnasio: reconocer el pedido', () => {
  it('"quiero empezar a ir al gimnasio" y sus variantes abren la conversación', () => {
    for (const said of [
      'quiero empezar a ir al gimnasio',
      'Oye, voy a retomar el gym',
      'me inscribí al gimnasio',
      'quiero ir al gym',
      'quiero empezar a entrenar',
    ]) {
      expect(parseVoiceCommand(said, NOW), said).toMatchObject({ kind: 'preset', preset: 'gimnasio' })
    }
    expect(parseVoiceCommand('recomiéndame una hora para ir al gimnasio', NOW).kind).not.toBe('preset')
    expect(parseVoiceCommand('mañana voy al gimnasio a las 6', NOW).kind).not.toBe('preset')
  })

  it('lo que ya dijo no se vuelve a preguntar', () => {
    expect(detectPreset('quiero empezar a ir al gimnasio a las 7 para hipertrofia 4 días a la semana')?.answers).toEqual({
      timeMin: 19 * 60,
      training: 'hipertrofia',
      perWeek: 4,
    })
    expect(detectPreset('quiero ir al gym lunes, miércoles y viernes en la mañana')?.answers).toEqual({
      days: [1, 3, 5],
      perWeek: 3,
      window: 'manana',
    })
  })
})

describe('preset del gimnasio: las preguntas', () => {
  it('pregunta en orden: hora, en qué vas, qué entrenas, cuántos días', () => {
    expect(nextStep({}, [gym])).toBe('hora')
    expect(nextStep({ window: 'tarde' }, [gym])).toBe('viaje')
    expect(nextStep({ window: 'tarde' }, [{ ...gym, mode: 'pie' }])).toBe('tipo')
    expect(nextStep({ window: 'tarde', mode: 'coche', training: 'fuerza' }, [gym])).toBe('dias')
    expect(nextStep({ window: 'tarde', mode: 'coche', training: 'fuerza', perWeek: 3 }, [gym])).toBeNull()
  })

  it('entiende lo que contestas además de las opciones', () => {
    expect(presetQuestion('hora', {}).parse('a las 7 de la mañana')).toEqual({ timeMin: 7 * 60 })
    expect(presetQuestion('hora', {}).parse('recomiéndame tú')).toEqual({ window: 'recomienda' })
    expect(presetQuestion('viaje', {}).parse('en camión')).toEqual({ mode: 'transporte' })
    expect(presetQuestion('tipo', {}).parse('quiero ganar músculo')).toEqual({ training: 'hipertrofia' })
    const days = presetQuestion('dias', { training: 'hipertrofia' })
    expect(days.line).toBe('gym-dias-hipertrofia')
    expect(days.parse('sí, así')).toEqual({ perWeek: 4 })
    expect(days.parse('tres')).toEqual({ perWeek: 3 })
    expect(days.parse('lunes y jueves')).toEqual({ days: [1, 4], perWeek: 2 })
  })
})

describe('preset del gimnasio: la rutina', () => {
  it('hipertrofia alterna Torso y Pierna, con el detalle en la descripción', () => {
    const goal = { ...gymGoal({ training: 'hipertrofia', perWeek: 4 }, 18 * 60, 'g'), id: 'm', createdAt: NOW.toISOString() } as Goal
    expect(presetSession(goal, 0)?.title).toBe('Gimnasio · Torso')
    expect(presetSession(goal, 1)?.title).toBe('Gimnasio · Pierna')
    const state = useAppStore.getState()
    const plan = planGoalSessions([goal], [], {
      availability: { days: [0, 1, 2, 3, 4, 5, 6], startMin: 7 * 60, endMin: 22 * 60, fixedBlocks: [] },
      profile: { ...state.profile, bedtimeMin: 23 * 60, wakeMin: 7 * 60, preferredWindows: {} },
      places: [gym],
      transport: [],
    }, NOW)
    expect(plan.tasks.map((task) => task.title)).toEqual(['Gimnasio · Torso', 'Gimnasio · Pierna', 'Gimnasio · Torso', 'Gimnasio · Pierna'])
    expect(plan.tasks[0].notes).toMatch(/Pecho, espalda/)
    expect(plan.tasks.every((task) => task.durationMin === 75)).toBe(true)
  })

  it('lo pesado termina 3 h antes de dormir; lo demás, 2 h', () => {
    const task = (title: string) => ({ title, category: 'deporte' as const, durationMin: 75 })
    expect(activityKind(task('Gimnasio · Pierna'))).toBe('ejercicio_pesado')
    expect(bedtimeBufferMin(task('Gimnasio · Fuerza A'))).toBe(180)
    expect(bedtimeBufferMin(task('Gimnasio · Cuerpo completo'))).toBe(120)
    expect(gymLateWarning(20 * 60, 'hipertrofia', { bedtimeMin: 23 * 60 })).toMatch(/3 h antes, a las 20:00/)
    expect(gymLateWarning(18 * 60, 'hipertrofia', { bedtimeMin: 23 * 60 })).toBeNull()
  })

  it('al recomendar la hora, deja 2 h después de comer', () => {
    const lunch: Task = {
      id: 'c', title: 'Comer', category: 'personal', priority: 'media', status: 'programada', durationMin: 60,
      scheduledAt: new Date(2026, 11, 1, 16, 0).toISOString(), deadline: null, locked: false, source: 'manual',
    }
    const state = {
      tasks: [lunch],
      availability: { days: [0, 1, 2, 3, 4, 5, 6], startMin: 7 * 60, endMin: 22 * 60, fixedBlocks: [] },
      profile: { bedtimeMin: 23 * 60, wakeMin: 7 * 60, preferredWindows: {} },
    }
    const rec = recommendSlots('ir al gimnasio', { count: 1, durationMin: 75, bedBufferMin: 180, afterMealMin: 120, ideal: 17 * 60 + 30 }, state, NOW)
    const at = new Date(rec?.slots[0] as string)
    // Comida de 16:00 a 17:00 → no antes de las 19:00; y terminar antes de las 20:00 → ese día no cabe la tarde.
    expect(at.getDate() === 1 ? at.getHours() * 60 + at.getMinutes() < 15 * 60 : true).toBe(true)
    // Ese día no cabe 2 h después de la comida antes de las 20:00: se queda antes y lo dice.
    expect(rec?.why).toMatch(/2 h después de comer|termina antes de tu comida/)
  })
})
