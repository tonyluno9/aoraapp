import { CLOUD_ENABLED, SUPABASE_ANON_KEY, devHeaders, functionsUrl } from '@/lib/cloud/mode'
import { getAccessToken } from '@/lib/cloud/supabase'
import { findLine, type Frase } from './frases'

/**
 * Frases que cambian ("Borré «el dentista»", "Listo, agendé…", docs/15-voz.md §4):
 *  - Si se parecen a una frase grabada, esa (sin el título: ya se ve en la pantalla). Sin costo.
 *  - Si no, la voz generada por la función `voz` (Pro y Estudiante), pedida por oraciones
 *    (`splitSpeech`). Cada oración se guarda en el dispositivo (Cache Storage) y en la caché
 *    compartida del servidor (decisión del dueño): lo que ya se dijo una vez no se vuelve a
 *    generar. Mientras llega suena un arranque grabado ("¡Listo!").
 */

export type VozTono = 'alegre' | 'calido' | 'neutral' | 'calmado' | 'sorpresa'

export interface SpeechPlan {
  /** Frase grabada que lo dice igual de bien (id del catálogo), o null. */
  line: string | null
  /** Arranque grabado que suena al instante (o null). */
  opener: Frase | null
  /** Lo que se genera en el servidor, ya escrito para decirse. */
  speech: string
  tono: VozTono
}

const OPENER = {
  listo: 'Listo',
  mmm: 'Mmm',
  va: 'Va',
} as const

