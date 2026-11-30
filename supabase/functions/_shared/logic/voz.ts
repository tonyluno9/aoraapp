/**
 * Lógica pura de la voz de AORA (docs/15-voz.md): tonos, limpieza del texto y lectura de la
 * respuesta de Wavespeed. Sin APIs de Deno: se prueba con Vitest.
 */

export const VOZ_TONOS = ['alegre', 'calido', 'neutral', 'calmado', 'sorpresa'] as const
export type VozTono = (typeof VOZ_TONOS)[number]

/** Texto máximo por frase: una respuesta corta, no un audiolibro. */
export const VOZ_MAX_CHARS = 240

/** La voz elegida (chica 2) y el modelo; se pueden cambiar con VOZ_ID y VOZ_MODELO. */
export const VOZ_DEFAULT_ID = 'Spanish_Kind-heartedGirl'
export const VOZ_DEFAULT_MODEL = 'minimax/speech-2.8-hd'

/** US$ por carácter de MiniMax Speech 2.8 HD en Wavespeed (para registro). */
export const VOZ_PRICE_PER_CHAR = 0.0001

const STYLE: Record<VozTono, { emotion: string; speed: number }> = {
  alegre: { emotion: 'happy', speed: 1.05 },
  calido: { emotion: 'happy', speed: 1.0 },
  neutral: { emotion: 'neutral', speed: 1.03 },
  calmado: { emotion: 'neutral', speed: 0.95 },
  sorpresa: { emotion: 'surprised', speed: 1.05 },
}

export function styleFor(tono: VozTono): { emotion: string; speed: number } {
  return STYLE[tono]
}

const GESTOS = new Set(['laughs', 'chuckle', 'inhale', 'exhale', 'breath', 'sighs'])

/**
 * Deja el texto listo para MiniMax: espacios normales, pausas de hasta 1 s y solo los gestos
 * permitidos (un "(algo)" que no lo sea se dice como texto, sin paréntesis).
 */
export function cleanVozText(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[«»“”"]/g, '')
    .replace(/<#\s*([\d.]+)\s*#>/g, (_, seconds: string) => {
      const value = Math.min(1, Math.max(0.05, Number(seconds) || 0.2))
      return `<#${value.toFixed(2).replace(/0$/, '')}#>`
    })
    .replace(/\(([^()]{1,24})\)/g, (match, word: string) => (GESTOS.has(word.trim().toLowerCase()) ? `(${word.trim().toLowerCase()})` : word))
    .replace(/\s+/g, ' ')
    .trim()
}

/** Cuerpo para POST https://api.wavespeed.ai/api/v3/<modelo>. */
export function wavespeedBody(text: string, tono: VozTono, voiceId: string) {
  const { emotion, speed } = styleFor(tono)
  return {
    text,
    voice_id: voiceId,
    emotion,
    speed,
    language_boost: 'Spanish',
    format: 'mp3',
    sample_rate: 32000,
    bitrate: 128000,
    channel: '1',
    enable_sync_mode: true,
  }
}

export type WavespeedState =
  | { kind: 'done'; url: string }
  | { kind: 'pending'; id: string }
  | { kind: 'failed'; reason: string }

/** Lee la respuesta de envío o de consulta de Wavespeed (con o sin `data`). */
export function readWavespeed(payload: unknown): WavespeedState {
  const root = (payload ?? {}) as { data?: unknown }
  const data = (root.data ?? root) as { id?: string; status?: string; outputs?: unknown[]; error?: string }
  if (data.status === 'completed') {
    const url = Array.isArray(data.outputs) ? data.outputs.find((item): item is string => typeof item === 'string') : undefined
    return url ? { kind: 'done', url } : { kind: 'failed', reason: 'sin audio' }
  }
  if (data.status && ['failed', 'cancelled', 'timeout', 'deleted'].includes(data.status)) {
    return { kind: 'failed', reason: data.error || data.status }
  }
  if (data.id) return { kind: 'pending', id: data.id }
  return { kind: 'failed', reason: 'respuesta inesperada' }
}

/** Clave de la caché compartida: sha256 en hex de "voz|modelo|tono|texto" (texto ya limpio). */
export async function vozCacheKey(text: string, tono: VozTono, voiceId: string, model: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${voiceId}|${model}|${tono}|${text}`)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
