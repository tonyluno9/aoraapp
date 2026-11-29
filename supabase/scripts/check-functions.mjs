#!/usr/bin/env node
/**
 * Revisa los tipos de todas las Edge Functions con `deno check` si Deno está instalado.
 * Uso: npm run functions:check
 *
 * - DENO_NO_PACKAGE_JSON=1: el package.json de la raíz es de la app (Vite); sin esto Deno
 *   buscaría los paquetes npm: en node_modules.
 * - Sin Deno, avisa y termina sin error (no se instala nada).
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..', 'functions')
const probe = spawnSync('deno', ['--version'], { encoding: 'utf8' })
if (probe.status !== 0) {
  console.log('Deno no está instalado: se omite la revisión de las Edge Functions (https://deno.com).')
  process.exit(0)
}

const entries = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
  .map((entry) => join(root, entry.name, 'index.ts'))
  .filter((file) => existsSync(file))

const result = spawnSync('deno', ['check', '--config', join(root, 'deno.json'), ...entries], {
  stdio: 'inherit',
  env: { ...process.env, DENO_NO_PACKAGE_JSON: '1' },
})
process.exit(result.status ?? 1)
