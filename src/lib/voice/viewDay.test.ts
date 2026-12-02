import { describe, expect, it } from 'vitest'
import { parseVoiceCommand } from './commands'

// Miércoles 2 de diciembre de 2026, 16:00.
const NOW = new Date(2026, 11, 2, 16, 0)
const to = (said: string) => {
  const intent = parseVoiceCommand(said, NOW)
  return intent.kind === 'navigate' ? intent.to : intent.kind
}

describe('ver un día como lo diría una persona', () => {
  it('ayer, antier, hoy, mañana', () => {
    expect(to('muéstrame ayer')).toBe('/dia/2026-12-01')
    expect(to('ahora muéstrame ayer')).toBe('/dia/2026-12-01')
    expect(to('muéstrame mi día de ayer')).toBe('/dia/2026-12-01')
    expect(to('abre antier')).toBe('/dia/2026-11-30')
    expect(to('muéstrame hoy')).toBe('/dia/2026-12-02')
    expect(to('muéstrame el miércoles')).toBe('/dia/2026-12-02')
    expect(to('muéstrame miércoles')).toBe('/dia/2026-12-02')
    expect(to('enséñame mañana')).toBe('/dia/2026-12-03')
  })

  it('un día de la semana: el que sigue, el pasado, el de esta semana o el de la otra', () => {
    expect(to('muéstrame el martes')).toBe('/dia/2026-12-08')
    expect(to('ahora muéstrame el lunes')).toBe('/dia/2026-12-07')
    expect(to('muéstrame el lunes pasado')).toBe('/dia/2026-11-30')
    expect(to('muéstrame el martes de esta semana')).toBe('/dia/2026-12-01')
    expect(to('muéstrame el viernes de la otra semana')).toBe('/dia/2026-12-11')
    expect(to('muéstrame el jueves de la semana pasada')).toBe('/dia/2026-11-26')
  })

  it('una fecha y la semana pasada o la próxima', () => {
    expect(to('muéstrame el 15 de diciembre')).toBe('/dia/2026-12-15')
    expect(to('abre el 3 de enero')).toBe('/dia/2027-01-03')
    expect(to('abre el día 2026-12-20')).toBe('/dia/2026-12-20')
    expect(to('muéstrame la semana pasada')).toBe('/semana?fecha=2026-11-25')
    expect(to('muéstrame la próxima semana')).toBe('/semana?fecha=2026-12-09')
  })

  it('no confunde una tarea con ver un día', () => {
    expect(to('mañana tengo dentista')).not.toBe('/dia/2026-12-03')
  })
})
