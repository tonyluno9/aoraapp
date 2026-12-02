import { describe, expect, it } from 'vitest'
import { confirmationQuestion, needsConfirmation } from './confirm'
import { ordersToIntents, parseAppOrder } from './orders'
import { planSpeech } from './dinamica'
import type { Task } from '../types'

const NOW = new Date(2026, 11, 2, 10, 0)
const task = (id: string, title: string): Task => ({
  id, title, category: 'personal', priority: 'media', status: 'programada', durationMin: 60,
  scheduledAt: new Date(2026, 11, 3, 17, 0).toISOString(), deadline: null, locked: false, source: 'voz',
})
const TASKS = [task('a', 'Cita con el dentista'), task('b', 'Comprar despensa')]

describe('Haiku: de sus órdenes a lo que hace la app', () => {
  it('varias órdenes en una frase, lo nuevo al final', () => {
    const intents = ordersToIntents('mueve Cita con el dentista al jueves a las 17:00 ; duración de Cita con el dentista: 60 minutos ; anota: comprar pan mañana', NOW)
    expect(intents.map((intent) => (intent.kind === 'app' ? `app:${intent.order.op}` : intent.kind))).toEqual(['move', 'app:tarea', 'app:anota'])
  })

  it('dirección de un lugar', () => {
    expect(parseAppOrder('dirección de Gimnasio: Smart Fit Insurgentes')).toEqual({ op: 'direccion', place: 'Gimnasio', query: 'Smart Fit Insurgentes' })
  })
})

describe('confirmar antes de los cambios grandes', () => {
  const intents = (text: string) => ordersToIntents(text, NOW)

  it('lo simple se hace al instante', () => {
    expect(needsConfirmation(intents('mueve Cita con el dentista al jueves a las 17:00'))).toBe(false)
    expect(needsConfirmation(intents('borra Comprar despensa'))).toBe(false)
    expect(needsConfirmation(intents('marca Comprar despensa como hecha ; anota: comprar pan'))).toBe(false)
  })

  it('borrar un día, cambiar tus ajustes, borrar varias o muchas cosas a la vez: pregunta', () => {
    expect(needsConfirmation([{ kind: 'clear', week: false, pending: false, dateISO: '2026-12-03' }])).toBe(true)
    expect(needsConfirmation(intents('comidas: Desayuno 08:00, Comida 14:00'))).toBe(true)
    expect(needsConfirmation(intents('sueño: me duermo 23:00'))).toBe(true)
    expect(needsConfirmation(intents('borra la meta leer'))).toBe(true)
    expect(needsConfirmation(intents('borra Comprar despensa ; borra Cita con el dentista'))).toBe(true)
    expect(needsConfirmation(intents('marca Comprar despensa como hecha ; pospón Cita con el dentista 30 minutos ; renombra Comprar despensa a Súper'))).toBe(true)
  })

  it('dice qué va a hacer, con los títulos de tu agenda', () => {
    const question = confirmationQuestion(intents('borra Comprar despensa ; borra Cita con el dentista'), TASKS, NOW)
    expect(question).toBe('Voy a borrar «Comprar despensa» y borrar «Cita con el dentista». ¿Va?')
  })
})

describe('lo que hace Aura se oye con frases grabadas (también en el plan Gratis)', () => {
  it('cada respuesta tiene su grabación', () => {
    const cases: Array<[string, string]> = [
      ['Moví «Cita con el dentista» al jueves a las 17:00', 'tarea-movida'],
      ['Te aviso 30 min antes de «Cita con el dentista»', 'aviso-puesto'],
      ['Ahora se llama «Súper»', 'tarea-renombrada'],
      ['Listo, «Cita con el dentista» ahora dura 1 h.', 'tarea-editada'],
      ['Listo, tus comidas: desayuno a las 08:00.', 'comidas-guardadas'],
      ['Listo, te duermes a las 23:00. Protejo ese tiempo para que duermas.', 'sueno-guardado'],
      ['Pausé tu meta «Leer».', 'meta-pausada'],
      ['Borré tu meta «Leer».', 'meta-borrada'],
      ['Va, no cambié nada.', 'cambios-cancelados'],
      ['Borré «Comprar despensa»', 'tarea-borrada'],
    ]
    for (const [text, line] of cases) expect(planSpeech(text).line, text).toBe(line)
  })
})

