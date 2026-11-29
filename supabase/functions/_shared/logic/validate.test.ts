import { describe, expect, it } from 'vitest'
import type { InterpretResult, InterpretTask } from '../contracts.ts'
import { normalizeTitleForEstimate, aiCacheKey } from './cacheKey.ts'
import { checkAnalyzeDay, checkInterpret, checkProfileUpdate, checkReplan, isUseful } from './validate.ts'

const ctx = { today: '2026-11-30' }

function task(overrides: Partial<InterpretTask> = {}): InterpretTask {
  return {
    title: 'Imprimir encargo de Juan',
    category: 'trabajo',
    priority: 'alta',
    duration_min: null,
    duration_estimated: true,
    day: null,
    time: null,
    deadline: '2026-12-04T09:00',
    alt_days: [],
    place: 'c',
    attendance: 'desatendida',
    resource: 'Impresora 3D',
    setup_min: 15,
    teardown_min: 15,
    after_index: null,
    steps: [],
    recurrence: null,
    ...overrides,
  }
}

function result(tasks: InterpretTask[]): InterpretResult {
  return { tasks, constraints: [], clarification: null, clarification_options: [], needs_escalation: false, off_topic: false }
}

describe('validación de rangos (docs/04 §4.2 paso 9)', () => {
  it('acepta el ejemplo de impresión 3D', () => {
    const out = checkInterpret(result([task(), task({ title: 'Entregar encargo a Juan', attendance: 'presente', resource: null, after_index: 0, duration_min: 30, day: '2026-12-04' })]), ctx)
    expect(out.errors).toEqual([])
    expect(out.value.tasks).toHaveLength(2)
  })

  it('fechas fuera de [hoy − 1, hoy + 365] se rechazan', () => {
    const out = checkInterpret(result([task({ day: '2026-11-28' }), task({ day: '2028-01-01' })]), ctx)
    expect(out.errors.length).toBe(2)
    expect(out.value.tasks[0].day).toBeNull()
  })

  it('duración 5–1440 y setup/teardown 0–120', () => {
    const out = checkInterpret(result([task({ duration_min: 2000, setup_min: 200 })]), ctx)
    expect(out.errors.some((e) => e.includes('duration_min'))).toBe(true)
    expect(out.errors.some((e) => e.includes('setup_min'))).toBe(true)
    expect(out.value.tasks[0].duration_min).toBeNull()
  })

  it('títulos de máximo 120 caracteres y sin enlaces', () => {
    const out = checkInterpret(result([task({ title: 'Ver https://malo.example.com ahora' }), task({ title: 'x'.repeat(150) })]), ctx)
    expect(out.errors.some((e) => e.includes('sin enlaces'))).toBe(true)
    expect(out.value.tasks[0].title).not.toContain('https://')
    expect(out.value.tasks[1].title.length).toBe(120)
  })

  it('horas HH:MM 24 h y fechas reales', () => {
    const out = checkInterpret(result([task({ time: '25:00', deadline: '2026-02-30T10:00' })]), ctx)
    expect(out.errors.length).toBe(2)
  })

  it('after_index solo apunta a una tarea anterior', () => {
    const out = checkInterpret(result([task({ after_index: 0 }), task({ after_index: 5 })]), ctx)
    expect(out.errors.length).toBe(2)
  })

  it('clarification de máximo 200', () => {
    const out = checkInterpret({ ...result([]), clarification: '¿'.repeat(250) }, ctx)
    expect(out.errors.some((e) => e.startsWith('clarification'))).toBe(true)
  })

  it('off_topic vacía tareas y restricciones', () => {
    const out = checkInterpret({ ...result([task()]), off_topic: true }, ctx)
    expect(out.value.tasks).toEqual([])
  })

  it('analyze_day no deja pasar cifras inventadas', () => {
    const out = checkAnalyzeDay(
      { headline: 'Día al 92%', bullets: ['Tienes 30m libres', 'Duerme 9 horas'], tone: 'alerta', suggestion_ids: ['s1', 'x'], off_topic: false },
      { ...ctx, numbersText: 'carga 92% · libre 30m · sugerencia s1' },
    )
    expect(out.value.bullets).toEqual(['Tienes 30m libres'])
    expect(out.value.suggestion_ids).toEqual(['s1'])
    expect(out.errors.length).toBe(1)
  })

  it('replan: máximo 15 movimientos y solo ids de <movibles>', () => {
    const moves = Array.from({ length: 16 }, (_, i) => ({ id: `t${i}`, day: '2026-12-01', time: null }))
    const out = checkReplan(
      { rules: [], moves, explanation: 'ok', clarification: null, needs_escalation: false, off_topic: false },
      { ...ctx, movableIds: ['t0', 't1'] },
    )
    expect(out.value.moves.map((m) => m.id)).toEqual(['t0', 't1'])
    expect(out.errors.some((e) => e.includes('máximo 15'))).toBe(true)
  })

  it('profile_update descarta claves no permitidas y edades fuera de rango', () => {
    const out = checkProfileUpdate(
      {
        facts: [
          { key: 'age', value: '200', days: [], valid_from: null, valid_until: null },
          { key: 'shift', value: '22:00-06:00', days: [1, 2, 9], valid_from: '2026-11-30', valid_until: '2026-12-06' },
          { key: 'religion' as never, value: 'x', days: [], valid_from: null, valid_until: null },
        ],
        off_topic: false,
      },
      ctx,
    )
    expect(out.value.facts.map((f) => f.key)).toEqual(['shift'])
    expect(out.value.facts[0].days).toEqual([1, 2])
  })

  it('una salida vacía no es útil (no cuenta la frase)', () => {
    expect(isUseful('interpret', result([]))).toBe(false)
    expect(isUseful('interpret', result([task()]))).toBe(true)
  })
})

describe('llaves de caché', () => {
  it('quita nombres propios del título de estimate', () => {
    expect(normalizeTitleForEstimate('Imprimir encargo de Juan')).toBe('imprimir encargo')
    expect(normalizeTitleForEstimate('Hacer la maqueta de biología')).toBe('hacer la maqueta de biologia')
  })
  it('estimate es global (misma llave para Juan y Ana)', async () => {
    const a = await aiCacheKey({ action: 'estimate', model: 'claude-haiku-5-5', text: '', agenda: '', title: 'Imprimir encargo de Juan', category: 'trabajo' })
    const b = await aiCacheKey({ action: 'estimate', model: 'claude-haiku-5-5', text: '', agenda: 'otra', title: 'Imprimir encargo de Ana', category: 'trabajo' })
    expect(a).toBe(b)
  })
  it('interpret depende del texto y del contexto', async () => {
    const base = { action: 'interpret' as const, model: 'claude-haiku-5-5' as const, agenda: 'HOY 2026-11-30 lun HORA 08:10' }
    const a = await aiCacheKey({ ...base, text: 'Mañana gym' })
    const b = await aiCacheKey({ ...base, text: 'mañana  GYM' })
    const c = await aiCacheKey({ ...base, text: 'Mañana gym', agenda: 'HOY 2026-12-01 mar HORA 08:10' })
    expect(a).toBe(b)
    expect(a).not.toBe(c)
  })
})
