import { describe, expect, it } from 'vitest'
import { parseDraftEdit, parseRedirect } from './draftEdits'

// Lunes 30 de noviembre de 2026, 10:00.
const NOW = new Date(2026, 10, 30, 10, 0)
const DRAFTS = [
  { id: 'a', title: 'Preparar la propuesta de trabajo' },
  { id: 'b', title: 'Hacer los pedidos de TikTok' },
  { id: 'c', title: 'Cita con el dentista' },
]
const edit = (text: string) => parseDraftEdit(text, DRAFTS, NOW)

describe('cambios por voz a las tareas propuestas', () => {
  it('confirma o cancela', () => {
    for (const text of ['Listo', 'sí, guárdalas', 'así está bien', 'no, nada', 'perfecto, gracias', 'Guárdalas']) {
      expect(edit(text).kind, text).toBe('confirm')
    }
    expect(edit('cancela').kind).toBe('cancel')
  })

  it('cualquier forma de "sí, guárdalo" guarda', () => {
    for (const text of [
      'Está perfecto, ya guárdala',
      'está perfecto ya guárdalas',
      'sí, así están bien',
      'Va, súbelas',
      'perfecto',
      'sí, me gusta, guárdalas por favor',
      'ok, así déjalo',
      'está bien, gracias',
      'no, ningún cambio',
      'todo bien, agéndalas',
      'sale, así quedan',
      'súper, ya',
    ]) {
      expect(edit(text).kind, text).toBe('confirm')
    }
  })

  it('un cambio con palabras de acuerdo sigue siendo cambio', () => {
    expect(edit('está bien, pero la segunda ponla a las 5').kind).not.toBe('confirm')
    expect(edit('perfecto, quita la de TikTok')).toEqual({ kind: 'remove', ids: ['b'] })
    expect(edit('no las guardes').kind).toBe('cancel')
  })

  it('mueve todas a un día', () => {
    for (const text of ['cambia todas las tareas para el lunes', 'cámbialas al lunes', 'todas para el lunes', 'muévelas al lunes']) {
      const result = edit(text)
      expect(result.kind, text).toBe('move')
      if (result.kind !== 'move') continue
      expect(result.ids).toEqual(['a', 'b', 'c'])
      expect(result.day?.getDay()).toBe(1)
      expect(result.timeMin).toBeNull()
    }
  })

  it('mueve una por su nombre o por su lugar en la lista', () => {
    const dentist = edit('la del dentista a las 5')
    expect(dentist).toMatchObject({ kind: 'move', ids: ['c'], day: null, timeMin: 17 * 60 })
    const tiktok = edit('pasa la de TikTok al martes en la tarde')
    expect(tiktok).toMatchObject({ kind: 'move', ids: ['b'], timeMin: 16 * 60 })
    if (tiktok.kind === 'move') expect(tiktok.day?.getDay()).toBe(2)
    expect(edit('la segunda para mañana')).toMatchObject({ kind: 'move', ids: ['b'] })
    expect(edit('mueve la última al viernes')).toMatchObject({ kind: 'move', ids: ['c'] })
  })

  it('quita, manda a pendientes, cambia duración y nombre', () => {
    expect(edit('quita la de TikTok')).toEqual({ kind: 'remove', ids: ['b'] })
    expect(edit('borra la primera')).toEqual({ kind: 'remove', ids: ['a'] })
    expect(edit('manda la del dentista a pendientes')).toEqual({ kind: 'pending', ids: ['c'] })
    expect(edit('la segunda dura una hora')).toEqual({ kind: 'duration', ids: ['b'], minutes: 60 })
    expect(edit('ponle media hora a la propuesta')).toEqual({ kind: 'duration', ids: ['a'], minutes: 30 })
    expect(edit('cambia el nombre de la de TikTok a Empacar pedidos')).toEqual({ kind: 'rename', id: 'b', title: 'Empacar pedidos' })
  })

  it('lo que no entiende se lo deja a Haiku', () => {
    expect(edit('lo de TikTok hazlo después de la junta con mi jefe').kind).toBe('unknown')
    expect(edit('mejor el gimnasio en vez de eso').kind).toBe('unknown')
  })
})

describe('salir de la revisión para hacer otra cosa', () => {
  it('"no era eso, …" sale y se queda con lo nuevo', () => {
    expect(parseRedirect('No era eso, muéstrame mi semana')).toEqual({ rest: 'muéstrame mi semana' })
    expect(parseRedirect('no, me entendiste mal, quería que movieras todo lo del martes a hoy')).toEqual({
      rest: 'quería que movieras todo lo del martes a hoy',
    })
    expect(parseRedirect('olvídalo')).toEqual({ rest: '' })
    expect(parseRedirect('no me refería a eso')).toEqual({ rest: '' })
  })

  it('un cambio normal no es salirse', () => {
    expect(parseRedirect('quita la de TikTok')).toBeNull()
    expect(parseRedirect('no, mejor la segunda a las 5')).toBeNull()
  })
})

describe('lo que platicas de la tarea va a su descripción', () => {
  const one = [{ id: 'e', title: 'Automatizar el envío de etiquetas' }]
  const single = (text: string) => parseDraftEdit(text, one, NOW)

  it('con una sola tarea, lo que cuentas sin pedir un cambio es la descripción', () => {
    expect(single('tengo que sumarle las etiquetas para que se envíen solas')).toEqual({
      kind: 'notes',
      id: 'e',
      text: 'Tengo que sumarle las etiquetas para que se envíen solas',
    })
    expect(single('en la descripción pon que es con Zapier')).toEqual({ kind: 'notes', id: 'e', text: 'Es con Zapier' })
  })

  it('un cambio, una pregunta o un "listo" no son descripción', () => {
    expect(single('ponla a las 5').kind).toBe('move')
    expect(single('mejor mañana en la tarde').kind).not.toBe('notes')
    expect(single('cuánto tiempo tengo libre hoy').kind).not.toBe('notes')
    expect(single('listo').kind).toBe('confirm')
    expect(single('muéstrame mi semana').kind).not.toBe('notes')
  })

  it('con varias tareas no adivina de cuál es', () => {
    expect(edit('tengo que sumarle las etiquetas para que se envíen solas').kind).toBe('unknown')
  })
})