describe('cada orden que Haiku puede escribir la entiende la app', () => {
  it('la lista de sus instrucciones (prompts/aura.ts)', () => {
    const cases: Array<[string, string]> = [
      ['mueve Cita con el dentista al jueves a las 17:00', 'move'],
      ['mueve Cita con el dentista al hoy a las 17:00', 'move'],
      ['pospón Cita con el dentista 30 minutos', 'postpone'],
      ['borra Comprar despensa', 'remove'],
      ['marca Comprar despensa como hecha', 'complete'],
      ['renombra Comprar despensa a Súper', 'rename'],
      ['recuérdame Cita con el dentista 30 minutos antes', 'reminder'],
      ['pasa todas las tareas del martes al miércoles', 'move-day'],
      ['acomoda hoy', 'tidy-day'],
      ['hoy me levanto a las 10:00', 'day-change'],
      ['hoy no puedo después de las 18:00', 'day-change'],
      ['el sábado no puedo', 'day-change'],
      ['meta: leer 3 veces por semana 20 minutos', 'goal'],
      ['¿cómo voy con mis metas?', 'goals'],
      ['reorganiza: lo de la escuela en la mañana', 'replan'],
      ['recomiendame una hora para correr los martes y jueves', 'recommend'],
      ['avisame menos', 'nudges'],
      ['no me avises', 'nudges'],
      ['que hiciste', 'navigate'],
      ['abre semana', 'navigate'],
      ['modo noche', 'theme'],
      ['color verde', 'palette'],
      ['deshaz', 'undo'],
    ]
    for (const [order, kind] of cases) {
      const intents = ordersToIntents(order, NOW)
      expect(intents.map((intent) => intent.kind), order).toContain(kind)
    }
  })
})

describe('lo que se le cambia a algo que apenas se va a anotar va en la nota', () => {
  it('"anota: ir al gimnasio… ; duración de ir al gimnasio: 60 minutos" → una sola nota con la duración', () => {
    const intents = ordersToIntents('anota: ir al gimnasio jueves 18:00 ; duración de ir al gimnasio: 60 minutos ; pospón dentista 30 minutos', NOW)
    expect(intents.map((intent) => (intent.kind === 'app' ? `app:${intent.order.op}` : intent.kind))).toEqual(['postpone', 'app:anota'])
    const note = intents.find((intent) => intent.kind === 'app' && intent.order.op === 'anota')
    expect(note?.kind === 'app' && note.order.op === 'anota' && note.order.text).toBe('ir al gimnasio jueves 18:00, dura 60 minutos')
  })

  it('una tarea que ya existe se edita como siempre', () => {
    const intents = ordersToIntents('anota: comprar pan ; duración de Cita con el dentista: 60 minutos', NOW)
    expect(intents.map((intent) => (intent.kind === 'app' ? `app:${intent.order.op}` : intent.kind))).toEqual(['app:tarea', 'app:anota'])
  })
})

describe('"borra todas las tareas" pregunta si también las pasadas', () => {
  it('sin decir cuáles, pregunta; si lo dice, ya no', async () => {
    const { parseVoiceCommand } = await import('./commands')
    expect(parseVoiceCommand('borra absolutamente todas las tareas', NOW)).toMatchObject({ kind: 'clear', all: true })
    expect(parseVoiceCommand('borra todas mis tareas', NOW)).not.toHaveProperty('past')
    expect(parseVoiceCommand('borra todas las tareas, también las pasadas', NOW)).toMatchObject({ future: true, past: true })
    expect(parseVoiceCommand('borra todas las tareas, solo las que vienen', NOW)).toMatchObject({ future: true, past: false })
    expect(needsConfirmation([parseVoiceCommand('borra todas mis tareas', NOW)])).toBe(false)
  })

  it('las pasadas solo se borran si lo pides', async () => {
    const { tasksToClear } = await import('./actions')
    const past = { ...task('p', 'Ayer'), scheduledAt: new Date(2026, 11, 1, 9).toISOString() }
    const future = { ...task('f', 'Mañana'), scheduledAt: new Date(2026, 11, 20, 9).toISOString() }
    const pending = { ...task('n', 'Sin hora'), scheduledAt: null }
    const tasks = [past, future, pending]
    expect(tasksToClear(tasks, NOW, { week: true, pending: true, future: true, past: false }).map((item) => item.id)).toEqual(['f', 'n'])
    expect(tasksToClear(tasks, NOW, { week: true, pending: true, future: true, past: true }).map((item) => item.id)).toEqual(['p', 'f', 'n'])
  })
})

describe('los días que escribe Haiku: el de hoy es hoy', () => {
  // Miércoles 2 de diciembre.
  it('"al miércoles" dicho en miércoles se mueve a hoy; una fecha, a esa fecha', () => {
    const [move] = ordersToIntents('mueve Entregar los llaveros al miércoles a las 14:00', NOW)
    expect(move).toMatchObject({ kind: 'move', dateISO: '2026-12-02', timeMin: 14 * 60 })
    expect(ordersToIntents('mueve Entregar los llaveros al 9 de diciembre a las 14:00', NOW)[0]).toMatchObject({ dateISO: '2026-12-09' })
    expect(ordersToIntents('mueve Entregar los llaveros al 2026-12-09 a las 14:00', NOW)[0]).toMatchObject({ dateISO: '2026-12-09' })
    expect(ordersToIntents('mueve Entregar los llaveros al viernes a las 10:00', NOW)[0]).toMatchObject({ dateISO: '2026-12-04' })
    expect(ordersToIntents('el sábado no puedo', NOW)[0]).toMatchObject({ kind: 'day-change' })
  })
})
