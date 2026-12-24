import { describe, expect, it } from 'vitest'
import type { Task } from './types'
import { detachFromSeries, seriesIds, expandRecurring, instanceId, occursOn, ruleFromLegacy } from './recurrence'
import { deriveStatus } from './status'
import { atMinutes } from './dates'

// Lunes 23 de noviembre de 2026.
const MONDAY = new Date(2026, 10, 23)

function task(patch: Partial<Task> = {}): Task {
  return {
    id: 'natacion',
    title: 'Natación',
    category: 'deporte',
    priority: 'media',
    status: 'programada',
    durationMin: 90,
    scheduledAt: atMinutes(MONDAY, 19 * 60).toISOString(),
    deadline: null,
    locked: false,
    source: 'manual',
    ...patch,
  }
}

const days = (tasks: Task[]) =>
  tasks.map((item) => new Date(item.scheduledAt as string)).map((date) => `${date.getDate()} ${date.getHours()}`)

describe('detachFromSeries', () => {
  const full = () => expandRecurring([task({ recurrenceRule: { freq: 'diaria' } })], MONDAY, 3)
  const id = (list: Task[], index: number) => list[index].id

  it('borrar una repetición no la vuelve a crear y deja las demás', () => {
    const list = full()
    const gone = id(list, 2)
    const after = detachFromSeries(list, gone).filter((item) => item.id !== gone)
    expect(expandRecurring(after, MONDAY, 3)).toHaveLength(3)
  })

  it('borrar el primer día pasa la regla al siguiente', () => {
    const list = full()
    const after = detachFromSeries(list, id(list, 0)).filter((item) => item.id !== id(list, 0))
    expect(after[0].recurrenceRule).toEqual({ freq: 'diaria' })
    expect(after.slice(1).every((item) => item.seriesId === after[0].id)).toBe(true)
    expect(expandRecurring(after, MONDAY, 5)).toHaveLength(5)
  })

  it('sin repeticiones creadas todavía, la crea para heredarle la regla', () => {
    const only = [task({ recurrenceRule: { freq: 'semanal' } })]
    const after = detachFromSeries(only, only[0].id)
    expect(after).toHaveLength(2)
    expect(after[0].recurrenceRule).toBeUndefined()
    expect(after[1].recurrenceRule).toMatchObject({ freq: 'semanal' })
  })

  it('seriesIds junta la serie completa', () => {
    const list = full()
    expect(seriesIds(list, id(list, 2))).toHaveLength(4)
  })
})

describe('expandRecurring', () => {
  it('una semanal antigua se repite el mismo día de la semana a la misma hora', () => {
    const template = task({ recurrence: 'semanal' })
    const result = expandRecurring([template], MONDAY, 14)
    expect(days(result)).toEqual(['23 19', '30 19', '7 19'])
    const instance = result[1]
    expect(instance.id).toBe('natacion@2026-11-30')
    expect(instance.seriesId).toBe('natacion')
    expect(instance.recurrence).toBeNull()
    expect(instance.status).toBe('programada')
  })

  it('es idempotente: expandir dos veces no duplica', () => {
    const once = expandRecurring([task({ recurrence: 'diaria' })], MONDAY, 6)
    const twice = expandRecurring(once, MONDAY, 6)
    expect(once).toHaveLength(7)
    expect(twice).toHaveLength(7)
    expect(twice).toBe(once)
  })

  it('una repetición movida de hora no se vuelve a crear', () => {
    const once = expandRecurring([task({ recurrence: 'diaria' })], MONDAY, 2)
    const moved = once.map((item) =>
      item.id === instanceId('natacion', new Date(2026, 10, 24))
        ? { ...item, scheduledAt: atMinutes(new Date(2026, 10, 24), 7 * 60).toISOString() }
        : item,
    )
    expect(expandRecurring(moved, MONDAY, 2)).toHaveLength(3)
  })

  it('respeta los días de la regla, el día del mes y la fecha final', () => {
    const weekdays = task({ recurrenceRule: { freq: 'semanal', days: [1, 3, 5], until: new Date(2026, 10, 30).toISOString() } })
    expect(days(expandRecurring([weekdays], MONDAY, 14))).toEqual(['23 19', '25 19', '27 19', '30 19'])
    const monthly = task({ recurrenceRule: { freq: 'mensual' } })
    expect(days(expandRecurring([monthly], MONDAY, 70))).toEqual(['23 19', '23 19', '23 19'])
  })

  it('mueve la fecha límite junto con la hora', () => {
    const template = task({ recurrence: 'diaria', deadline: atMinutes(MONDAY, 23 * 60 + 59).toISOString() })
    const [, next] = expandRecurring([template], MONDAY, 1)
    expect(new Date(next.deadline as string).getDate()).toBe(24)
  })

  it('una tarea sin repetición o sin fecha no cambia nada', () => {
    const tasks = [task(), task({ id: 'x', recurrence: 'diaria', scheduledAt: null })]
    expect(expandRecurring(tasks, MONDAY, 7)).toBe(tasks)
  })

  it('ruleFromLegacy y occursOn', () => {
    expect(ruleFromLegacy('semanal', MONDAY)).toEqual({ freq: 'semanal', days: [1] })
    expect(ruleFromLegacy(null, MONDAY)).toBeNull()
    // 31 de cada mes: noviembre no tiene, se salta.
    expect(occursOn({ freq: 'mensual', dayOfMonth: 31 }, new Date(2026, 10, 30), MONDAY)).toBe(false)
    expect(occursOn({ freq: 'diaria', days: [1, 2] }, new Date(2026, 10, 25), MONDAY)).toBe(false)
  })
})

describe('deriveStatus', () => {
  const now = new Date(2026, 10, 23, 10, 0)
  const yesterday = atMinutes(new Date(2026, 10, 22), 9 * 60).toISOString()

  it('completada se queda completada', () => {
    expect(deriveStatus(task({ status: 'completada', scheduledAt: yesterday }), now)).toBe('completada')
  })

  it('movible de un día anterior o con fecha límite pasada: vencida', () => {
    expect(deriveStatus(task({ scheduledAt: yesterday }), now)).toBe('vencida')
    expect(deriveStatus(task({ scheduledAt: null, status: 'pendiente', deadline: yesterday }), now)).toBe('vencida')
  })

  it('un evento bloqueado que ya pasó simplemente ocurrió', () => {
    expect(deriveStatus(task({ locked: true, scheduledAt: yesterday }), now)).toBe('programada')
  })

  it('hoy más temprano no es vencida todavía; sin hora es pendiente', () => {
    expect(deriveStatus(task({ scheduledAt: atMinutes(now, 8 * 60).toISOString() }), now)).toBe('programada')
    expect(deriveStatus(task({ scheduledAt: null, status: 'vencida' }), now)).toBe('pendiente')
  })
})
