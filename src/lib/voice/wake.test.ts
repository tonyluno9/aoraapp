import { describe, expect, it } from 'vitest'
import { splitWakes } from './wake'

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
