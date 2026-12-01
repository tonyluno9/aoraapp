import { describe, expect, it } from 'vitest'
import { activityKind, applyScienceDefaults, scienceWarning } from './science'
import { planCaptured } from './scheduler'
import { recommendSlots } from './recommend'
import { hasExplicitDuration } from './parser'
import { parseVoiceCommand } from './voice/commands'
import { answerFor } from './voice/answers'
import { useAppStore } from '@/store/useAppStore'
import type { Profile, Task } from './types'

// Martes 1 de diciembre de 2026, 11:00. Duerme a las 23:00 y se levanta a las 7:00.
const NOW = new Date(2026, 11, 1, 11, 0)
const FREE = { days: [0, 1, 2, 3, 4, 5, 6], startMin: 7 * 60, endMin: 23 * 60, fixedBlocks: [] }
const profile = (): Profile => ({ ...useAppStore.getState().profile, bedtimeMin: 23 * 60, wakeMin: 7 * 60, preferredWindows: {} })
const task = (id: string, title: string, patch: Partial<Task> = {}): Task => ({
  id, title, category: 'personal', priority: 'media', status: 'pendiente', durationMin: 60,
  scheduledAt: null, deadline: null, locked: false, source: 'voz', ...patch,
})
const endMinutes = (iso: string, duration: number) => {
  const at = new Date(iso)
  return at.getHours() * 60 + at.getMinutes() + duration
}

describe('qué tipo de actividad es', () => {
  it('reconoce ejercicio, cena, café, alcohol y siesta', () => {
    expect(activityKind(task('a', 'Ir al gimnasio'))).toBe('ejercicio_intenso')
    expect(activityKind(task('a', 'Clase de yoga'))).toBe('ejercicio_suave')
    expect(activityKind(task('a', 'Cenar con Ana'))).toBe('cena')
    expect(activityKind(task('a', 'Café con Luis'))).toBe('cafeina')
    expect(activityKind(task('a', 'Chelas con los del trabajo'))).toBe('alcohol')
    expect(activityKind(task('a', 'Tomar una siesta'))).toBe('siesta')
    expect(activityKind(task('a', 'Comprar pan'))).toBeNull()
  })
})

describe('el motor acomoda según la ciencia del sueño', () => {
  // El único hueco libre es de 18:00 a 23:00: así se ve hasta dónde llega cada regla.
  const busyDay: Task[] = [task('ocupado', 'Ocupado', { scheduledAt: new Date(2026, 11, 1, 11, 0).toISOString(), durationMin: 7 * 60, status: 'programada', locked: true })]
  const place = (item: Task) => {
    const plan = planCaptured(
      [{ task: { ...item, deadline: new Date(2026, 11, 1, 23, 59).toISOString() }, preferredDay: new Date(2026, 11, 1).toISOString() }],
      busyDay,
      { availability: FREE, profile: profile(), from: NOW },
    )
    return plan.placements[0]?.scheduledAt
  }

  it('el ejercicio intenso termina 2 h antes de dormir (a las 21:00 como tarde)', () => {
    const at = place(task('gym', 'Gimnasio', { category: 'deporte' }))
    expect(at).toBeTruthy()
    expect(endMinutes(at as string, 60)).toBeLessThanOrEqual(21 * 60)
  })

  it('la cena termina 3 h antes de dormir', () => {
    const at = place(task('cena', 'Cenar', { durationMin: 45 }))
    expect(endMinutes(at as string, 45)).toBeLessThanOrEqual(20 * 60)
  })

  it('el café no va en la tarde-noche (9 h antes de dormir): se pasa a otro día, temprano', () => {
    const plan = planCaptured([{ task: task('cafe', 'Café con Luis', { durationMin: 30 }), preferredDay: new Date(2026, 11, 1).toISOString() }], busyDay, {
      availability: FREE,
      profile: profile(),
      from: NOW,
    })
    const at = new Date(plan.placements[0].scheduledAt as string)
    expect(at.getDate()).not.toBe(1)
    expect(endMinutes(at.toISOString(), 30)).toBeLessThanOrEqual(14 * 60)
  })
})

describe('si tú pones una hora que va en contra, te avisa (no te lo prohíbe)', () => {
  it('gimnasio a las 22:00 → aviso con la hora ideal; a las 18:00 → nada', () => {
    const late = scienceWarning(task('g', 'Gimnasio', { scheduledAt: new Date(2026, 11, 1, 22, 0).toISOString() }), 23 * 60)
    expect(late).toMatch(/^Ojo: .*antes de las 21:00\.$/)
    expect(scienceWarning(task('g', 'Gimnasio', { scheduledAt: new Date(2026, 11, 1, 18, 0).toISOString() }), 23 * 60)).toBeNull()
  })

  it('una siesta sin duración dicha dura 20 min', () => {
    const [nap] = applyScienceDefaults([{ title: 'Tomar una siesta', category: 'personal', durationMin: 60, raw: 'tomar una siesta' }], hasExplicitDuration)
    expect(nap.durationMin).toBe(20)
  })
})

describe('recomendador de horarios', () => {
  const state = { tasks: [] as Task[], availability: FREE, profile: profile() }

  it('gimnasio martes y jueves: misma hora, por la tarde y lejos de dormir', () => {
    const rec = recommendSlots('ir al gimnasio', { days: [2, 4] }, state, NOW)
    expect(rec?.slots).toHaveLength(2)
    expect(rec?.timeMin).toBe(17 * 60 + 30)
    expect(rec?.why).toMatch(/2 h o más antes de dormir/)
  })

  it('sin días: 3 sesiones repartidas', () => {
    const rec = recommendSlots('correr', { count: 3 }, state, NOW)
    expect(rec?.slots).toHaveLength(3)
    expect(new Set(rec?.slots.map((slot) => new Date(slot).getDay())).size).toBe(3)
  })

  it('por voz se entiende (y no se anota como tarea)', () => {
    expect(parseVoiceCommand('oye Aura, quiero empezar a ir al gimnasio estos días, recomiéndame una hora para ir', NOW)).toEqual({ kind: 'recommend', activity: 'ir al gimnasio' })
    expect(parseVoiceCommand('quiero ir al gimnasio el martes y el jueves, ¿a qué hora puedo?', NOW)).toEqual({ kind: 'recommend', activity: 'ir al gimnasio', days: [2, 4] })
    expect(parseVoiceCommand('recomiéndame un horario para correr 3 veces por semana', NOW)).toEqual({ kind: 'recommend', activity: 'correr', count: 3 })
  })

  it('"¿qué día tengo gimnasio?" sin IA, también en tu horario fijo', () => {
    const intent = parseVoiceCommand('oye Aura, revísame qué día de la semana tengo entrenamiento', NOW)
    expect(intent).toMatchObject({ kind: 'answer', topic: 'cuando' })
    const app = useAppStore.getState()
    const reply = answerFor(intent as Extract<typeof intent, { kind: 'answer' }>, {
      ...app,
      tasks: [],
      availability: { ...FREE, fixedBlocks: [{ id: 'b', label: 'Entrenamiento', days: [2, 4], startMin: 17 * 60, endMin: 19 * 60 }] },
    }, NOW)
    expect(reply).toBe('«Entrenamiento» es martes y jueves de 17:00 a 19:00 (horario fijo)')
  })
})
