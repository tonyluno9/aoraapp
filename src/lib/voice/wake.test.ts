import { describe, expect, it, vi } from 'vitest'
import { RequestGate, splitWakes } from './wake'

describe('splitWakes', () => {
  it('sin «Aura» y sin estar atenta, no hay pedido', () => {
    expect(splitWakes('tenía que ir al súper', 0, false)).toMatchObject({ done: [], tail: null, woke: false })
  })

  it('«Aura» al principio: lo que sigue es el pedido', () => {
    expect(splitWakes('Aura muéstrame mi semana', 0, false)).toMatchObject({ done: [], tail: 'muéstrame mi semana', consumed: 1, woke: true })
  })

  it('«Aura» a media frase también cuenta (la palabra es rara)', () => {
    expect(splitWakes('listo ahí está tu semana Aura modo noche', 0, false)).toMatchObject({ tail: 'modo noche', woke: true })
  })

  it('dos pedidos seguidos sin pausa', () => {
    expect(splitWakes('Aura modo día Aura muéstrame mi semana', 0, false)).toMatchObject({
      done: ['modo día'],
      tail: 'muéstrame mi semana',
      woke: true,
    })
  })

  it('"oye Aura" y "oye Laura" no dejan la muletilla en el pedido anterior', () => {
    expect(splitWakes('Aura modo día oye Laura abre pendientes', 0, false)).toMatchObject({
      done: ['modo día'],
      tail: 'abre pendientes',
    })
  })

  it('salta lo ya atendido del mismo tramo', () => {
    // Ya se hizo "modo día" (palabras 0 a 2); ahora el tramo creció.
    expect(splitWakes('Aura modo día Aura abre pendientes', 3, false)).toMatchObject({ done: [], tail: 'abre pendientes' })
    expect(splitWakes('Aura modo día', 3, false)).toMatchObject({ tail: null, woke: false })
  })

  it('atenta (dijo «Aura» antes o tocó el aro): todo lo nuevo es pedido', () => {
    expect(splitWakes('abre pendientes', 0, true)).toMatchObject({ tail: 'abre pendientes', woke: false })
  })
})

describe('RequestGate: espera a que termine de hablar', () => {
  const isQuick = (text: string) => /^modo (dia|noche)$/.test(text)
  const setup = () => {
    vi.useFakeTimers()
    const acted: string[] = []
    const gate = new RequestGate({ act: (text) => acted.push(text), isQuick, settleMs: 900, patientMs: 2000 })
    const hooks = { onTail: () => undefined, onRun: () => undefined }
    return { acted, gate, hooks }
  }

  it('una orden se hace al cerrar la frase', () => {
    const { acted, gate, hooks } = setup()
    gate.feed(splitWakes('Aura modo dia', 0, false), true, hooks)
    expect(acted).toEqual(['modo dia'])
    vi.useRealTimers()
  })

  it('las tareas dictadas con pausas se juntan y se mandan tras el silencio', () => {
    const { acted, gate, hooks } = setup()
    // Primera frase (el navegador la cierra en la pausa)…
    gate.feed(splitWakes('Aura mañana tengo que ir temprano', 0, false), true, hooks)
    vi.advanceTimersByTime(1200)
    expect(acted).toEqual([])
    // …y sigue hablando: otro tramo, ya atenta.
    gate.feed(splitWakes('a hacer mis paquetes para TikTok', 0, true), false, hooks)
    gate.feed(splitWakes('a hacer mis paquetes para TikTok', 0, true), true, hooks)
    vi.advanceTimersByTime(1999)
    expect(acted).toEqual([])
    vi.advanceTimersByTime(1)
    expect(acted).toEqual(['mañana tengo que ir temprano a hacer mis paquetes para TikTok'])
    vi.useRealTimers()
  })

  it('un «Aura» nuevo cierra lo que estaba esperando', () => {
    const { acted, gate, hooks } = setup()
    gate.feed(splitWakes('Aura comprar leche', 0, false), true, hooks)
    gate.feed(splitWakes('Aura modo noche', 0, true), true, hooks)
    expect(acted).toEqual(['comprar leche', 'modo noche'])
    vi.useRealTimers()
  })
})
