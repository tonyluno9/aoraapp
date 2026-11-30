import { dynamicVoice, planSpeech } from './dinamica'
import { FRASES, findLine, lineAudioPath, pickVariant, plainSpeech, type Frase } from './frases'
import { followAudio, setSpeaking } from './speechLevel'

/**
 * AORA habla (docs/15-voz.md):
 *  1. Frases grabadas con su voz (public/voz/): por su texto (`speak`) o por su id
 *     (`speakLine`). No cuestan ni salen a internet.
 *  2. Lo que cambia y no está grabado: si se parece a una frase grabada, esa; si no, un arranque
 *     grabado y la voz generada por la función `voz` (Pro, modo nube).
 *  3. Si nada de eso se puede, la voz que trae el navegador (speechSynthesis).
 * Mientras suena, publica su volumen (speechLevel.ts) para que el aro se mueva con la voz.
 */

let cachedVoice: SpeechSynthesisVoice | null | undefined

function pickVoice(): SpeechSynthesisVoice | null {
  if (cachedVoice !== undefined && cachedVoice !== null) return cachedVoice
  const voices = window.speechSynthesis.getVoices()
  if (!voices.length) return null
  cachedVoice =
    voices.find((voice) => voice.lang === 'es-MX') ??
    voices.find((voice) => voice.lang.startsWith('es-US')) ??
    voices.find((voice) => voice.lang.startsWith('es')) ??
    null
  return cachedVoice
}

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && ('speechSynthesis' in window || 'Audio' in window)
}

function deviceVoiceAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

// ── Grabaciones ─────────────────────────────────────────────────────────────

let current: HTMLAudioElement | null = null
let stopFollowing: (() => void) | null = null
/** Cada intento de hablar tiene un número; si llega otro, el anterior ya no suena. */
let turn = 0
/** mp3 ya bajados (como blob): la segunda vez suena al instante y sin pedir rangos. */
const blobs = new Map<string, Promise<string>>()

function audioUrl(path: string): Promise<string> {
  let url = blobs.get(path)
  if (!url) {
    url = fetch(path).then(async (response) => {
      if (!response.ok) throw new Error(`voz ${response.status}`)
      return URL.createObjectURL(await response.blob())
    })
    url.catch(() => blobs.delete(path))
    blobs.set(path, url)
  }
  return url
}

let audioContext: AudioContext | null = null

/** Web Audio para medir el volumen; null si no hay o el navegador no lo deja arrancar. */
async function runningContext(): Promise<AudioContext | null> {
  if (typeof window === 'undefined' || !window.AudioContext) return null
  audioContext ??= new window.AudioContext()
  if (audioContext.state === 'suspended') {
    await Promise.race([audioContext.resume().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 150))])
  }
  return (audioContext.state as AudioContextState) === 'running' ? audioContext : null
}

function stopFollow(): void {
  stopFollowing?.()
  stopFollowing = null
}

function stopRecording(): void {
  stopFollow()
  if (current) {
    current.onended = null
    current.onerror = null
    current.pause()
    current = null
  }
  setSpeaking(false)
}

function speakWithDevice(text: string, onDone?: () => void): void {
  if (!deviceVoiceAvailable() || !text) {
    onDone?.()
    return
  }
  const synth = window.speechSynthesis
  synth.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'es-MX'
  const voice = pickVoice()
  if (voice) utterance.voice = voice
  utterance.rate = 1.05
  utterance.onstart = () => {
    setSpeaking(true)
    stopFollowing = followAudio(null)
  }
  const end = () => {
    stopFollow()
    setSpeaking(false)
    onDone?.()
  }
  utterance.onend = end
  utterance.onerror = end
  synth.speak(utterance)
}

