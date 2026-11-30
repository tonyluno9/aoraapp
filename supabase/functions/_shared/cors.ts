/**
 * CORS limitado a ALLOWED_ORIGINS (GitHub Pages y localhost:5173). Las funciones públicas
 * (webhooks, feeds, callback) no necesitan CORS porque no las llama el navegador con fetch.
 */
import { env } from './env.ts'

const DEFAULT_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173']

export function allowedOrigins(): string[] {
  const raw = env('ALLOWED_ORIGINS')
  const list = raw ? raw.split(',').map((origin) => origin.trim().replace(/\/+$/, '')).filter(Boolean) : []
  // Pruebas del dueño (devQuota.ts): mientras exista DEV_QUOTA_TOKEN, también los orígenes de
  // DEV_EXTRA_ORIGINS (un servidor local en otro puerto). Al quitar el secreto, desaparecen.
  const extra = env('DEV_QUOTA_TOKEN')
    ? (env('DEV_EXTRA_ORIGINS') ?? '').split(',').map((origin) => origin.trim().replace(/\/+$/, '')).filter((origin) => /^http:\/\/localhost:\d+$/.test(origin))
    : []
  return [...(list.length > 0 ? list : DEFAULT_ORIGINS), ...extra]
}

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin')
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-aora-dev',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
  if (origin && allowedOrigins().includes(origin.replace(/\/+$/, ''))) {
    headers['Access-Control-Allow-Origin'] = origin
  }
  return headers
}

/** Responde el preflight; devuelve null si no es OPTIONS. */
export function preflight(req: Request): Response | null {
  if (req.method !== 'OPTIONS') return null
  return new Response(null, { status: 204, headers: corsHeaders(req) })
}
