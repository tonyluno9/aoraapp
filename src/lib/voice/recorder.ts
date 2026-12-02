/**
 * Los últimos segundos del micrófono (docs/15-voz.md §8). Mientras Aura escucha, se guarda el
 * audio de los últimos 25 s en memoria (nunca en disco ni en el servidor). Cuando terminas un
 * pedido, se toma ese pedazo (desde un poco antes de que empezaras a hablar) para que Whisper lo
 * transcriba mejor que el navegador. Así no se pierde el principio de la frase.
 */

const KEEP_MS = 25_000
const TARGET_RATE = 16_000

interface Chunk {
  /** Cuándo terminó este pedazo (ms, Date.now()). */
  end: number
  data: Float32Array
}

let chunks: Chunk[] = []
let sampleRate = 48_000

/** Engancha la grabadora al micrófono abierto. Devuelve cómo soltarla. */
export function attachRecorder(context: AudioContext, source: MediaStreamAudioSourceNode): () => void {
  sampleRate = context.sampleRate
  chunks = []
  // ScriptProcessor: viejo pero funciona en Chrome, Safari y Firefox sin archivos aparte.
  const processor = context.createScriptProcessor(4096, 1, 1)
  const mute = context.createGain()
  mute.gain.value = 0
  processor.onaudioprocess = (event) => {
    const input = event.inputBuffer.getChannelData(0)
    const now = Date.now()
    chunks.push({ end: now, data: new Float32Array(input) })
    while (chunks.length && chunks[0].end < now - KEEP_MS) chunks.shift()
  }
  source.connect(processor)
  // Debe ir conectado a la salida para que corra; con volumen cero no se oye nada.
  processor.connect(mute)
  mute.connect(context.destination)
  return () => {
    processor.onaudioprocess = null
    try {
      source.disconnect(processor)
      processor.disconnect()
      mute.disconnect()
    } catch {
      // Ya estaba suelto.
    }
    chunks = []
  }
}

/** ¿Hay audio guardado? (si el micrófono no se abrió por aquí, no). */
export function recorderReady(): boolean {
  return chunks.length > 0
}

/** El audio entre `from` y `to` (ms), a 16 kHz mono, o null si no hay suficiente. */
export function audioBetween(from: number, to: number = Date.now()): Float32Array | null {
  const chunkMs = (4096 / sampleRate) * 1000
  const picked = chunks.filter((chunk) => chunk.end >= from && chunk.end - chunkMs <= to)
  if (!picked.length) return null
  const total = picked.reduce((sum, chunk) => sum + chunk.data.length, 0)
  const joined = new Float32Array(total)
  let offset = 0
  for (const chunk of picked) {
    joined.set(chunk.data, offset)
    offset += chunk.data.length
  }
  const audio = downsample(joined, sampleRate, TARGET_RATE)
  // Menos de medio segundo no vale la pena mandarlo.
  return audio.length >= TARGET_RATE / 2 ? audio : null
}

/** Promedia para bajar de 48 kHz (o 44.1) a 16 kHz. */
export function downsample(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input
  const ratio = from / to
  const length = Math.floor(input.length / ratio)
  const output = new Float32Array(length)
  for (let index = 0; index < length; index += 1) {
    const start = Math.floor(index * ratio)
    const end = Math.min(input.length, Math.floor((index + 1) * ratio))
    let sum = 0
    for (let at = start; at < end; at += 1) sum += input[at]
    output[index] = sum / Math.max(1, end - start)
  }
  return output
}

/** WAV de 16 bits, mono, en base64 (lo que recibe la función `escuchar`). */
export function wavBase64(samples: Float32Array, rate = TARGET_RATE): string {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const text = (at: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(at + index, value.charCodeAt(index))
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (let index = 0; index < samples.length; index += 1) {
    const value = Math.max(-1, Math.min(1, samples[index]))
    view.setInt16(44 + index * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true)
  }
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(binary)
}
