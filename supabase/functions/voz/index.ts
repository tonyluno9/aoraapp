/**
 * Edge Function `voz` (docs/15-voz.md §4, capa 2): convierte una frase corta en audio con la voz
 * de AORA (MiniMax Speech por Wavespeed) y devuelve el mp3.
 *
 * - POST { text, tono } con el JWT de la persona. Respuesta: audio/mpeg, o JSON de error.
 * - Cuota 'voz' por plan (Pro y Estudiante 150 al día; Gratis 0). Si Wavespeed falla, se devuelve
 *   la unidad.
 * - Caché compartida (migración 1000): cada frase generada se guarda en el bucket privado
 *   `voz-cache` y en la tabla `voz_cache`, sin decir de quién es. Si alguien pide la misma frase
 *   (mismo texto, tono y voz), sale de ahí: no se genera ni cuenta en la cuota (sí se revisa el
 *   plan). Decisión del dueño: se guarda cualquier frase. Los registros no llevan el texto.
 * - Sin WAVESPEED_API_KEY responde not_configured (las ya guardadas sí suenan).
 */
import { requireUser } from '../_shared/auth.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { z } from '../_shared/deps.ts'
import { env } from '../_shared/env.ts'
import { HttpError, MESSAGES, handler, readJson } from '../_shared/errors.ts'
import { errorInfo, log } from '../_shared/log.ts'
import {
  VOZ_DEFAULT_ID,
  VOZ_DEFAULT_MODEL,
  VOZ_MAX_CHARS,
  VOZ_PRICE_PER_CHAR,
  VOZ_TONOS,
  cleanVozText,
  readWavespeed,
  vozCacheKey,
  wavespeedBody,
} from '../_shared/logic/voz.ts'
import { consumeQuota, refundQuota } from '../_shared/quota.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'

const BUCKET = 'voz-cache'

/** El audio guardado de esa frase, o null. Un error de la caché nunca rompe la voz. */
async function fromCache(key: string): Promise<ArrayBuffer | null> {
  try {
    const { data, error } = await supabaseAdmin().storage.from(BUCKET).download(`${key}.mp3`)
    if (error || !data) return null
    return await data.arrayBuffer()
  } catch {
    return null
  }
}

async function saveToCache(key: string, audio: ArrayBuffer, row: { text: string; tono: string; voice: string; model: string }): Promise<void> {
  try {
    const admin = supabaseAdmin()
    const { error } = await admin.storage.from(BUCKET).upload(`${key}.mp3`, audio, { contentType: 'audio/mpeg', upsert: true })
    if (error) throw error
    await admin.from('voz_cache').upsert({ key, ...row, bytes: audio.byteLength }, { onConflict: 'key', ignoreDuplicates: true })
  } catch (error) {
    log('warn', 'voz_cache_save', errorInfo(error))
  }
}

const Body = z.object({
  text: z.string().min(1).max(VOZ_MAX_CHARS * 2),
  tono: z.enum(VOZ_TONOS).default('neutral'),
})

const API = 'https://api.wavespeed.ai/api/v3'
const DEADLINE_MS = 20_000

async function fetchJson(url: string, init: RequestInit, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { ...init, signal })
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw new Error(`Wavespeed ${response.status}`)
  return payload
}

/** Envía una vez (cada envío se cobra) y consulta hasta tener el audio. */
async function synthesize(apiKey: string, model: string, body: unknown): Promise<ArrayBuffer> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DEADLINE_MS)
  const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }
  try {
    let state = readWavespeed(await fetchJson(`${API}/${model}`, { method: 'POST', headers, body: JSON.stringify(body) }, controller.signal))
    while (state.kind === 'pending') {
      await new Promise((resolve) => setTimeout(resolve, 700))
      try {
        state = readWavespeed(await fetchJson(`${API}/predictions/${state.id}/result`, { headers }, controller.signal))
      } catch (error) {
        if (controller.signal.aborted) throw error
        // Un 429/5xx al consultar: se vuelve a consultar (nunca se reenvía).
      }
    }
    if (state.kind === 'failed') throw new Error(`Wavespeed: ${state.reason}`)
    const audio = await fetch(state.url, { signal: controller.signal })
    if (!audio.ok) throw new Error(`audio ${audio.status}`)
    return await audio.arrayBuffer()
  } finally {
    clearTimeout(timer)
  }
}

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
    const auth = await requireUser(req)
    const parsed = Body.safeParse(await readJson(req, 4096))
    if (!parsed.success) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
    const text = cleanVozText(parsed.data.text)
    if (!text || text.length > VOZ_MAX_CHARS) throw new HttpError(400, 'too_long', 'La frase es demasiado larga para decirla.')

    const model = env('VOZ_MODELO') ?? VOZ_DEFAULT_MODEL
    const voiceId = env('VOZ_ID') ?? VOZ_DEFAULT_ID
    const key = await vozCacheKey(text, parsed.data.tono, voiceId, model)

    // La cuota revisa el plan y el límite por minuto aunque la frase ya esté guardada.
    const quota = await consumeQuota(auth.id, 'voz', { req })
    if (!quota.ok) {
      throw new HttpError(429, 'quota_exceeded', 'Por hoy uso la voz del teléfono; mañana vuelve la voz de AORA.', {
        resets_at: quota.resets_at ?? null,
        retry_after_s: quota.retry_after_s ?? null,
      })
    }

    const respond = (audio: ArrayBuffer, remaining: number | null | undefined, cached: boolean) =>
      new Response(audio, {
        status: 200,
        headers: {
          ...corsHeaders(req),
          'Content-Type': 'audio/mpeg',
          'Cache-Control': 'private, no-store',
          'Access-Control-Expose-Headers': 'X-Voz-Restantes, X-Voz-Cache',
          'X-Voz-Cache': cached ? 'hit' : 'miss',
          ...(typeof remaining === 'number' ? { 'X-Voz-Restantes': String(remaining) } : {}),
        },
      })

    // Ya generada (por esta persona o por otra): sale de la caché y no cuenta.
    const cached = await fromCache(key)
    if (cached) {
      await refundQuota(auth.id, 'voz')
      void supabaseAdmin().rpc('voz_cache_touch', { p_key: key }).then(() => undefined, () => undefined)
      log('info', 'voz_cache_hit', { chars: text.length })
      return respond(cached, typeof quota.remaining === 'number' ? quota.remaining + 1 : undefined, true)
    }

    const apiKey = env('WAVESPEED_API_KEY')
    if (!apiKey) {
      await refundQuota(auth.id, 'voz')
      throw new HttpError(503, 'not_configured', 'La voz natural todavía no está disponible.')
    }

    const started = Date.now()
    try {
      const audio = await synthesize(apiKey, model, wavespeedBody(text, parsed.data.tono, voiceId))
      log('info', 'voz', { chars: text.length, ms: Date.now() - started, cost_usd: text.length * VOZ_PRICE_PER_CHAR })
      await saveToCache(key, audio, { text, tono: parsed.data.tono, voice: voiceId, model })
      return respond(audio, quota.remaining, false)
    } catch (error) {
      await refundQuota(auth.id, 'voz')
      log('warn', 'voz_failed', { ms: Date.now() - started, ...errorInfo(error) })
      throw new HttpError(502, 'ai_unavailable', 'La voz de AORA no respondió; uso la del teléfono.')
    }
  }),
)
