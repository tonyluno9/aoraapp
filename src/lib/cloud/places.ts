import type { PlacesResponse } from '../../../supabase/functions/_shared/contracts.ts'
import { CLOUD_ENABLED } from './mode'
import { callFunction } from './functions'

/**
 * Buscador de direcciones con la función `places` (docs/05 §8.3). Autocompletar y detalles
 * comparten el `session_token` (Google cobra la sesión como una). Sin llave de Maps el
 * servidor responde `not_configured` y la pantalla deja escribir solo el nombre.
 */

export interface PlaceSuggestion {
  placeId: string
  text: string
}

export interface PlaceDetails {
  name: string
  address: string
  lat: number
  lng: number
}

export type SearchResult =
  | { ok: true; suggestions: PlaceSuggestion[] }
  | { ok: false; reason: 'local' | 'not_configured' | 'error'; message: string }

export function placesSearchAvailable(): boolean {
  return CLOUD_ENABLED
}

export function newSessionToken(): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
  return random.replace(/[^a-z0-9-]/gi, '').slice(0, 64).padEnd(16, '0')
}

export async function searchPlaces(input: string, sessionToken: string, bias?: { lat: number; lng: number }): Promise<SearchResult> {
  if (!CLOUD_ENABLED) return { ok: false, reason: 'local', message: 'El buscador se activa al iniciar sesión.' }
  const response = await callFunction<PlacesResponse>('places', {
    body: { op: 'autocomplete', input: input.slice(0, 200), session_token: sessionToken, ...(bias ? { bias } : {}) },
    timeoutMs: 8000,
  })
  if (!response.ok) {
    return {
      ok: false,
      reason: response.error === 'not_configured' ? 'not_configured' : 'error',
      message: response.error === 'not_configured' ? 'El buscador de direcciones todavía no está configurado.' : response.message_es,
    }
  }
  return {
    ok: true,
    suggestions: (response.suggestions ?? []).map((item) => ({ placeId: item.place_id, text: item.text })),
  }
}

export async function placeDetails(placeId: string, sessionToken: string): Promise<PlaceDetails | null> {
  if (!CLOUD_ENABLED) return null
  const response = await callFunction<PlacesResponse>('places', {
    body: { op: 'details', place_id: placeId, session_token: sessionToken },
    timeoutMs: 8000,
  })
  if (!response.ok || !response.place) return null
  const { name, address, lat, lng } = response.place
  return { name, address, lat, lng }
}
