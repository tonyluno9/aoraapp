import { describe, expect, it } from 'vitest'
import { parseAppOrder } from './orders'

describe('órdenes de la app que escribe Haiku (control total)', () => {
  it('anotar algo nuevo dentro de un comando', () => {
    expect(parseAppOrder('anota: comprar pan mañana')).toEqual({ op: 'anota', text: 'comprar pan mañana' })
  })

  it('editar una tarea: duración, categoría, prioridad y descripción', () => {
    expect(parseAppOrder('duración de Junta con Ana: 60 minutos')).toEqual({ op: 'tarea', query: 'Junta con Ana', patch: { durationMin: 60 } })
    expect(parseAppOrder('duración de Estudiar: 1.5 horas')).toEqual({ op: 'tarea', query: 'Estudiar', patch: { durationMin: 90 } })
    expect(parseAppOrder('categoría de Pagar la luz: personal')).toEqual({ op: 'tarea', query: 'Pagar la luz', patch: { category: 'personal' } })
    expect(parseAppOrder('prioridad de Reporte: alta')).toEqual({ op: 'tarea', query: 'Reporte', patch: { priority: 'alta' } })
    expect(parseAppOrder('descripción de Automatizar etiquetas: que se envíen solas con Zapier')).toEqual({
      op: 'tarea',
      query: 'Automatizar etiquetas',
      patch: { notes: 'que se envíen solas con Zapier' },
    })
    expect(parseAppOrder('categoría de Pagar la luz: inventada')).toBeNull()
  })

  it('tus comidas, tu sueño y tu horario', () => {
    expect(parseAppOrder('comidas: Desayuno 08:00, Comida 14:30, Cena 20:00')).toEqual({
      op: 'comidas',
      meals: [
        { label: 'Desayuno', startMin: 8 * 60, durationMin: 30 },
        { label: 'Comida', startMin: 14 * 60 + 30, durationMin: 60 },
        { label: 'Cena', startMin: 20 * 60, durationMin: 45 },
      ],
    })
    expect(parseAppOrder('sueño: me duermo 23:30, me levanto 06:45')).toEqual({ op: 'sueno', bedtimeMin: 23 * 60 + 30, wakeMin: 6 * 60 + 45 })
    expect(parseAppOrder('sueño: me levanto 07:00')).toEqual({ op: 'sueno', wakeMin: 7 * 60 })
    expect(parseAppOrder('horario: de 09:00 a 18:00 los lunes, miércoles y viernes')).toEqual({ op: 'horario', startMin: 9 * 60, endMin: 18 * 60, days: [1, 3, 5] })
    expect(parseAppOrder('horario: de 08:00 a 20:00 entre semana')).toEqual({ op: 'horario', startMin: 8 * 60, endMin: 20 * 60, days: [1, 2, 3, 4, 5] })
  })

  it('metas y lugares', () => {
    expect(parseAppOrder('pausa la meta gimnasio')).toEqual({ op: 'meta', action: 'pausa', query: 'gimnasio' })
    expect(parseAppOrder('borra la meta de leer')).toEqual({ op: 'meta', action: 'borra', query: 'leer' })
    expect(parseAppOrder('lugar: Smart Fit (gimnasio)')).toEqual({ op: 'lugar', name: 'Smart Fit', kind: 'gimnasio' })
    expect(parseAppOrder('voy a la escuela en camión')).toEqual({ op: 'viaje', place: 'escuela', mode: 'transporte' })
  })

  it('las órdenes de siempre no son de estas (las leen las reglas)', () => {
    for (const order of ['mueve Gimnasio al jueves a las 18:00', 'borra Comprar pan', 'acomoda hoy', 'meta: leer 20 minutos diario']) {
      expect(parseAppOrder(order), order).toBeNull()
    }
  })
})
