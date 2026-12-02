import { callFunction } from '../cloud/functions'
import { CLOUD_ENABLED } from '../cloud/mode'
import { audioBetween, recorderReady, wavBase64 } from './recorder'

/**
 * Whisper en la nube (función `escuchar`, docs/15-voz.md §8). El navegador sigue oyendo "Aura"
 * y mostrando lo que entiende; al terminar el pedido, se transcribe ese pedazo de audio con
 * Whisper, que entiende mucho mejor el español. Si no está configurado, se acabó la cuota o
 * tarda, se usa lo del navegador: nunca se queda sin contestar.
 */

let disabled = !CLOUD_ENABLED

/** ¿Vale la pena intentarlo? (hay audio y no se apagó por falta de configuración). */
export function cloudListening(): boolean {
  return !disabled && recorderReady()
}

/** "Aura, mueve…" → "mueve…": el nombre ya se usó para despertarla. */
export function withoutWake(text: string): string {
  return text.replace(/^\s*(?:(?:oye|hey|ey)[,\s]+)?(?:aura|aora|laura|áura)\b[,.!¡¿?\s]*/i, '').trim()
}

/**
 * Transcribe lo que dijiste desde `from` (ms). Devuelve el texto o null si no se pudo; en
 * menos de `timeoutMs` (si tarda más, la app sigue con lo del navegador).
 */
export async function transcribe(from: number, to: number = Date.now(), timeoutMs = 3500): Promise<string | null> {
  if (!cloudListening()) return null
  const samples = audioBetween(from, to)
  if (!samples) return null
  const response = await callFunction<{ ok: true; text: string }>('escuchar', {
    body: { audio: wavBase64(samples) },
    timeoutMs,
  })
  if (response.ok) {
    const text = withoutWake(response.text)
    return text || null
  }
  // Sin configurar o en modo local: no se vuelve a intentar en esta sesión.
  if (response.error === 'not_configured' || response.error === 'local_mode' || response.error === 'unauthenticated') disabled = true
  return null
}

/**
 * Qué texto usar: el de Whisper si dijo algo con sentido; si no, el del navegador. Whisper a
 * veces "alucina" frases de relleno con audio vacío ("Gracias por ver"): esas se descartan.
 */
export function bestTranscript(browser: string, cloud: string | null): string {
  if (!cloud) return browser
  const clean = cloud.replace(/[.¡!¿?]+$/g, '').trim()
  if (!clean || /^(?:gracias(?: por ver)?|subt[ií]tulos.*|amara\.org.*|\.+)$/i.test(clean)) return browser
  return clean
}