function opener(name: keyof typeof OPENER): Frase | null {
  return findLine(OPENER[name])
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function sentence(text: string): string {
  const trimmed = text.trim()
  return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`
}

type Rule = Omit<SpeechPlan, 'line'> & { line?: string }

/** De lo que muestra la pastilla a cómo lo diría una persona. */
/** Lo que hace Aura, con su frase grabada (sin voz generada: se oye igual en el plan Gratis). */
const done = (line: string, tono: VozTono = 'alegre') => (m: RegExpExecArray): Rule => ({
  line,
  opener: opener('listo'),
  speech: sentence(m[0].replace(/[«»]/g, '')),
  tono,
})

const REWRITES: Array<[RegExp, (match: RegExpExecArray) => Rule]> = [
  [/^Moví «.+»/, done('tarea-movida')],
  [/^Te aviso .+ antes de «.+»$/, done('aviso-puesto')],
  [/^Ahora se llama «.+»$/, done('tarea-renombrada')],
  [/^Listo, «.+» (?:ahora dura|ahora es de|ahora tiene prioridad|tiene descripción nueva)/, done('tarea-editada')],
  [/^Listo, tus comidas:/, done('comidas-guardadas')],
  [/^Listo, te (?:duermes|levantas)/, done('sueno-guardado')],
  [/^Listo, tu horario/, done('horario-guardado')],
  [/^Pausé tu meta/, done('meta-pausada', 'neutral')],
  [/^Reanudé tu meta/, done('meta-reanudada')],
  [/^Borré tu meta/, done('meta-borrada', 'neutral')],
  [/^Agregué «.+» a tus lugares/, done('lugar-agregado')],
  [/^Recorrí /, done('tareas-recorridas')],
  [/^Va, no cambié nada\.?$/, done('cambios-cancelados', 'neutral')],
  [/^No encontré la meta/, done('meta-no-encontrada', 'neutral')],
  [/^No encontré el lugar/, done('lugar-no-encontrado', 'neutral')],
  [/^Listo, «(.+)» hecha$/, (m) => ({ line: 'tarea-hecha', opener: opener('listo'), speech: `Marqué ${m[1]} como hecha.`, tono: 'alegre' })],
  [/^Borré «(.+)»$/, (m) => ({ line: 'tarea-borrada', opener: opener('va'), speech: `Borré ${m[1]}.`, tono: 'neutral' })],
  [/^No encontré «(.+)»$/, (m) => ({ line: 'tarea-no-encontrada', opener: opener('mmm'), speech: `No encontré ${m[1]}.`, tono: 'neutral' })],
  [
    /^Borré (una tarea|\d+ tareas) (de tu semana y tus pendientes(?:, también las que ya pasaron)?|de tu semana|pendientes)\.?( Si fue un error.*)?$/,
    (m) => ({ line: 'tareas-borradas', opener: opener('va'), speech: sentence(`Borré ${m[1]} ${m[2]}`) + (m[3] ?? ''), tono: 'neutral' }),
  ],
  [/^Regresé (\d+) tareas$/, (m) => ({ line: 'tareas-regresadas', opener: opener('listo'), speech: `Regresé ${m[1]} tareas.`, tono: 'alegre' })],
  [/^Listo[,.!]?\s+(.+)$/, (m) => ({ opener: opener('listo'), speech: sentence(capitalize(m[1])), tono: 'alegre' })],
  [/^Borré (.+)$/, (m) => ({ opener: opener('va'), speech: sentence(`Borré ${m[1]}`), tono: 'neutral' })],
  [/^No (.+)$/, (m) => ({ opener: opener('mmm'), speech: sentence(`No ${m[1]}`), tono: 'neutral' })],
]

/** Decide frase grabada, arranque, texto hablado y tono de una frase que no está grabada tal cual. */
export function planSpeech(text: string): SpeechPlan {
  const clean = text.trim()
  for (const [pattern, build] of REWRITES) {
    const match = pattern.exec(clean)
    if (match) {
      const rule = build(match)
      return { ...rule, line: rule.line ?? null }
    }
  }
  return { line: null, opener: null, speech: sentence(clean.replace(/[«»]/g, '')), tono: 'neutral' }
}

/** Una parte muy corta se pega a la siguiente: no vale la pena pedirla sola. */
const MIN_PIECE = 24
const MAX_PIECES = 4

/**
 * Parte lo que se va a decir en oraciones ("Hoy en la tarde tienes 2 tareas:" | "Entregar el
 * reporte a las 12:00…"). Cada parte se pide y se guarda aparte, así lo que se repite (el
 * principio de las respuestas) ya no se vuelve a generar aunque cambie el resto.
 */
export function splitSpeech(speech: string): string[] {
  const raw = speech
    .split(/(?<=[.!?…:;])\s+(?=\S)/)
    .map((piece) => piece.trim())
    .filter(Boolean)
  const pieces: string[] = []
  for (const piece of raw) {
    const last = pieces[pieces.length - 1]
    if (last !== undefined && last.length < MIN_PIECE) pieces[pieces.length - 1] = `${last} ${piece}`
    else pieces.push(piece)
  }
  // La última, si quedó muy corta, con la anterior.
  if (pieces.length > 1 && pieces[pieces.length - 1].length < MIN_PIECE) {
    const tail = pieces.pop() as string
    pieces[pieces.length - 1] = `${pieces[pieces.length - 1]} ${tail}`
  }
  // No más de MAX_PIECES pedidos por respuesta: lo que sobra va en la última.
  while (pieces.length > MAX_PIECES) {
    const tail = pieces.pop() as string
    pieces[pieces.length - 1] = `${pieces[pieces.length - 1]} ${tail}`
  }
  return pieces.length ? pieces : [speech.trim()]
}

// ── Pedirla al servidor ─────────────────────────────────────────────────────

const CACHE_NAME = 'aora-voz-v1'
const memory = new Map<string, Promise<string | null>>()
/** Tras "sin cuota" o "no configurada", no se vuelve a pedir hasta esta hora. */
let pausedUntil = 0

export function dynamicVoiceAvailable(now = Date.now()): boolean {
  return CLOUD_ENABLED && now >= pausedUntil && typeof fetch === 'function'
}

async function cacheKey(speech: string, tono: VozTono): Promise<string> {
  const bytes = new TextEncoder().encode(`${tono}|${speech}`)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  // URL ficticia: Cache Storage solo guarda por URL. No sale a internet.
  return `https://voz.aora.local/${hex}.mp3`
}

async function fromServer(speech: string, tono: VozTono): Promise<Blob | null> {
  const token = await getAccessToken()
  if (!token) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12_000)
  try {
    const response = await fetch(functionsUrl('voz'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json', ...devHeaders() },
      body: JSON.stringify({ text: speech, tono }),
      signal: controller.signal,
    })
    if (response.ok && (response.headers.get('content-type') ?? '').startsWith('audio/')) return await response.blob()
    const failure = (await response.json().catch(() => null)) as { error?: string; retry_after_s?: number | null } | null
    if (failure?.error === 'quota_exceeded') pausedUntil = Date.now() + Math.max(60, failure.retry_after_s ?? 3600) * 1000
    else if (failure?.error === 'not_configured') pausedUntil = Date.now() + 6 * 3_600_000
    return null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** URL local (blob:) con el audio de la frase, o null si no se pudo (entonces habla el teléfono). */
export function dynamicVoice(speech: string, tono: VozTono): Promise<string | null> {
  const memoKey = `${tono}|${speech}`
  const known = memory.get(memoKey)
  if (known) return known
  const pending = (async () => {
    const key = await cacheKey(speech, tono)
    const cache = typeof caches !== 'undefined' ? await caches.open(CACHE_NAME).catch(() => null) : null
    const cached = await cache?.match(key)
    if (cached) return URL.createObjectURL(await cached.blob())
    if (!dynamicVoiceAvailable()) return null
    const blob = await fromServer(speech, tono)
    if (!blob) return null
    await cache?.put(key, new Response(blob, { headers: { 'Content-Type': 'audio/mpeg' } })).catch(() => undefined)
    return URL.createObjectURL(blob)
  })().catch(() => null)
  memory.set(memoKey, pending)
  void pending.then((url) => {
    if (!url) memory.delete(memoKey)
  })
  return pending
}
