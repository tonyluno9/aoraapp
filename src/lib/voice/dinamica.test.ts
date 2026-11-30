import { describe, expect, it } from 'vitest'
import { planSpeech } from './dinamica'
import { confirmationLine } from './confirmar'
import { FRASES } from './frases'

const exists = (id: string | null) => Boolean(id && FRASES.some((frase) => frase.id === id))

describe('confirmación al guardar (frase grabada)', () => {
  const at = new Date(2026, 11, 1, 17, 0).toISOString()
  it('elige la frase según lo que se guardó', () => {
    expect(confirmationLine([{ title: 'dentista', scheduledAt: at }])).toBe('guardado-agendado')
    expect(confirmationLine([{ title: 'pan', scheduledAt: null }])).toBe('guardado-pendiente')
    expect(confirmationLine([{ title: 'a', scheduledAt: at }, { title: 'b', scheduledAt: at }])).toBe('guardado-varias')
    expect(confirmationLine([{ title: 'a', scheduledAt: at }, { title: 'b', scheduledAt: null }])).toBe('guardado-mixto')
    expect(confirmationLine([])).toBe('guardado-varias')
  })

  it('todas existen en el catálogo', () => {
    for (const id of ['guardado-agendado', 'guardado-pendiente', 'guardado-varias', 'guardado-mixto']) expect(exists(id), id).toBe(true)
  })
})

describe('frases que cambian', () => {
  it('lo del asistente usa una frase grabada, sin el título', () => {
    expect(planSpeech('Borré «el dentista»').line).toBe('tarea-borrada')
    expect(planSpeech('No encontré «unicornio»').line).toBe('tarea-no-encontrada')
    expect(planSpeech('Listo, «gimnasio» hecha').line).toBe('tarea-hecha')
    expect(planSpeech('Borré 3 tareas de tu semana. Si fue un error, di Aura, deshaz.').line).toBe('tareas-borradas')
    expect(planSpeech('Regresé 2 tareas').line).toBe('tareas-regresadas')
    for (const text of ['Borré «x»', 'No encontré «x»', 'Listo, «x» hecha', 'Regresé 2 tareas']) expect(exists(planSpeech(text).line), text).toBe(true)
  })

  it('lo que no tiene frase grabada queda para la voz generada (Pro), con arranque', () => {
    const plan = planSpeech('Listo, agendé el dentista mañana a las cinco de la tarde')
    expect(plan.line).toBeNull()
    expect(plan.opener?.id).toBe('arranque-listo')
    expect(plan.speech).toBe('Agendé el dentista mañana a las cinco de la tarde.')
    expect(plan.tono).toBe('alegre')
  })

  it('sin regla: sin arranque y en tono neutral', () => {
    expect(planSpeech('Tienes tres cosas hoy')).toMatchObject({ line: null, opener: null, speech: 'Tienes tres cosas hoy.', tono: 'neutral' })
  })
})
