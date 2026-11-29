/**
 * Utilidades del Edge Runtime: trabajo en segundo plano y llamadas entre funciones.
 */
import type { IntegrationProvider } from './contracts.ts'
import { env, functionsBaseUrl } from './env.ts'
import { errorInfo, log } from './log.ts'

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined

/** Sigue trabajando después de responder (webhooks: 200 rápido). */
export function background(promise: Promise<unknown>): void {
  const guarded = promise.catch((error) => log('error', 'background', errorInfo(error)))
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(guarded)
}

/** Función sync-* de cada proveedor (google_tasks no tiene sincronizador todavía). */
export const SYNC_FUNCTION: Partial<Record<IntegrationProvider, string>> = {
  google_calendar: 'sync-google',
  google_classroom: 'sync-classroom',
  microsoft: 'sync-microsoft',
  notion: 'sync-notion',
  todoist: 'sync-todoist',
  apple_caldav: 'sync-apple',
}

/** Llama a otra función con CRON_SECRET (sync inicial tras conectar). */
export async function invokeFunction(name: string, body: unknown): Promise<void> {
  const secret = env('CRON_SECRET')
  if (!secret) {
    log('warn', 'invoke_without_cron_secret', { name })
    return
  }
  const response = await fetch(`${functionsBaseUrl()}/${name}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  await response.body?.cancel()
}
