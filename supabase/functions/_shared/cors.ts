/**
 * CORS limitado a ALLOWED_ORIGINS (GitHub Pages y localhost:5173). Las funciones públicas
 * (webhooks, feeds, callback) no necesitan CORS porque no las llama el navegador con fetch.
 */
import { env } from './env.ts'

const DEFAULT_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173']

export function allowedOrigins(): string[] {
  const raw = env('ALLOWED_ORIGINS')
  const list = raw ? raw.split(',').map((origin) => origin.trim().replace(/\/+$/, '')).filter(Boolean) : []
  return list.length > 0 ? list : DEFAULT_ORIGINS
}

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin')
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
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
