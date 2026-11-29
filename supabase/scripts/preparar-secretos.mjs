#!/usr/bin/env node
/**
 * Prepara los archivos de secretos de AORAA sin mostrarlos en pantalla.
 *
 *   node supabase/scripts/preparar-secretos.mjs <PROJECT_REF>
 *
 * Crea (si no existen) tres archivos que git ignora (.gitignore: `.env.*`):
 *   - supabase/.env.production   Secretos de las Edge Functions, a partir de supabase/.env.example,
 *                                con los secretos internos y las llaves VAPID ya generados.
 *   - .env.local                 Variables públicas de la app (URL del proyecto y llave VAPID pública).
 *   - supabase/.env.vault.sql    SQL para guardar en Vault la URL del proyecto y el CRON_SECRET.
 *
 * Lo que tienes que llenar tú después: ANTHROPIC_API_KEY (y las llaves de Google, Microsoft…
 * cuando las tengas) en supabase/.env.production, y VITE_SUPABASE_ANON_KEY en .env.local.
 * Si un archivo ya existe, no se toca: así no se pierden secretos ya puestos.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, webcrypto } from 'node:crypto'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const ref = process.argv[2]

if (!ref || !/^[a-z0-9]{20}$/.test(ref)) {
  console.error('Uso: node supabase/scripts/preparar-secretos.mjs <PROJECT_REF>  (20 letras y números)')
  process.exit(1)
}

const b64 = (bytes) => Buffer.from(bytes).toString('base64')
const hex = (bytes) => Buffer.from(bytes).toString('hex')
const b64url = (bytes) => Buffer.from(bytes).toString('base64url')

/** Llaves VAPID en el formato estándar de web-push: pública sin comprimir y privada `d`, base64url. */
async function vapidKeys() {
  const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const publicRaw = new Uint8Array(await webcrypto.subtle.exportKey('raw', pair.publicKey))
  const privateJwk = await webcrypto.subtle.exportKey('jwk', pair.privateKey)
  return { publicKey: b64url(publicRaw), privateKey: privateJwk.d }
}

function setVar(text, name, value) {
  const line = new RegExp(`^${name}=.*$`, 'm')
  return line.test(text) ? text.replace(line, `${name}=${value}`) : `${text}\n${name}=${value}\n`
}

const created = []
const skipped = []

const serverFile = join(root, 'supabase', '.env.production')
const appFile = join(root, '.env.local')
const vaultFile = join(root, 'supabase', '.env.vault.sql')
const projectUrl = `https://${ref}.supabase.co`

const vapid = await vapidKeys()
const cronSecret = hex(randomBytes(32))

if (existsSync(serverFile)) {
  skipped.push('supabase/.env.production')
} else {
  let text = readFileSync(join(root, 'supabase', '.env.example'), 'utf8')
  text = setVar(text, 'TOKEN_ENCRYPTION_KEY', b64(randomBytes(32)))
  text = setVar(text, 'OAUTH_STATE_SECRET', b64(randomBytes(32)))
  text = setVar(text, 'CRON_SECRET', cronSecret)
  text = setVar(text, 'GOOGLE_WEBHOOK_TOKEN', hex(randomBytes(24)))
  text = setVar(text, 'MICROSOFT_WEBHOOK_CLIENT_STATE', hex(randomBytes(24)))
  text = setVar(text, 'VAPID_PUBLIC_KEY', vapid.publicKey)
  text = setVar(text, 'VAPID_PRIVATE_KEY', vapid.privateKey)
  text = setVar(text, 'APP_URL', 'https://tonyluno9.github.io/aoraapp')
  text = setVar(text, 'ALLOWED_ORIGINS', 'https://tonyluno9.github.io,http://localhost:5173,http://localhost:5180')
  writeFileSync(serverFile, text)
  created.push('supabase/.env.production')
}

if (existsSync(appFile)) {
  skipped.push('.env.local')
} else {
  // Si el archivo del servidor ya existía, la llave pública VAPID se toma de ahí para que coincidan.
  const serverText = readFileSync(serverFile, 'utf8')
  const vapidPublic = serverText.match(/^VAPID_PUBLIC_KEY=(.*)$/m)?.[1] || vapid.publicKey
  writeFileSync(
    appFile,
    [
      '# Variables públicas de la app (modo nube). Este archivo no se sube a git.',
      `VITE_SUPABASE_URL=${projectUrl}`,
      '# Pega aquí la llave publishable/anon: Project Settings → API Keys.',
      'VITE_SUPABASE_ANON_KEY=',
      `VITE_VAPID_PUBLIC_KEY=${vapidPublic}`,
      '# Cambia a true cuando el cobro con Mercado Pago esté listo.',
      'VITE_BILLING_ENABLED=false',
      '',
    ].join('\n'),
  )
  created.push('.env.local')
}

if (existsSync(vaultFile)) {
  skipped.push('supabase/.env.vault.sql')
} else {
  const serverText = readFileSync(serverFile, 'utf8')
  const cron = serverText.match(/^CRON_SECRET=(.*)$/m)?.[1] || cronSecret
  writeFileSync(
    vaultFile,
    [
      '-- Guarda en Vault la URL del proyecto y el CRON_SECRET, y activa las tareas programadas.',
      '-- Este archivo tiene un secreto: no lo compartas ni lo subas a git.',
      `select vault.create_secret('${projectUrl}', 'project_url');`,
      `select vault.create_secret('${cron}', 'cron_secret');`,
      'select * from public.schedule_aoraa_jobs();',
      '',
    ].join('\n'),
  )
  created.push('supabase/.env.vault.sql')
}

console.log('Listo. Ningún secreto se mostró en pantalla.')
if (created.length) console.log(`Creados: ${created.join(', ')}`)
if (skipped.length) console.log(`Ya existían (no se tocaron): ${skipped.join(', ')}`)
console.log('\nFalta que pongas tú:')
console.log('  1. ANTHROPIC_API_KEY en supabase/.env.production')
console.log('  2. VITE_SUPABASE_ANON_KEY en .env.local')
