import { describe, expect, it } from 'vitest'
import { parseNotificationAction } from './actions'

describe('acciones de los avisos', () => {
  it('reconoce completar, posponer, abrir y nada', () => {
    expect(parseNotificationAction('hecho')).toEqual({ kind: 'completar' })
    expect(parseNotificationAction('Complete')).toEqual({ kind: 'completar' })
    expect(parseNotificationAction('posponer')).toEqual({ kind: 'posponer', minutes: 15 })
    expect(parseNotificationAction('posponer-5')).toEqual({ kind: 'posponer', minutes: 5 })
    expect(parseNotificationAction('+10')).toEqual({ kind: 'posponer', minutes: 10 })
    expect(parseNotificationAction('abrir')).toEqual({ kind: 'abrir' })
    expect(parseNotificationAction('todavia')).toEqual({ kind: 'nada' })
  })

  it('sin acción no hace nada y una desconocida solo abre', () => {
    expect(parseNotificationAction(null)).toBeNull()
    expect(parseNotificationAction('  ')).toBeNull()
    expect(parseNotificationAction('otra-cosa')).toEqual({ kind: 'abrir' })
  })
})
