import { describe, expect, it } from 'vitest'
import type { Availability, Place, Profile, Resource, Task, TransportMode } from './types'
import { planAllPending, planCaptured, planMoveToDay, planTasks } from './scheduler'
import { DEFAULT_PROFILE } from './profile'
import { atMinutes, minutesOfDay } from './dates'

// Lunes 23 de noviembre de 2026, 06:00.
const MONDAY = new Date(2026, 10, 23, 6, 0)
const day = (offset: number) => new Date(2026, 10, 23 + offset)

const CASA: Place = { id: 'casa', name: 'Casa', kind: 'casa', radiusM: 100 }
const ESCUELA: Place = { id: 'escuela', name: 'Escuela', kind: 'escuela', radiusM: 100 }
const GYM: Place = { id: 'gym', name: 'Gimnasio', kind: 'gimnasio', radiusM: 100 }
const TRABAJO: Place = { id: 'trabajo', name: 'Trabajo', kind: 'trabajo', radiusM: 100 }
const PLACES = [CASA, ESCUELA, GYM, TRABAJO]

const WITH_CLASSES: Availability = {
  days: [1, 2, 3, 4, 5, 6],
  startMin: 7 * 60,
  endMin: 22 * 60,
  fixedBlocks: [
    { id: 'clases', label: 'Clases', days: [1, 2, 3, 4, 5], startMin: 9 * 60, endMin: 14 * 60, placeId: 'escuela' },
  ],
}

const PROFILE: Profile = { ...DEFAULT_PROFILE, travelBufferMin: 20 }

let counter = 0
function task(patch: Partial<Task> = {}): Task {
  counter += 1
  return {
    id: `p${counter}`,
    title: `Tarea ${counter}`,
    category: 'personal',
    priority: 'media',
    status: 'pendiente',
    durationMin: 60,
    scheduledAt: null,
    deadline: null,
    locked: false,
    source: 'manual',
    ...patch,
  }
}

