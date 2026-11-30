import { describe, expect, it } from 'vitest'
import { parseDurationWords, parseVoiceCommand, parseVoiceCommands } from './commands'

// Domingo 29 de noviembre de 2026, 18:00.
const NOW = new Date(2026, 10, 29, 18, 0)

describe('cambiar la app, en cualquier forma', () => {
  it('modo día y noche aunque no empiece con «cambia»', () => {
    expect(parseVoiceCommand('cambia la app a modo día', NOW)).toMatchObject({ kind: 'theme', theme: 'claro' })
    expect(parseVoiceCommand('cámbiale a modo día', NOW)).toMatchObject({ kind: 'theme', theme: 'claro' })
    expect(parseVoiceCommand('ponla en modo oscuro', NOW)).toMatchObject({ kind: 'theme', theme: 'oscuro' })
    expect(parseVoiceCommand('pon la aplicación en modo noche', NOW)).toMatchObject({ kind: 'theme', theme: 'oscuro' })
    expect(parseVoiceCommand('quiero el modo claro', NOW)).toMatchObject({ kind: 'theme', theme: 'claro' })
  })

  it('el color, pero no una tarea que dice un color', () => {
    expect(parseVoiceCommand('cámbiale el color a verde', NOW)).toMatchObject({ kind: 'palette', palette: 'jade' })
    expect(parseVoiceCommand('cambia a blanco y negro', NOW)).toMatchObject({ kind: 'palette', palette: 'onix' })
    expect(parseVoiceCommand('el sábado pinto la pared de azul', NOW)).toMatchObject({ kind: 'capture' })
  })

  it('si habla de la app y no se entiende, pregunta en vez de anotar', () => {
    expect(parseVoiceCommand('cámbiale la pantalla', NOW).kind).toBe('clarify')
  })
})

describe('editar tareas sin IA', () => {
  it('mover a otro día u hora', () => {
    expect(parseVoiceCommand('mueve el dentista al viernes a las 5', NOW)).toMatchObject({
      kind: 'move',
      query: 'dentista',
      dateISO: '2026-12-04',
      timeMin: 17 * 60,
    })
    expect(parseVoiceCommand('pasa la junta para mañana', NOW)).toMatchObject({ kind: 'move', query: 'junta', dateISO: '2026-11-30', timeMin: null })
    expect(parseVoiceCommand('reprograma el examen al lunes', NOW)).toMatchObject({ kind: 'move', query: 'examen' })
    expect(parseVoiceCommand('cambia el gym a las 7', NOW)).toMatchObject({ kind: 'move', query: 'gym' })
  })

  it('«muévela» habla de la última tarea', () => {
    expect(parseVoiceCommand('muévela al jueves', NOW)).toMatchObject({ kind: 'move', query: '', dateISO: '2026-12-03' })
  })

  it('posponer', () => {
    expect(parseVoiceCommand('pospón el examen una hora', NOW)).toMatchObject({ kind: 'postpone', query: 'examen', minutes: 60 })
    expect(parseVoiceCommand('recórrela media hora', NOW)).toMatchObject({ kind: 'postpone', query: '', minutes: 30 })
  })

  it('recordatorios', () => {
    expect(parseVoiceCommand('recuérdame el dentista 30 minutos antes', NOW)).toMatchObject({ kind: 'reminder', query: 'dentista', minutes: 30 })
    expect(parseVoiceCommand('cambia el recordatorio del examen a 10 minutos', NOW)).toMatchObject({
      kind: 'reminder',
      query: 'examen',
      minutes: 10,
    })
    // Sin "antes" ni "recordatorio" es algo nuevo que anotar.
    expect(parseVoiceCommand('recuérdame comprar pan', NOW)).toMatchObject({ kind: 'capture' })
  })

  it('cambiar el nombre', () => {
    expect(parseVoiceCommand('cambia el nombre del examen a examen final de cálculo', NOW)).toMatchObject({
      kind: 'rename',
      query: 'examen',
      title: 'Examen final de cálculo',
    })
  })

  it('duraciones dichas', () => {
    expect(parseDurationWords('una hora')?.minutes).toBe(60)
    expect(parseDurationWords('hora y media')?.minutes).toBe(90)
    expect(parseDurationWords('dos horas y media')?.minutes).toBe(150)
    expect(parseDurationWords('15 minutos')?.minutes).toBe(15)
  })
})

describe('varios pedidos en una frase', () => {
  it('parte los pedidos que empiezan con su verbo', () => {
    expect(parseVoiceCommands('cambia a modo día y muéstrame mi semana', NOW).map((intent) => intent.kind)).toEqual(['theme', 'navigate'])
    expect(parseVoiceCommands('marca como hecho el reporte y luego abre pendientes', NOW).map((intent) => intent.kind)).toEqual([
      'complete',
      'navigate',
    ])
  })

  it('una captura con «y» sigue siendo una sola', () => {
    expect(parseVoiceCommands('el viernes entrego el reporte y el martes voy al dentista', NOW)).toEqual([
      { kind: 'capture', text: 'el viernes entrego el reporte y el martes voy al dentista' },
    ])
  })

  it('borrados seguidos se suman, y «borra todo» repite el anterior', () => {
    expect(parseVoiceCommands('borra toda la semana y borra todos los pendientes', NOW)).toEqual([{ kind: 'clear', week: true, pending: true }])
    expect(parseVoiceCommands('límpiame mi semana y borra todo', NOW)).toEqual([{ kind: 'clear', week: true, pending: false }])
  })
})
