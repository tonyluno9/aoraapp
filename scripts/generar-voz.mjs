#!/usr/bin/env node
/**
 * Graba las frases fijas de AORA con su voz (docs/15-voz.md §4, capa 1).
 *
 *   node scripts/generar-voz.mjs            Genera solo los mp3 que faltan o cuyo texto cambió.
 *   node scripts/generar-voz.mjs --seco     Dice qué generaría y cuánto costaría, sin gastar.
 *
 * Lee src/lib/voice/frases.json y escribe public/voz/<id>-<n>.mp3 (n desde 1), más
 * public/voz/indice.json con la huella de cada archivo. Usa WAVESPEED_API_KEY del entorno y
 * nunca la imprime.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const catalog = JSON.parse(readFileSync(join(root, 'src', 'lib', 'voice', 'frases.json'), 'utf8'))
const outDir = join(root, 'public', 'voz')
const indexFile = join(outDir, 'indice.json')
const dry = process.argv.includes('--seco')
const PRICE_PER_CHAR = 0.00006 // MiniMax Speech 2.8 Turbo en Wavespeed: US$0.06 por 1,000 caracteres (medido 2026-11-29).

mkdirSync(outDir, { recursive: true })
const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : {}

const jobs = []
for (const frase of catalog.frases) {
  frase.dice.forEach((text, i) => {
    const file = `${frase.id}-${i + 1}.mp3`
    const print = createHash('sha1')
      .update(JSON.stringify([catalog.voz, catalog.modelo, frase.emocion, frase.velocidad, text]))
      .digest('hex')
      .slice(0, 16)
    if (index[file] === print && existsSync(join(outDir, file))) return
    jobs.push({ file, print, text, emotion: frase.emocion, speed: frase.velocidad })
  })
}

const chars = jobs.reduce((sum, job) => sum + job.text.length, 0)
console.log(`${jobs.length} audios por generar, ${chars} caracteres, ~US$${(chars * PRICE_PER_CHAR).toFixed(3)}.`)
if (dry || jobs.length === 0) process.exit(0)

const key = process.env.WAVESPEED_API_KEY
if (!key) {
  console.error('Falta WAVESPEED_API_KEY en el entorno.')
  process.exit(1)
}
const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function generate(job) {
  // El envío no se reintenta: cada envío es un cobro (solo se reintenta la consulta).
  const res = await fetch(`https://api.wavespeed.ai/api/v3/${catalog.modelo}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      text: job.text,
      voice_id: catalog.voz,
      emotion: job.emotion,
      speed: job.speed,
      language_boost: 'Spanish',
      format: 'mp3',
      sample_rate: 32000,
      bitrate: 128000,
      channel: '1',
    }),
  })
  const body = await res.json().catch(() => ({}))
  const id = (body.data ?? body).id
  if (!res.ok || !id) throw new Error(`no se pudo enviar (${res.status}) ${body.message ?? ''}`)
  for (let attempt = 0; attempt < 90; attempt++) {
    await sleep(2000)
    const poll = await fetch(`https://api.wavespeed.ai/api/v3/predictions/${id}/result`, { headers })
    if (!poll.ok) continue
    const result = (await poll.json()).data
    if (result.status === 'completed') {
      const audio = await fetch(result.outputs[0])
      if (!audio.ok) throw new Error(`no se pudo bajar el audio (${audio.status})`)
      writeFileSync(join(outDir, job.file), Buffer.from(await audio.arrayBuffer()))
      index[job.file] = job.print
      return
    }
    if (['failed', 'cancelled', 'timeout', 'deleted'].includes(result.status)) throw new Error(`${result.status} ${result.error ?? ''}`)
  }
  throw new Error('tardó demasiado')
}

// De cuatro en cuatro, para no saturar la cola.
let failed = 0
for (let start = 0; start < jobs.length; start += 4) {
  const batch = jobs.slice(start, start + 4)
  const results = await Promise.allSettled(batch.map(generate))
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') console.log(`✓ ${batch[i].file}`)
    else {
      failed++
      console.log(`✗ ${batch[i].file}: ${result.reason.message}`)
    }
  })
  writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`)
}
console.log(failed ? `Terminé con ${failed} errores; vuelve a correrlo para reintentar esos.` : 'Listo.')
