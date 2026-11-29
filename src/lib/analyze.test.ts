import { describe, expect, it } from 'vitest'
import type { Place, Resource } from './types'
import { analyzePhrase, parsePhrase } from './parser'
import { DEMO_DICTATION } from './fakeAI'

// Viernes 20 de noviembre de 2026, 10:00.
const NOW = new Date(2026, 10, 20, 10, 0)

const PLACES: Place[] = [
  { id: 'casa', name: 'Casa', kind: 'casa', radiusM: 100 },
  { id: 'gym', name: 'Gimnasio', kind: 'gimnasio', radiusM: 100 },
  { id: 'escuela', name: 'Escuela', kind: 'escuela', radiusM: 100 },
]
const RESOURCES: Resource[] = [
  { id: 'impresora', name: 'Impresora 3D', placeId: 'casa' },
  { id: 'claude', name: 'Claude' },
]
const CTX = { places: PLACES, resources: RESOURCES }

const local = (iso: string | null | undefined) => {
  if (!iso) return null
  const date = new Date(iso)
  return `${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

describe('analyzePhrase: confianza', () => {
  it('la frase de demostración se entiende sin IA', () => {
    const result = analyzePhrase(DEMO_DICTATION, NOW, CTX)
    expect(result.tasks).toHaveLength(3)
    expect(result.confidence).toBe(1)
    expect(result.needsAI).toBe(false)
    expect(result.reasons).toEqual([])
  })

  it('una frase sencilla con un título de una palabra conocida no pide IA', () => {
    const result = analyzePhrase('dentista mañana a las 3 y media', NOW)
    expect(result.confidence).toBe(1)
    expect(result.needsAI).toBe(false)
  })

  it('sin día ni hora baja a 0.8 y todavía no pide IA', () => {
    const result = analyzePhrase('comprar pan y leche deslactosada', NOW)
    expect(result.confidence).toBe(0.8)
    expect(result.needsAI).toBe(false)
  })

  it('planeación vaga pide IA', () => {
    const result = analyzePhrase('Reorganiza mi semana para adelantar lo de la escuela sin matarme', NOW)
    expect(result.confidence).toBe(0.5)
    expect(result.needsAI).toBe(true)
    expect(result.reasons.length).toBeGreaterThanOrEqual(2)
  })

  it('un rango que no sabe acomodar pide IA', () => {
    const result = analyzePhrase('mañana estudiar entre las 3 y las 5', NOW)
    expect(result.confidence).toBeLessThanOrEqual(0.6)
    expect(result.needsAI).toBe(true)
  })

  it('una frase larga baja la confianza', () => {
    const long = `${'mañana revisar los apuntes de la clase de física con calma '.repeat(4)}`
    expect(long.length).toBeGreaterThan(220)
    expect(analyzePhrase(long, NOW).confidence).toBeLessThan(1)
  })

  it('un título sin contexto ("lo entrego") pide IA', () => {
    const result = analyzePhrase(
      'Tengo un encargo de impresión 3D para Juan, lo entrego el viernes, y otro para Ana que entrego el lunes',
      NOW,
      CTX,
    )
    expect(result.needsAI).toBe(true)
  })

  it('una condición que no sabe convertir pide IA aunque la confianza sea alta', () => {
    const result = analyzePhrase('mañana estudiar mientras se lava la ropa', NOW)
    expect(result.confidence).toBeGreaterThanOrEqual(0.8)
    expect(result.needsAI).toBe(true)
  })

  it('una frase vacía no tiene tareas ni pide IA', () => {
    expect(analyzePhrase('   ', NOW)).toMatchObject({ tasks: [], confidence: 0, needsAI: false })
  })
})

describe('analyzePhrase: "de X a Y"', () => {
  it('"de 9 a 5" es hora de inicio y duración', () => {
    const [task] = analyzePhrase('trabajo de 9 a 5 el lunes', NOW).tasks
    expect(local(task.scheduledAt)).toBe('23 09:00')
    expect(task.durationMin).toBe(8 * 60)
    expect(task.title).toBe('Trabajo')
  })

  it('"de 8 a 10 de la noche" pone la noche en las dos horas', () => {
    const [task] = analyzePhrase('mañana de 8 a 10 de la noche estudiar', NOW).tasks
    expect(local(task.scheduledAt)).toBe('21 20:00')
    expect(task.durationMin).toBe(120)
  })

  it('"de 8 horas" sigue siendo una duración', () => {
    const [task] = analyzePhrase('mañana leer de 2 horas', NOW).tasks
    expect(task.durationMin).toBe(120)
    expect(task.scheduledAt).toBeNull()
  })
})

describe('analyzePhrase: datos del perfil', () => {
  it('el coche en el mecánico hasta el viernes', () => {
    const result = analyzePhrase('mi coche está en el mecánico hasta el viernes', NOW)
    expect(result.tasks).toEqual([])
    expect(result.profileUpdates).toHaveLength(1)
    const [update] = result.profileUpdates
    expect(update).toMatchObject({ kind: 'transporte', mode: 'coche', available: false })
    // Dicho en viernes, "el viernes" es el de la próxima semana.
    expect(update.kind === 'transporte' && local(update.until)).toBe('27 00:00')
  })

  it('el coche descompuesto y la moto en el taller', () => {
    expect(analyzePhrase('se descompuso mi coche', NOW).profileUpdates[0]).toMatchObject({
      kind: 'transporte',
      mode: 'coche',
      available: false,
    })
    expect(analyzePhrase('mi moto está en el taller', NOW).profileUpdates[0]).toMatchObject({
      kind: 'transporte',
      mode: 'moto',
      available: false,
    })
    expect(analyzePhrase('el carro sigue en el taller', NOW).profileUpdates[0]).toMatchObject({ mode: 'coche' })
  })

  it('"no tengo coche hasta el lunes" guarda cuándo vuelve', () => {
    const [update] = analyzePhrase('no tengo coche hasta el lunes', NOW).profileUpdates
    expect(update).toMatchObject({ kind: 'transporte', mode: 'coche', available: false })
    expect(update.kind === 'transporte' && local(update.until)).toBe('23 00:00')
  })

  it('"ya me regresaron el coche"', () => {
    expect(analyzePhrase('ya me regresaron el coche', NOW).profileUpdates).toEqual([
      { kind: 'transporte', mode: 'coche', available: true },
    ])
  })

  it('"hoy no puedo después de las 8" es hasta las 20:00 de hoy', () => {
    const result = analyzePhrase('hoy no puedo después de las 8', NOW)
    expect(result.tasks).toEqual([])
    expect(result.profileUpdates).toEqual([{ kind: 'disponibilidad-dia', date: '2026-11-20', endMin: 20 * 60 }])
  })

  it('"mañana no puedo antes de las 10"', () => {
    expect(analyzePhrase('mañana no puedo antes de las 10', NOW).profileUpdates).toEqual([
      { kind: 'disponibilidad-dia', date: '2026-11-21', startMin: 10 * 60 },
    ])
  })

  it('sueño, hora de despertar y edad', () => {
    expect(analyzePhrase('quiero dormir 8 horas', NOW).profileUpdates).toEqual([{ kind: 'sueno', sleepTargetMin: 480 }])
    expect(analyzePhrase('duermo 7 horas', NOW).profileUpdates).toEqual([{ kind: 'sueno', sleepTargetMin: 420 }])
    expect(analyzePhrase('me levanto a las 6', NOW).profileUpdates).toEqual([{ kind: 'despertar', wakeMin: 360 }])
    expect(analyzePhrase('tengo 22 años', NOW).profileUpdates).toEqual([{ kind: 'edad', age: 22 }])
  })

  it('varios datos en una frase, sin tareas', () => {
    const result = analyzePhrase('tengo 22 años, quiero dormir 8 horas y me levanto a las 6', NOW)
    expect(result.tasks).toEqual([])
    expect(result.profileUpdates.map((item) => item.kind)).toEqual(['edad', 'sueno', 'despertar'])
    expect(result.needsAI).toBe(false)
  })

  it('"mi límite de Claude se acaba a las 3" es un límite hasta las 15:00 de hoy', () => {
    for (const phrase of ['mi límite de Claude se acaba a las 3', 'mi límite de Claude se acaba a las 3 de la tarde']) {
      const result = analyzePhrase(phrase, NOW)
      expect(result.tasks).toEqual([])
      expect(result.profileUpdates).toEqual([
        { kind: 'limite-recurso', resourceName: 'Claude', untilMin: 15 * 60, date: '2026-11-20' },
      ])
    }
  })

  it('un dato del perfil y una tarea en la misma frase', () => {
    const result = analyzePhrase('mi coche está en el taller y mañana voy al gimnasio', NOW, CTX)
    expect(result.profileUpdates).toHaveLength(1)
    expect(result.tasks).toHaveLength(1)
    expect(result.tasks[0]).toMatchObject({ title: 'Ir al gimnasio', placeId: 'gym' })
  })

  it('parsePhrase ignora los datos del perfil', () => {
    expect(parsePhrase('mi coche está en el mecánico', NOW)).toEqual([])
    expect(parsePhrase('tengo que lavar el coche el jueves', NOW)).toHaveLength(1)
  })
})

describe('analyzePhrase: lugares, recursos y tareas desatendidas', () => {
  it('reconoce un lugar guardado y sugiere guardar uno nuevo', () => {
    expect(analyzePhrase('mañana estudiar en la escuela', NOW, CTX).tasks[0].placeId).toBe('escuela')
    const bakery = analyzePhrase('pasar a la panadería', NOW, CTX)
    expect(bakery.tasks[0].placeId).toBeUndefined()
    expect(bakery.profileUpdates).toEqual([{ kind: 'lugar', name: 'Panadería', placeKind: 'tienda', known: false }])
  })

  it('"el trabajo de física" no es un lugar', () => {
    const places: Place[] = [...PLACES, { id: 'trabajo', name: 'Trabajo', kind: 'trabajo', radiusM: 100 }]
    expect(analyzePhrase('entregar el trabajo de física mañana', NOW, { places }).tasks[0].placeId).toBeUndefined()
    expect(analyzePhrase('mañana voy al trabajo', NOW, { places }).tasks[0].placeId).toBe('trabajo')
  })

  it('una impresión 3D es desatendida y toma la duración de la frase', () => {
    const result = analyzePhrase('impresión 3D de 8 horas para Juan el viernes', NOW, CTX)
    const [task] = result.tasks
    expect(task).toMatchObject({
      title: 'Impresión 3D para Juan',
      attendance: 'desatendida',
      setupMin: 15,
      teardownMin: 15,
      durationMin: 480,
      resourceId: 'impresora',
      placeId: 'casa',
    })
    expect(result.needsAI).toBe(false)
  })

  it('una tarea desatendida sin duración pide a la IA que la estime', () => {
    const result = analyzePhrase('mañana poner la lavadora', NOW)
    expect(result.tasks[0].attendance).toBe('desatendida')
    expect(result.needsAI).toBe(true)
  })

  it('una tarea que menciona un recurso guardado lo usa', () => {
    const [task] = analyzePhrase('terminar el código con Claude mañana', NOW, CTX).tasks
    expect(task.resourceId).toBe('claude')
    expect(task.attendance).toBeUndefined()
  })
})

describe('analyzePhrase: duración aclarada después de una coma', () => {
  it('"…, son 8 horas de impresión" es la duración del encargo, no otra tarea', () => {
    const result = analyzePhrase(
      'mi coche está en el taller hasta el miércoles y el viernes tengo que imprimir el encargo de Juan, son 8 horas de impresión',
      NOW,
      CTX,
    )
    expect(result.tasks).toHaveLength(1)
    const [print] = result.tasks
    expect(print.durationMin).toBe(480)
    expect(print.attendance).toBe('desatendida')
    expect(print.category).toBe('trabajo')
    expect(result.profileUpdates.some((update) => update.kind === 'transporte')).toBe(true)
    // Con la duración dicha, ya no hace falta la IA para estimarla.
    expect(result.reasons.join(' ')).not.toMatch(/cuánto tarda la máquina/)
  })

  it('una frase que empieza con un verbo sigue siendo otra tarea', () => {
    expect(analyzePhrase('comprar pan, estudiar dos horas', NOW, CTX).tasks).toHaveLength(2)
  })
})
