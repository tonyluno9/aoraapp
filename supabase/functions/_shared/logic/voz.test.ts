import { describe, expect, it } from 'vitest'
import { cleanVozText, readWavespeed, styleFor, wavespeedBody } from './voz'

describe('voz: limpieza del texto', () => {
  it('quita comillas, junta espacios y deja los gestos permitidos', () => {
    expect(cleanVozText('(Chuckle)  ¡Listo!   Borré «el dentista».')).toBe('(chuckle) ¡Listo! Borré el dentista.')
  })

  it('un paréntesis que no es gesto se dice como texto', () => {
    expect(cleanVozText('Comprar pan (integral)')).toBe('Comprar pan integral')
  })

  it('las pausas quedan entre 0.05 y 1 segundo', () => {
    expect(cleanVozText('Hola <#0.2#> ya')).toBe('Hola <#0.2#> ya')
    expect(cleanVozText('Hola <#30#> ya')).toBe('Hola <#1.0#> ya')
  })
})

describe('voz: tonos y cuerpo de la llamada', () => {
  it('cada tono da emoción y velocidad', () => {
    expect(styleFor('alegre')).toEqual({ emotion: 'happy', speed: 1.05 })
    expect(styleFor('calmado').emotion).toBe('neutral')
    expect(styleFor('sorpresa').emotion).toBe('surprised')
  })

  it('pide español, mp3 y modo síncrono', () => {
    const body = wavespeedBody('Hola', 'calido', 'Spanish_Kind-heartedGirl')
    expect(body).toMatchObject({ voice_id: 'Spanish_Kind-heartedGirl', language_boost: 'Spanish', format: 'mp3', enable_sync_mode: true })
  })
})

describe('voz: respuesta de Wavespeed', () => {
  it('terminada con audio', () => {
    expect(readWavespeed({ data: { status: 'completed', outputs: ['https://x/a.mp3'] } })).toEqual({ kind: 'done', url: 'https://x/a.mp3' })
  })

  it('en cola: hay que consultar', () => {
    expect(readWavespeed({ code: 200, data: { id: 'abc', status: 'processing' } })).toEqual({ kind: 'pending', id: 'abc' })
  })

  it('falló o vino vacía', () => {
    expect(readWavespeed({ data: { status: 'failed', error: 'x' } })).toEqual({ kind: 'failed', reason: 'x' })
    expect(readWavespeed({ data: { status: 'completed', outputs: [] } }).kind).toBe('failed')
    expect(readWavespeed(null).kind).toBe('failed')
  })
})
