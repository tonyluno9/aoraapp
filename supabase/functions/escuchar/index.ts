/**
 * Edge Function `escuchar` (docs/15-voz.md §8): transcribe lo que dijiste con Whisper en la nube,
 * mucho mejor que el reconocimiento del navegador. El navegador sigue oyendo "Aura" y mostrando
 * lo que entiende al momento; al terminar la frase, la app manda ese pedazo de audio aquí y usa
 * este texto.
 *
 * - POST { audio: base64 (WAV 16 kHz mono), prompt? } con el JWT de la persona → { ok, text }.
 * - Proveedor por secretos: STT_API_KEY (obligatoria), STT_PROVIDER ('groq' por defecto u
 *   'openai'), STT_MODEL opcional. Los dos usan el mismo formato (/audio/transcriptions).
 *   Groq whisper-large-v3-turbo: ~US$0.04 la hora (≈US$0.0001 por frase) y responde en ~0.5 s.
 * - Cuota 'escuchar' por plan (Gratis 300 al día). Si el proveedor falla, se devuelve la unidad.
 * - Sin STT_API_KEY responde not_configured y la app sigue con el reconocimiento del navegador.
 * - El audio no se guarda: va al proveedor y se descarta. No se registra el texto.
 */
import { requireUser } from '../_shared/auth.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { z } from '../_shared/deps.ts'
import { env } from '../_shared/env.ts'
import { HttpError, MESSAGES, handler, readJson } from '../_shared/errors.ts'
import { errorInfo, log } from '../_shared/log.ts'
import { consumeQuota, refundQuota } from '../_shared/quota.ts'

/** ~20 s de WAV 16 kHz mono en base64 (lo más largo de un pedido). */
const MAX_BODY = 1_100_000
const DEADLINE_MS = 8000

const Body = z.object({
  audio: z.string().min(100),
  prompt: z.string().max(400).optional(),
})

const PROVIDERS: Record<string, { url: string; model: string }> = {
  groq: { url: 'https://api.groq.com/openai/v1/audio/transcriptions', model: 'whisper-large-v3-turbo' },
  openai: { url: 'https://api.openai.com/v1/audio/transcriptions', model: 'gpt-4o-mini-transcribe' },
}

/** Palabras de la app para que Whisper no las confunda ("Aura", no "aura" de "aurora"). */
const VOCABULARIO =
  'Aura, AORA, agenda, pendientes, recordatorio, recuérdame, muéstrame, gimnasio, hipertrofia, cascarita, Ajustes, Haiku. Español de México.'

function decodeBase64(data: string): Uint8Array<ArrayBuffer> {
  const clean = data.includes(',') ? data.slice(data.indexOf(',') + 1) : data
  const binary = atob(clean)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
    const auth = await requireUser(req)
    const apiKey = env('STT_API_KEY')
    if (!apiKey) throw new HttpError(503, 'not_configured', 'La transcripción en la nube todavía no está configurada.')
    const provider = PROVIDERS[env('STT_PROVIDER') ?? 'groq'] ?? PROVIDERS.groq
    const model = env('STT_MODEL') ?? provider.model

    const parsed = Body.safeParse(await readJson(req, MAX_BODY))
    if (!parsed.success) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
    let audio: Uint8Array<ArrayBuffer>
    try {
      audio = decodeBase64(parsed.data.audio)
    } catch {
      throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
    }
    if (audio.byteLength < 2000) throw new HttpError(400, 'bad_request', 'El audio es demasiado corto.')

    const quota = await consumeQuota(auth.id, 'escuchar', { req })
    if (!quota.ok) {
      throw new HttpError(429, 'quota_exceeded', 'Por hoy escucho con el reconocimiento del teléfono.', {
        resets_at: quota.resets_at ?? null,
        retry_after_s: quota.retry_after_s ?? null,
      })
    }

    const form = new FormData()
    form.append('file', new Blob([audio], { type: 'audio/wav' }), 'pedido.wav')
    form.append('model', model)
    form.append('language', 'es')
    form.append('response_format', 'json')
    form.append('temperature', '0')
    form.append('prompt', `${VOCABULARIO} ${parsed.data.prompt ?? ''}`.trim().slice(0, 600))

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), DEADLINE_MS)
    const started = Date.now()
    try {
      const response = await fetch(provider.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: controller.signal,
      })
      const payload = (await response.json().catch(() => null)) as { text?: unknown } | null
      if (!response.ok || typeof payload?.text !== 'string') throw new Error(`STT ${response.status}`)
      const text = payload.text.replace(/\s+/g, ' ').trim()
      log('info', 'escuchar_ok', { ms: Date.now() - started, bytes: audio.byteLength, chars: text.length })
      return new Response(JSON.stringify({ ok: true, text, remaining: quota.remaining ?? null }), {
        status: 200,
        headers: { ...corsHeaders(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      })
    } catch (error) {
      await refundQuota(auth.id, 'escuchar')
      log('warn', 'escuchar_fallo', { ...errorInfo(error), ms: Date.now() - started })
      throw new HttpError(502, 'upstream', 'No pude transcribir ahora; uso lo que entendió el teléfono.')
    } finally {
      clearTimeout(timer)
    }
  }),
)
