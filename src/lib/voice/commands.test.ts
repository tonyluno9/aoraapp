import { describe, expect, it } from 'vitest'
import { captureText, extractWake, isAgendaOrder, parseVoiceCommand, parseVoiceCommands, throughAura } from './commands'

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
    expect(parseVoiceCommand('borra todo', NOW)).toEqual({ kind: 'clear', week: true, pending: true, all: true })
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

  it('contesta sin IA las preguntas que sabe', () => {
    expect(parseVoiceCommand('¿me cabe el cine el jueves?', NOW)).toMatchObject({ kind: 'answer', topic: 'cabe' })
    expect(parseVoiceCommand('qué tengo mañana', NOW)).toMatchObject({ kind: 'answer', topic: 'dia', dateISO: '2026-11-30' })
    expect(parseVoiceCommand('¿estoy bien?', NOW)).toMatchObject({ kind: 'answer', topic: 'estado' })
    expect(parseVoiceCommand('¿qué pasa si me saturo?', NOW)).toMatchObject({ kind: 'answer', topic: 'sobrecarga' })
    expect(parseVoiceCommand('qué sigue', NOW)).toMatchObject({ kind: 'answer', topic: 'siguiente' })
    expect(parseVoiceCommand('¿cuánto tiempo libre tengo hoy?', NOW)).toMatchObject({ kind: 'answer', topic: 'libre' })
    expect(parseVoiceCommand('¿qué puedes hacer?', NOW)).toMatchObject({ kind: 'answer', topic: 'ayuda' })
    expect(parseVoiceCommand('¿cómo me concentro mejor?', NOW)).toMatchObject({ kind: 'ai', fallback: { kind: 'answer', topic: 'consejo-enfoque' } })
  })

  it('lo que no es de su trabajo va a Haiku; sin IA, lo dice ella', () => {
    expect(parseVoiceCommand('dame una receta para hacer huevos', NOW)).toMatchObject({ kind: 'ai', fallback: { kind: 'offtopic' } })
    expect(parseVoiceCommand('¿quién ganó el partido?', NOW)).toMatchObject({ kind: 'ai', fallback: { kind: 'offtopic' } })
    expect(parseVoiceCommand('cuéntame un chiste', NOW)).toMatchObject({ kind: 'ai', fallback: { kind: 'offtopic' } })
  })

  it('las demás preguntas de productividad van a Haiku', () => {
    expect(parseVoiceCommand('¿cómo organizo mejor mi semana de exámenes?', NOW)).toMatchObject({ kind: 'ai', fallback: { kind: 'unknown' } })
  })

  it('lo que suena a pendiente se anota sin preguntar, sin la frase de mando', () => {
    const cases: Array<[string, string]> = [
      ['recuérdame que tengo que hacer el inventario de Nova', 'Hacer el inventario de Nova'],
      ['tengo que hacer el inventario de Nova', 'Hacer el inventario de Nova'],
      ['hay que limpiar el cuarto', 'Limpiar el cuarto'],
      ['pon una tarea para el viernes', 'El viernes'],
      ['apunta que el lunes pago la renta', 'El lunes pago la renta'],
      ['no se me olvide pagar la luz', 'Pagar la luz'],
      ['tengo cita con el doctor el jueves', 'Tengo cita con el doctor el jueves'],
      // El enlace al nombre tampoco es parte del título.
      ['agrega una tarea que sea checar stand clickers', 'Checar stand clickers'],
      ['agrégame una tarea que se llame comprar pan', 'Comprar pan'],
      ['pon un recordatorio que diga pagar la luz', 'Pagar la luz'],
      ['crea una tarea llamada revisar correo', 'Revisar correo'],
      ['agrega una tarea con el nombre de llamar a Ana', 'Llamar a Ana'],
    ]
    for (const [said, task] of cases) expect(parseVoiceCommand(said, NOW)).toEqual({ kind: 'capture', text: task })
    expect(parseVoiceCommand('llamar a mamá', NOW)).toEqual({ kind: 'capture', text: 'llamar a mamá' })
  })

  it('"agrega a pendientes que…" se anota, no abre la pantalla de pendientes', () => {
    for (const said of ['agrega a pendientes que tengo que automatizar el envío de etiquetas', 'pon en mis pendientes llamar al contador', 'anota en mi lista comprar cinta']) {
      expect(parseVoiceCommand(said, NOW)).toEqual({ kind: 'capture', text: said })
    }
    expect(captureText('agrega a pendientes que tengo que automatizar el envío de etiquetas')).toBe('Automatizar el envío de etiquetas')
    expect(parseVoiceCommand('muéstrame mis pendientes', NOW)).toMatchObject({ kind: 'navigate', to: '/pendientes' })
  })

  it('lo que no se entiende ni parece tarea lo decide Haiku (sin IA, se anota)', () => {
    expect(parseVoiceCommand('inventario de Nova', NOW)).toMatchObject({ kind: 'ai', fallback: { kind: 'capture' } })
    expect(parseVoiceCommand('estoy muy cansado', NOW)).toMatchObject({ kind: 'ai', fallback: { kind: 'answer', topic: 'consejo-descanso' } })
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

describe('preguntas por una parte del día', () => {
  it('"mi mañana" es la mañana de hoy; "mañana en la tarde", la tarde de mañana', () => {
    expect(parseVoiceCommand('¿cómo está mi mañana?', NOW)).toMatchObject({ kind: 'answer', topic: 'dia', dateISO: '2026-11-29', part: 'manana' })
    expect(parseVoiceCommand('¿cómo está mi tarde?', NOW)).toMatchObject({ kind: 'answer', topic: 'dia', dateISO: '2026-11-29', part: 'tarde' })
    expect(parseVoiceCommand('qué tal la noche', NOW)).toMatchObject({ kind: 'answer', topic: 'dia', part: 'noche' })
    expect(parseVoiceCommand('¿qué tengo mañana en la tarde?', NOW)).toMatchObject({ kind: 'answer', topic: 'dia', dateISO: '2026-11-30', part: 'tarde' })
    expect(parseVoiceCommand('¿cómo está mi día?', NOW)).not.toHaveProperty('part')
  })
})

describe('extractWake con horas', () => {
  it('"a las 10:00" no descuadra lo que sigue después de «Aura»', () => {
    const { rest } = extractWake('Aura, mueve todo lo del martes a hoy porque me levanto a las 10:00 de la mañana')
    expect(rest).toBe('mueve todo lo del martes a hoy porque me levanto a las 10:00 de la mañana')
    expect(extractWake('Oye Aura, modo día').rest).toBe('modo día')
  })
})

describe('mover con parte del día o después de algo', () => {
  it('"pon el inventario el jueves en la tarde después del entrenamiento" busca hueco, no las 16:00 fijas', () => {
    expect(parseVoiceCommand('pon el inventario el jueves en la tarde después del entrenamiento', NOW)).toMatchObject({
      kind: 'move',
      query: 'inventario',
      timeMin: null,
      part: 'tarde',
      after: 'entrenamiento',
    })
    // Con hora dicha, la hora manda.
    expect(parseVoiceCommand('pon el inventario el jueves a las 7 de la tarde', NOW)).toMatchObject({ kind: 'move', timeMin: 19 * 60 })
    // "Pon una tarea…" es algo nuevo.
    expect(parseVoiceCommand('pon una tarea para el viernes', NOW).kind).toBe('capture')
  })
})

describe('lo que la gente dice a diario (pruebas con personas)', () => {
  it('cancelar, cambiar de hora o día, y borrar solo un día', () => {
    expect(parseVoiceCommand('cancela la cita del doctor', NOW)).toEqual({ kind: 'remove', query: 'cita del doctor' })
    expect(parseVoiceCommand('ya no voy a ir al gimnasio', NOW)).toEqual({ kind: 'remove', query: 'gimnasio' })
    expect(parseVoiceCommand('el gimnasio ya no, mejor el viernes', NOW)).toMatchObject({ kind: 'move', query: 'gimnasio' })
    expect(parseVoiceCommand('la junta ahora es a las 11', NOW)).toMatchObject({ kind: 'move', query: 'junta', timeMin: 660 })
    // "Borra todo lo de hoy" ya no borra la semana y los pendientes.
    expect(parseVoiceCommand('borra todo lo de hoy', NOW)).toEqual({ kind: 'clear', week: false, pending: false, dateISO: '2026-11-29' })
    expect(parseVoiceCommand('recórreme todo una hora', NOW)).toEqual({ kind: 'shift', minutes: 60, dateISO: '2026-11-29' })
  })

  it('preguntas, días libres, voz, cortesía y el mes', () => {
    expect(parseVoiceCommand('¿tengo algo el sábado?', NOW)).toMatchObject({ kind: 'answer', topic: 'dia' })
    expect(parseVoiceCommand('¿cuándo es el examen de física?', NOW)).toMatchObject({ kind: 'answer', topic: 'cuando' })
    expect(parseVoiceCommand('¿qué hago primero?', NOW)).toMatchObject({ kind: 'answer', topic: 'siguiente' })
    expect(parseVoiceCommand('qué día es hoy', NOW)).toMatchObject({ kind: 'answer', topic: 'fecha' })
    expect(parseVoiceCommand('no me pongas nada el domingo', NOW)).toMatchObject({ kind: 'day-change', updates: [{ kind: 'bloqueo-dia' }] })
    expect(parseVoiceCommand('apaga la voz', NOW)).toEqual({ kind: 'voice-replies', on: false })
    expect(parseVoiceCommand('gracias Aura', NOW).kind).toBe('say')
    expect(parseVoiceCommand('muéstrame el mes', NOW)).toMatchObject({ kind: 'navigate', to: '/semana?vista=mes' })
    expect(parseVoiceCommand('mejor no', NOW)).toEqual({ kind: 'cancel' })
  })
})

describe('una orden nunca se anota como tarea', () => {
  it('lo que las reglas no entienden de una orden lo decide Haiku; sin IA, "no entendí"', () => {
    for (const phrase of [
      'acomoda todo mi día que ya se me hizo tarde',
      'organízame la tarde para que me dé tiempo de todo',
      'mueve lo que tengo que hacer hoy para la noche',
      'arréglame el día que ya es tarde',
      'reacomódame todo porque llegué tarde',
    ]) {
      expect(parseVoiceCommand(phrase, NOW), phrase).toMatchObject({ kind: 'ai', fallback: { kind: 'unknown' } })
    }
  })

  it('las tareas de siempre se siguen anotando sin IA', () => {
    for (const phrase of ['dentista el viernes a las 5', 'organizar el cuarto el sábado', 'tengo que pagar la luz', 'recuérdame llamar a mamá']) {
      expect(parseVoiceCommand(phrase, NOW).kind, phrase).toBe('capture')
    }
  })

  it('la hoja de captura reconoce las órdenes (imperativo sí, infinitivo no)', () => {
    expect(isAgendaOrder('Acomoda todo mi día, ya se me hizo tarde')).toBe(true)
    expect(isAgendaOrder('Oye, muévemelo para mañana')).toBe(true)
    expect(isAgendaOrder('pasa todas las del lunes al martes')).toBe(true)
    expect(isAgendaOrder('organizar el cuarto el sábado')).toBe(false)
    expect(isAgendaOrder('pasar por las tortillas')).toBe(false)
    expect(isAgendaOrder('pasa por las tortillas')).toBe(false)
    expect(isAgendaOrder('examen de cálculo el jueves')).toBe(false)
  })
})

describe('Aura funciona con Haiku: todo lo que hay que entender pasa por él', () => {
  const review = (said: string, ai = true) => throughAura(parseVoiceCommands(said, NOW), said, ai)

  it('mover, borrar, renombrar o acomodar pasa por Haiku, con lo de las reglas de respaldo', () => {
    for (const said of ['mueve el gimnasio al jueves a las 6', 'borra comprar pan', 'acomoda mi día', 'renombra junta a junta con Ana']) {
      const [intent] = review(said)
      expect(intent, said).toMatchObject({ kind: 'ai', text: said })
      expect(intent.kind === 'ai' && intent.fallbacks?.length, said).toBeTruthy()
    }
  })

  it('sin IA se hace lo de las reglas tal cual', () => {
    expect(review('mueve el gimnasio al jueves a las 6', false)).toEqual(parseVoiceCommands('mueve el gimnasio al jueves a las 6', NOW))
  })

  it('lo instantáneo no espera a Haiku: pantallas, colores, deshacer, cancelar y el gimnasio', () => {
    for (const said of ['abre mi semana', 'modo noche', 'deshaz', 'cancela', 'quiero empezar a ir al gimnasio']) {
      expect(review(said)[0]?.kind, said).not.toBe('ai')
    }
  })

  it('un mensaje con varias cosas no se lo queda un preset', () => {
    const said = 'voy a la escuela entre semana de 8 a 12, necesito estudiar mate mañana, lavar ropa y quiero ir al gym'
    expect(review(said)).toEqual([expect.objectContaining({ kind: 'ai', text: said })])
  })

  it('anotar, recordar y preguntar también van a Haiku, con las reglas de respaldo', () => {
    for (const said of ['agrega una tarea que sea checar stand clickers', 'recuérdame pagar la luz mañana a las 9', '¿qué tengo mañana?', 'tengo que llamar a Ana']) {
      const [intent] = review(said)
      expect(intent, said).toMatchObject({ kind: 'ai', text: said })
      expect(intent.kind === 'ai' && intent.fallbacks?.length, said).toBeTruthy()
    }
  })
})
