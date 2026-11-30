import { describe, expect, it } from 'vitest'
import { extractWake, parseVoiceCommand } from './commands'

// Domingo 29 de noviembre de 2026, 18:00.
const NOW = new Date(2026, 10, 29, 18, 0)

describe('extractWake', () => {
  it('despierta con «Aura» al principio y separa el pedido', () => {
    expect(extractWake('Aura, muéstrame mi calendario')).toEqual({ woke: true, rest: 'muéstrame mi calendario' })
    expect(extractWake('aura')).toEqual({ woke: true, rest: '' })
    expect(extractWake('Oye Aura, el viernes entrego el reporte')).toEqual({
      woke: true,
      rest: 'el viernes entrego el reporte',
    })
  })

  it('acepta como lo escribe a veces el dictado', () => {
    expect(extractWake('oye Laura abre pendientes')).toEqual({ woke: true, rest: 'abre pendientes' })
    expect(extractWake('Aora abre pendientes').woke).toBe(true)
  })

  it('no despierta a media frase ni con otras palabras', () => {
    expect(extractWake('tenía un aura rara').woke).toBe(false)
    expect(extractWake('ahora muéstrame mi semana').woke).toBe(false)
    expect(extractWake('Laura viene mañana').woke).toBe(false)
  })
})

describe('parseVoiceCommand', () => {
  it('lleva a las pantallas', () => {
    expect(parseVoiceCommand('muéstrame mi calendario', NOW)).toMatchObject({ kind: 'navigate', to: '/semana' })
    expect(parseVoiceCommand('mi semana', NOW)).toMatchObject({ kind: 'navigate', to: '/semana' })
    expect(parseVoiceCommand('abre pendientes', NOW)).toMatchObject({ kind: 'navigate', to: '/pendientes' })
    expect(parseVoiceCommand('ve a ajustes', NOW)).toMatchObject({ kind: 'navigate', to: '/ajustes' })
    expect(parseVoiceCommand('llévame al inicio', NOW)).toMatchObject({ kind: 'navigate', to: '/hoy' })
    expect(parseVoiceCommand('abre apariencia', NOW)).toMatchObject({ kind: 'navigate', to: '/ajustes/apariencia' })
  })

  it('abre el detalle de un día', () => {
    expect(parseVoiceCommand('muéstrame mi día', NOW)).toMatchObject({ kind: 'navigate', to: '/dia/2026-11-29' })
    expect(parseVoiceCommand('mañana', NOW)).toMatchObject({ kind: 'navigate', to: '/dia/2026-11-30' })
    expect(parseVoiceCommand('enséñame pasado mañana', NOW)).toMatchObject({ kind: 'navigate', to: '/dia/2026-12-01' })
    expect(parseVoiceCommand('muéstrame el viernes', NOW)).toMatchObject({ kind: 'navigate', to: '/dia/2026-12-04' })
    expect(parseVoiceCommand('muestra mis pendientes del lunes', NOW)).toMatchObject({
      kind: 'navigate',
      to: '/dia/2026-11-30',
    })
  })

  it('cambia el color y el modo', () => {
    expect(parseVoiceCommand('cambia la aplicación a tono azul', NOW)).toMatchObject({ kind: 'palette', palette: 'classic' })
    expect(parseVoiceCommand('pon el color rosa', NOW)).toMatchObject({ kind: 'palette', palette: 'sakura' })
    expect(parseVoiceCommand('cambia a modo día', NOW)).toMatchObject({ kind: 'theme', theme: 'claro' })
    expect(parseVoiceCommand('modo noche', NOW)).toMatchObject({ kind: 'theme', theme: 'oscuro' })
  })

  it('borra la semana, los pendientes o todo', () => {
    expect(parseVoiceCommand('límpiame mi semana y borra todo', NOW)).toEqual({ kind: 'clear', week: true, pending: false })
    expect(parseVoiceCommand('borra toda la semana y borra todos los pendientes', NOW)).toEqual({
      kind: 'clear',
      week: true,
      pending: true,
    })
    expect(parseVoiceCommand('borra todos los pendientes', NOW)).toEqual({ kind: 'clear', week: false, pending: true })
    expect(parseVoiceCommand('borra todo', NOW)).toEqual({ kind: 'clear', week: true, pending: true })
    expect(parseVoiceCommand('borra la tarea del dentista', NOW)).toEqual({ kind: 'remove', query: 'dentista' })
    expect(parseVoiceCommand('deshaz', NOW)).toEqual({ kind: 'undo' })
  })

  it('marca tareas como hechas', () => {
    expect(parseVoiceCommand('marca como hecha la práctica de programación', NOW)).toEqual({
      kind: 'complete',
      query: 'practica de programacion',
    })
    expect(parseVoiceCommand('ya terminé el reporte de cálculo', NOW)).toEqual({ kind: 'complete', query: 'reporte de calculo' })
  })

  it('manda las preguntas al asistente de la semana', () => {
    expect(parseVoiceCommand('¿me cabe el cine el jueves?', NOW)).toMatchObject({ kind: 'ask' })
    expect(parseVoiceCommand('qué tengo mañana', NOW)).toMatchObject({ kind: 'ask' })
  })

  it('lo demás se captura como tareas', () => {
    expect(parseVoiceCommand('el viernes entrego el reporte y el martes voy al dentista', NOW)).toEqual({
      kind: 'capture',
      text: 'el viernes entrego el reporte y el martes voy al dentista',
    })
    expect(parseVoiceCommand('esta semana tengo que terminar la práctica de programación', NOW)).toMatchObject({
      kind: 'capture',
    })
    expect(parseVoiceCommand('mañana dentista', NOW)).toMatchObject({ kind: 'capture' })
  })

  it('para, cancela o no hace nada', () => {
    expect(parseVoiceCommand('deja de escuchar', NOW)).toEqual({ kind: 'stop' })
    expect(parseVoiceCommand('nada', NOW)).toEqual({ kind: 'cancel' })
    expect(parseVoiceCommand('   ', NOW)).toEqual({ kind: 'empty' })
  })
})
