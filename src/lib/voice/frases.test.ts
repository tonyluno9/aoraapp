import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseVoiceCommand } from './commands'
import { FRASES, findLine, lineAudioPath, normalizeLine, pickVariant, plainSpeech } from './frases'

// Domingo 29 de noviembre de 2026, 18:00.
const NOW = new Date(2026, 10, 29, 18, 0)
const PUBLIC = join(__dirname, '..', '..', '..', 'public')

describe('catálogo de frases de la voz', () => {
  it('cada frase tiene id único y al menos una forma de decirse', () => {
    const ids = FRASES.map((frase) => frase.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const frase of FRASES) expect(frase.dice.length, frase.id).toBeGreaterThan(0)
  })

  it('cada variante tiene su grabación en public/voz', () => {
    const index = JSON.parse(readFileSync(join(PUBLIC, 'voz', 'indice.json'), 'utf8')) as Record<string, string>
    for (const frase of FRASES) {
      frase.dice.forEach((_, i) => {
        const file = `${frase.id}-${i + 1}.mp3`
        expect(index[file], file).toBeDefined()
        expect(existsSync(join(PUBLIC, 'voz', file)), file).toBe(true)
      })
    }
  })

  it('lo que contesta el asistente sin datos variables está grabado', () => {
    const commands = [
      'muéstrame mi semana',
      'abre pendientes',
      'abre mis ajustes',
      'muéstrame mañana',
      'abre el viernes',
      'pon el modo oscuro',
      'cambia a modo día',
      'cambia la aplicación a tono rosa',
      'pon el color verde',
    ]
    for (const command of commands) {
      const intent = parseVoiceCommand(command, NOW)
      expect('say' in intent, command).toBe(true)
      if ('say' in intent) expect(findLine(intent.say), `${command} → ${intent.say}`).not.toBeNull()
    }
    for (const text of ['Va, aquí sigo', 'Dejé de escuchar', 'No hay nada que deshacer', 'Regresé la tarea', 'Le pregunto a tu semana']) {
      expect(findLine(text), text).not.toBeNull()
    }
  })

  it('encuentra la frase sin importar acentos ni puntuación', () => {
    expect(normalizeLine('¡Listo, modo día!')).toBe('listo modo dia')
    expect(findLine('listo modo dia')?.id).toBe('tema-dia')
    expect(findLine('Borré «el dentista»')).toBeNull()
  })

  it('no repite la misma variante dos veces seguidas', () => {
    const frase = FRASES.find((item) => item.dice.length > 1)!
    const first = pickVariant(frase, () => 0)
    const second = pickVariant(frase, () => 0)
    expect(second).not.toBe(first)
  })

  it('arma la ruta con la base de la app', () => {
    const frase = findLine('Aquí está tu semana')!
    expect(lineAudioPath(frase, 1, '/aoraapp/')).toBe('/aoraapp/voz/ir-semana-1.mp3')
    expect(lineAudioPath(frase, 2, '/')).toBe('/voz/ir-semana-2.mp3')
  })

  it('quita gestos y pausas para la voz del navegador', () => {
    expect(plainSpeech('(chuckle) Okey, <#0.15#> aquí sigo.')).toBe('Okey, aquí sigo.')
  })
})