/** Toca un audio (blob:). true si terminó; false si falló o el navegador no lo dejó sonar. */
async function playUrl(url: string, mine: number): Promise<boolean> {
  if (mine !== turn) return false
  const audio = new Audio(url)
  current = audio
  const ctx = await runningContext()
  if (mine !== turn) return false
  let analyser: AnalyserNode | null = null
  if (ctx) {
    try {
      analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      ctx.createMediaElementSource(audio).connect(analyser)
      analyser.connect(ctx.destination)
    } catch {
      analyser = null
    }
  }
  return new Promise((resolve) => {
    const finish = (ok: boolean) => {
      stopFollow()
      if (current === audio) {
        current = null
        setSpeaking(false)
      }
      resolve(ok)
    }
    audio.onended = () => finish(true)
    audio.onerror = () => finish(false)
    audio
      .play()
      .then(() => {
        if (current !== audio) return
        setSpeaking(true)
        stopFollowing = followAudio(analyser)
      })
      .catch(() => finish(false))
  })
}

/** Toca una frase grabada (una variante distinta a la última). */
async function playLine(line: Frase, mine: number): Promise<{ ok: boolean; variant: number }> {
  const variant = pickVariant(line)
  try {
    const url = await audioUrl(lineAudioPath(line, variant))
    return { ok: await playUrl(url, mine), variant }
  } catch {
    return { ok: false, variant }
  }
}

/** Como mucho esto se espera la voz del servidor; después habla la del teléfono. */
const DYNAMIC_WAIT_MS = 8000

function withTimeout<T>(promise: Promise<T | null>, ms: number): Promise<T | null> {
  return Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))])
}

function begin(onDone?: () => void): { mine: number; finish: () => void } {
  stopSpeaking()
  const mine = ++turn
  return {
    mine,
    finish: () => {
      if (mine === turn) onDone?.()
    },
  }
}

/**
 * Toca una frase grabada por su id (catálogo src/lib/voice/frases.json). `onDone(ok)`: ok es
 * false si no pudo sonar la grabación (por ejemplo, el navegador pide un toque antes).
 */
export function speakLine(id: string, onDone?: (ok: boolean) => void, options: { deviceFallback?: boolean } = {}): void {
  const line = FRASES.find((frase) => frase.id === id)
  if (!line || typeof window === 'undefined' || !('Audio' in window)) {
    onDone?.(false)
    return
  }
  stopSpeaking()
  const mine = ++turn
  void (async () => {
    const played = await playLine(line, mine)
    if (mine !== turn) return
    if (played.ok || options.deviceFallback === false) onDone?.(played.ok)
    else speakWithDevice(plainSpeech(line.dice[played.variant - 1] ?? ''), () => mine === turn && onDone?.(false))
  })()
}

/** Dice el texto (corta lo que estuviera diciendo). `onDone` llega al terminar o si falla. */
export function speak(text: string, onDone?: () => void): void {
  if (!text) {
    stopSpeaking()
    onDone?.()
    return
  }
  if (typeof window === 'undefined' || !('Audio' in window)) {
    stopSpeaking()
    speakWithDevice(text, onDone)
    return
  }
  const line = findLine(text)
  const plan = line ? null : planSpeech(text)
  const id = line?.id ?? plan?.line
  if (id) {
    speakLine(id, () => onDone?.())
    return
  }
  if (!plan) return

  const { mine, finish } = begin(onDone)
  void (async () => {
    const started = Date.now()
    const dynamic = dynamicVoice(plan.speech, plan.tono)
    if (plan.opener) await playLine(plan.opener, mine)
    if (mine !== turn) return
    const url = await withTimeout(dynamic, Math.max(500, DYNAMIC_WAIT_MS - (Date.now() - started)))
    if (mine !== turn) return
    if (url && (await playUrl(url, mine))) {
      finish()
      return
    }
    if (mine !== turn) return
    speakWithDevice(plainSpeech(plan.speech), finish)
  })()
}

/** Baja de antemano las grabaciones de estas frases (por id) para que suenen sin espera. */
export function preloadLines(ids: string[]): void {
  for (const id of ids) {
    const line = FRASES.find((frase) => frase.id === id)
    if (line) line.dice.forEach((_, i) => void audioUrl(lineAudioPath(line, i + 1)).catch(() => undefined))
  }
}

export function stopSpeaking(): void {
  turn++
  stopRecording()
  if (deviceVoiceAvailable()) window.speechSynthesis.cancel()
}
