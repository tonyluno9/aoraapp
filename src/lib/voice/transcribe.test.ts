import { describe, expect, it } from 'vitest'
import { downsample, wavBase64 } from './recorder'
import { bestTranscript, withoutWake } from './transcribe'

describe('escuchar mejor con Whisper', () => {
  it('quita el nombre de Aura del principio', () => {
    expect(withoutWake('Aura, mueve el gimnasio al jueves')).toBe('mueve el gimnasio al jueves')
    expect(withoutWake('Oye Aura recuérdame pagar la luz')).toBe('recuérdame pagar la luz')
    expect(withoutWake('ahora muéstrame ayer')).toBe('ahora muéstrame ayer')
  })

  it('usa a Whisper salvo que no diga nada o "alucine" un relleno', () => {
    expect(bestTranscript('mueve el gimnasio al jueve', 'Mueve el gimnasio al jueves.')).toBe('Mueve el gimnasio al jueves')
    expect(bestTranscript('borra la despensa', null)).toBe('borra la despensa')
    expect(bestTranscript('borra la despensa', 'Gracias por ver.')).toBe('borra la despensa')
  })

  it('baja a 16 kHz y arma un WAV válido', () => {
    const second = new Float32Array(48_000).map((_, index) => Math.sin(index / 10) * 0.5)
    const low = downsample(second, 48_000, 16_000)
    expect(low.length).toBe(16_000)
    const wav = Uint8Array.from(atob(wavBase64(low)), (char) => char.charCodeAt(0))
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF')
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE')
    expect(wav.length).toBe(44 + 16_000 * 2)
  })
})