const startOf = (iso: string) => new Date(iso)
const clockOf = (iso: string) => {
  const date = new Date(iso)
  return `${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

describe('planTasks: traslados', () => {
  it('deja el traslado desde la escuela antes del gimnasio y lo explica', () => {
    const gym = task({ title: 'Gimnasio', durationMin: 150, placeId: 'gym', category: 'deporte' })
    const result = planTasks([gym], [], {
      availability: WITH_CLASSES,
      profile: PROFILE,
      places: PLACES,
      from: MONDAY,
    })
    const [placement] = result.placements
    // Antes de clases no caben 2 h 30 min; después: 14:00 + 20 min de traslado → 14:30.
    expect(clockOf(placement.scheduledAt)).toBe('23 14:30')
    expect(placement.explanation).toContain('Dejé 20 min de traslado desde Escuela')
    expect(placement.travelMin).toBe(20)
    expect(result.travelBlocks).toContainEqual(
      expect.objectContaining({ fromPlaceId: 'escuela', toPlaceId: 'gym', minutes: 20 }),
    )
  })

  it('una tarea sin lugar no deja traslado, solo la holgura de siempre', () => {
    const free = task({ durationMin: 150 })
    const result = planTasks([free], [], { availability: WITH_CLASSES, profile: PROFILE, places: PLACES, from: MONDAY })
    expect(clockOf(result.placements[0].scheduledAt)).toBe('23 14:15')
    expect(result.travelBlocks).toEqual([])
  })

  it('la siguiente tarea tiene que alcanzarse a tiempo', () => {
    const work = task({
      status: 'programada',
      placeId: 'trabajo',
      scheduledAt: atMinutes(day(0), 17 * 60).toISOString(),
    })
    // 14:30–16:45 + 20 min a Trabajo = 17:05: ya no llega. Se va después del trabajo.
    const gym = task({ durationMin: 135, placeId: 'gym' })
    const result = planTasks([gym], [work], {
      availability: WITH_CLASSES,
      profile: PROFILE,
      places: PLACES,
      from: MONDAY,
    })
    expect(clockOf(result.placements[0].scheduledAt)).toBe('23 18:30')
    expect(result.placements[0].explanation).toContain('desde Trabajo')
  })

  it('con el coche en el taller cambia a transporte público', () => {
    const casa: Place = { ...CASA, lat: 19.4326, lng: -99.1332 }
    const gymPlace: Place = { ...GYM, lat: 19.44, lng: -99.15 }
    const availability: Availability = {
      ...WITH_CLASSES,
      fixedBlocks: [{ id: 'home', label: 'Trabajo en casa', days: [1, 2, 3, 4, 5], startMin: 9 * 60, endMin: 14 * 60, placeId: 'casa' }],
    }
    const transport: TransportMode[] = [
      { mode: 'coche', available: false, until: day(4).toISOString() },
      { mode: 'transporte', available: true },
      { mode: 'pie', available: true },
    ]
    const gym = task({ durationMin: 150, placeId: 'gym' })
    const ctx = { availability, profile: DEFAULT_PROFILE, places: [casa, gymPlace], transport }

    const monday = planTasks([gym], [], { ...ctx, from: MONDAY })
    expect(monday.travelBlocks?.[0]).toMatchObject({ mode: 'transporte', minutes: 20 })
    expect(clockOf(monday.placements[0].scheduledAt)).toBe('23 14:30')

    // El viernes ya regresó el coche: 15 min.
    const friday = planTasks([gym], [], { ...ctx, from: new Date(2026, 10, 27, 6, 0) })
    expect(friday.travelBlocks?.[0]).toMatchObject({ mode: 'coche', minutes: 15 })
    expect(clockOf(friday.placements[0].scheduledAt)).toBe('27 14:15')
  })
})

describe('planTasks: sueño y restricciones del día', () => {
  const allDay: Availability = { days: [0, 1, 2, 3, 4, 5, 6], startMin: 0, endMin: 24 * 60, fixedBlocks: [] }

  it('nunca coloca nada entre la hora de dormir y la de despertar', () => {
    const late = task({ durationMin: 60 })
    const at22 = new Date(2026, 10, 23, 22, 0)
    // Sin perfil, el horario 0–24 deja ponerla a las 22:15.
    expect(clockOf(planTasks([late], [], { availability: allDay, from: at22 }).placements[0].scheduledAt)).toBe('23 22:15')
    // Con perfil (dormir 23:00–7:00) se va al día siguiente a las 7:00.
    const result = planTasks([late], [], { availability: allDay, profile: DEFAULT_PROFILE, from: at22 })
    expect(clockOf(result.placements[0].scheduledAt)).toBe('24 07:00')
  })

  it('la meta de sueño adelanta la hora de dormir si hace falta', () => {
    const profile: Profile = { ...DEFAULT_PROFILE, wakeMin: 6 * 60, sleepTargetMin: 9 * 60 }
    const late = task({ durationMin: 60 })
    const at20 = new Date(2026, 10, 23, 20, 0)
    // Dormir 9 h para despertar a las 6:00: de 21:00 a 6:00.
    const result = planTasks([late], [], { availability: allDay, profile, from: at20 })
    expect(clockOf(result.placements[0].scheduledAt)).toBe('24 06:00')
  })

  it('"hoy no puedo después de las 8" se respeta solo ese día', () => {
    const evening = task({ durationMin: 60 })
    const at19 = new Date(2026, 10, 23, 19, 0)
    const result = planTasks([evening], [], {
      availability: WITH_CLASSES,
      dayConstraints: [{ date: '2026-11-23', endMin: 20 * 60 }],
      from: at19,
    })
    expect(clockOf(result.placements[0].scheduledAt)).toBe('24 07:00')
  })
})

describe('planTasks: tareas desatendidas', () => {
  it('dos impresiones 3D de 8 h: la segunda arranca a las 17:00 cuando la persona está en casa', () => {
    const availability: Availability = { days: [0, 1, 2, 3, 4, 5, 6], startMin: 9 * 60, endMin: 22 * 60, fixedBlocks: [] }
    const printer: Resource = { id: 'impresora', name: 'Impresora 3D', placeId: 'casa' }
    const print = (title: string, deadlineDay: Date) =>
      task({
        title,
        durationMin: 8 * 60,
        attendance: 'desatendida',
        setupMin: 15,
        teardownMin: 15,
        resourceId: 'impresora',
        deadline: atMinutes(deadlineDay, 23 * 60 + 59).toISOString(),
      })
    const juan = print('Impresión de Juan', day(4)) // viernes
    const ana = print('Impresión de Ana', day(7)) // lunes siguiente

    const result = planTasks([ana, juan], [], {
      availability,
      profile: DEFAULT_PROFILE,
      places: PLACES,
      resources: [printer],
      from: MONDAY,
    })
    expect(result.conflicts).toEqual([])
    const first = result.placements.find((item) => item.taskId === juan.id)!
    const second = result.placements.find((item) => item.taskId === ana.id)!

    expect(clockOf(first.scheduledAt)).toBe('23 09:00')
    expect(first.presence?.map((item) => clockOf(item.startISO))).toEqual(['23 09:00', '23 16:45'])
    expect(first.presence?.every((item) => item.placeId === 'casa')).toBe(true)
    expect(first.explanation).toContain('Impresora 3D trabaja sola hasta las 17:00')

    // La segunda empieza justo cuando termina la primera.
    expect(clockOf(second.scheduledAt)).toBe('23 17:00')
    // Termina a la 1:00 mientras duermes: se retira al día siguiente a las 9:00.
    expect(second.presence?.map((item) => clockOf(item.startISO))).toEqual(['23 17:00', '24 09:00'])
    expect(clockOf(second.resourceUntil!)).toBe('24 09:15')
  })

  it('la persona queda libre mientras la máquina trabaja', () => {
    const availability: Availability = { days: [0, 1, 2, 3, 4, 5, 6], startMin: 9 * 60, endMin: 22 * 60, fixedBlocks: [] }
    const laundry = task({ durationMin: 120, attendance: 'desatendida', setupMin: 15, teardownMin: 15 })
    const study = task({ durationMin: 60, priority: 'baja' })
    const result = planTasks([laundry, study], [], { availability, profile: DEFAULT_PROFILE, from: MONDAY })
    const studyAt = result.placements.find((item) => item.taskId === study.id)!.scheduledAt
    // Lavadora 9:00–11:00; arrancarla toma hasta 9:15 y con holgura estudia a las 9:30.
    expect(clockOf(studyAt)).toBe('23 09:30')
  })

  it('una tarea desatendida ya agendada mantiene ocupada la máquina', () => {
    const availability: Availability = { days: [0, 1, 2, 3, 4, 5, 6], startMin: 9 * 60, endMin: 22 * 60, fixedBlocks: [] }
    const running = task({
      status: 'programada',
      durationMin: 4 * 60,
      attendance: 'desatendida',
      resourceId: 'impresora',
      scheduledAt: atMinutes(day(0), 9 * 60).toISOString(),
    })
    const next = task({ durationMin: 2 * 60, attendance: 'desatendida', resourceId: 'impresora' })
    const result = planTasks([next], [running], {
      availability,
      resources: [{ id: 'impresora', name: 'Impresora' }],
      from: MONDAY,
    })
    expect(clockOf(result.placements[0].scheduledAt)).toBe('23 13:00')
  })
})

describe('planTasks: recursos con horario', () => {
  const claude: Resource = {
    id: 'claude',
    name: 'Claude',
    windows: [{ days: [0, 1, 2, 3, 4, 5, 6], startMin: 0, endMin: 15 * 60 }],
  }
  const busyMorning = task({
    status: 'programada',
    durationMin: 5 * 60,
    scheduledAt: atMinutes(day(0), 7 * 60).toISOString(),
  })
  const availability: Availability = { ...WITH_CLASSES, fixedBlocks: [] }

  it('una tarea que usa Claude se coloca antes de las 15:00', () => {
    const code = task({ durationMin: 120, resourceId: 'claude' })
    const result = planTasks([code], [busyMorning], { availability, resources: [claude], from: MONDAY })
    expect(clockOf(result.placements[0].scheduledAt)).toBe('23 12:15')
    expect(result.placements[0].explanation).toContain('puedes usar Claude')
  })

  it('si ya no cabe antes de las 15:00, se va al día siguiente', () => {
    const code = task({ durationMin: 180, resourceId: 'claude' })
    const withLimit = planTasks([code], [busyMorning], { availability, resources: [claude], from: MONDAY })
    expect(clockOf(withLimit.placements[0].scheduledAt)).toBe('24 07:00')
    const withoutLimit = planTasks([code], [busyMorning], { availability, from: MONDAY })
    expect(clockOf(withoutLimit.placements[0].scheduledAt)).toBe('23 12:15')
  })

  it('un límite de un solo día solo aplica ese día', () => {
    const limited: Resource = { id: 'claude', name: 'Claude', limits: [{ date: '2026-11-23', untilMin: 15 * 60 }] }
    const code = task({ durationMin: 180, resourceId: 'claude' })
    const result = planTasks([code], [busyMorning], { availability, resources: [limited], from: MONDAY })
    expect(clockOf(result.placements[0].scheduledAt)).toBe('24 07:00')
  })
})

describe('planTasks: horario preferido', () => {
  const profile: Profile = { ...DEFAULT_PROFILE, preferredWindows: { escuela: { startMin: 18 * 60, endMin: 21 * 60 } } }

  it('intenta primero el horario preferido de la categoría', () => {
    const homework = task({ category: 'escuela' })
    const result = planTasks([homework], [], { availability: WITH_CLASSES, profile, from: MONDAY })
    expect(clockOf(result.placements[0].scheduledAt)).toBe('23 18:00')
    expect(result.placements[0].explanation).toContain('horario preferido para escuela')
  })

  it('si el horario preferido está lleno, la coloca en otro hueco del mismo día', () => {
    const blocker = task({ status: 'programada', durationMin: 4 * 60, scheduledAt: atMinutes(day(0), 17 * 60 + 30).toISOString() })
    const homework = task({ category: 'escuela' })
    const result = planTasks([homework], [blocker], { availability: WITH_CLASSES, profile, from: MONDAY })
    expect(clockOf(result.placements[0].scheduledAt)).toBe('23 07:00')
  })

  it('otra categoría no usa el horario preferido', () => {
    const errand = task({ category: 'personal' })
    const result = planTasks([errand], [], { availability: WITH_CLASSES, profile, from: MONDAY })
    expect(minutesOfDay(startOf(result.placements[0].scheduledAt))).toBe(7 * 60)
  })
})

describe('envolturas del planeador', () => {
  it('planCaptured busca desde el día que dijo la persona, en orden', () => {
    const a = task({ durationMin: 60 })
    const b = task({ durationMin: 60 })
    const result = planCaptured(
      [
        { task: a, preferredDay: day(2).toISOString() },
        { task: b, preferredDay: null },
      ],
      [],
      { availability: WITH_CLASSES, from: MONDAY },
    )
    expect(clockOf(result.placements[0].scheduledAt)).toBe('25 07:00')
    expect(clockOf(result.placements[1].scheduledAt)).toBe('23 07:00')
    // "Hoy" y "mañana" se dicen respecto a ahora, no al día desde el que se buscó.
    expect(result.placements[0].explanation).toContain('Colocada el miércoles')
    expect(result.placements[1].explanation).toContain('Colocada hoy')
  })

  it('planAllPending cambia una fecha límite vencida por el final del día nuevo', () => {
    const expired = task({ deadline: atMinutes(day(-3), 12 * 60).toISOString() })
    const { result, tasks } = planAllPending([expired], { availability: WITH_CLASSES, from: MONDAY })
    expect(result.placements).toHaveLength(1)
    const updated = tasks[0]
    expect(updated.status).toBe('programada')
    expect(clockOf(updated.deadline!)).toBe('23 23:59')
  })

  it('planMoveToDay solo busca en el día destino', () => {
    const full = task({ status: 'programada', durationMin: 15 * 60, scheduledAt: atMinutes(day(3), 7 * 60).toISOString() })
    const moving = task({ status: 'programada', scheduledAt: atMinutes(day(1), 15 * 60).toISOString() })
    const ctx = { availability: { ...WITH_CLASSES, fixedBlocks: [] }, from: MONDAY }
    expect(planMoveToDay(moving, [full], day(3).toISOString(), ctx)).toBeNull()
    expect(clockOf(planMoveToDay(moving, [full], day(2).toISOString(), ctx)!.scheduledAt)).toBe('25 07:00')
  })
})
