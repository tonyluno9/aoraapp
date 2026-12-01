import { describe, expect, it } from 'vitest'
import { parsePhrase } from './parser'
import { planCaptured } from './scheduler'
import { modeFor, ownTravelMin, travelBetween } from './travel'
import { placeForActivity } from './trips'
import { interpretToCapture } from './ai/interpret'
import { buildCompactAgenda } from './ai/compactAgenda'
import { useAppStore } from '@/store/useAppStore'
import type { InterpretResult } from '../../supabase/functions/_shared/contracts.ts'
import type { Place, Task, TransportMode } from './types'

// Martes 1 de diciembre de 2026, 6:00.
const NOW = new Date(2026, 11, 1, 6, 0)
const home: Place = { id: 'c', name: 'Casa', kind: 'casa', radiusM: 150 }
const school: Place = { id: 'e', name: 'Escuela', kind: 'escuela', radiusM: 150 }
const gym: Place = { id: 'g', name: 'Gimnasio', kind: 'gimnasio', radiusM: 150, aliases: ['Smart Fit'] }
const transport: TransportMode[] = [
  { mode: 'coche', available: true },
  { mode: 'transporte', available: true },
  { mode: 'pie', available: true },
]

describe('lugares que se relacionan solos', () => {
  it('"la Facultad de Ingeniería" es tu Escuela y ese nombre se queda de apodo', () => {
    const [task] = parsePhrase('mañana tengo que ir a la Facultad de Ingeniería a las 10', NOW, { places: [home, school] })
    expect(task).toMatchObject({ placeId: 'e', placeAlias: 'Facultad de Ingeniería' })
  })

  it('un apodo guardado se reconoce directo ("la facu", "Smart Fit")', () => {
    const places = [home, { ...school, aliases: ['la facu'] }, gym]
    expect(parsePhrase('voy a la facu el jueves', NOW, { places })[0].placeId).toBe('e')
    expect(parsePhrase('mañana entreno en Smart Fit a las 7', NOW, { places })[0].placeId).toBe('g')
  })

  it('Haiku tampoco crea un lugar repetido: el apodo o el único lugar de ese tipo', () => {
    const places = [home, { ...school, aliases: ['CU'] }]
    const codes = buildCompactAgenda({ ...useAppStore.getState(), places, now: NOW }, 'interpret')
    expect(codes.text).toMatch(/e=Escuela\[CU\]/)
    const result = (place: string): InterpretResult => ({
      tasks: [
        {
          title: 'Clase', category: 'escuela', priority: 'media', duration_min: 60, duration_estimated: false, day: '2026-12-02', time: '10:00',
          deadline: null, alt_days: [], place, attendance: 'presente', resource: null, setup_min: null, teardown_min: null, after_index: null,
          steps: [], recurrence: null,
        },
      ],
      constraints: [], clarification: null, clarification_options: [], needs_escalation: false, off_topic: false,
    })
    const convert = (place: string) => interpretToCapture(result(place), { now: NOW, places, resources: [], codes, raw: '' })
    expect(convert('CU').tasks[0].placeId).toBe('e')
    const byKind = convert('Facultad de Ingeniería')
    expect(byKind.tasks[0]).toMatchObject({ placeId: 'e', placeAlias: 'Facultad de Ingeniería' })
    expect(byKind.profileUpdates).toHaveLength(0)
  })

  it('una actividad sin lugar dicho va al tuyo ("Ir al gimnasio" → tu Gimnasio)', () => {
    expect(placeForActivity('Ir al gimnasio', [home, school, gym])?.id).toBe('g')
    expect(placeForActivity('Entrenar pierna', [home, gym])?.id).toBe('g')
    expect(placeForActivity('Comprar pan', [home, gym])).toBeUndefined()
  })
})

describe('en qué vas y cuánto tardas', () => {
  const walking = { ...gym, mode: 'pie' as const, travelMin: 12 }

  it('el medio elegido para el lugar manda (de ida y de regreso)', () => {
    expect(modeFor(home, walking, transport, NOW)).toBe('pie')
    expect(modeFor(walking, home, transport, NOW)).toBe('pie')
    expect(modeFor(home, school, transport, NOW)).toBe('coche')
  })

  it('un medio que ese día no tienes (coche en el taller) no se usa', () => {
    const noCar = [{ mode: 'coche' as const, available: false }, { mode: 'transporte' as const, available: true }]
    expect(modeFor(home, { ...school, mode: 'coche' }, noCar, NOW)).toBe('transporte')
  })

  it('los minutos que guardaste se usan entre casa y ese lugar con ese medio', () => {
    expect(ownTravelMin(home, walking, 'pie')).toBe(12)
    expect(ownTravelMin(home, walking, 'coche')).toBeNull()
    expect(travelBetween('c', 'g', NOW, { places: [home, walking], transport })).toEqual({ minutes: 12, mode: 'pie' })
  })
})

describe('el motor aparta el viaje desde casa', () => {
  const task = (patch: Partial<Task>): Task => ({
    id: 't', title: 'Clase', category: 'escuela', priority: 'media', status: 'pendiente', durationMin: 60, scheduledAt: null,
    deadline: new Date(2026, 11, 1, 23, 59).toISOString(), locked: false, source: 'voz', ...patch,
  })
  const plan = (places: Place[]) =>
    planCaptured([{ task: task({ placeId: 'e' }), preferredDay: new Date(2026, 11, 1).toISOString() }], [], {
      availability: { days: [0, 1, 2, 3, 4, 5, 6], startMin: 7 * 60, endMin: 22 * 60, fixedBlocks: [] },
      profile: { ...useAppStore.getState().profile, bedtimeMin: 23 * 60, wakeMin: 7 * 60, preferredWindows: {} },
      places,
      transport,
      from: NOW,
    }).placements[0]?.scheduledAt

  it('lo primero del día fuera de casa empieza cuando ya llegaste (40 min de camino → 7:40 o después)', () => {
    const at = new Date(plan([home, { ...school, mode: 'transporte', travelMin: 40 }]) as string)
    expect(at.getHours() * 60 + at.getMinutes()).toBeGreaterThanOrEqual(7 * 60 + 40)
  })

  it('sin casa guardada no se aparta nada', () => {
    const at = new Date(plan([{ ...school, mode: 'transporte', travelMin: 40 }]) as string)
    expect(at.getHours() * 60 + at.getMinutes()).toBeLessThan(7 * 60 + 40)
  })
})
