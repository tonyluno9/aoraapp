/**
 * Edge Function `places` (docs/05 §8.3): proxy de Places API (New) y Geocoding con la llave en
 * secreto. autocomplete y details comparten session_token (Google cobra la sesión como una).
 * Sin GOOGLE_MAPS_API_KEY responde not_configured y la app oculta el buscador.
 * El gasto se acota con los topes diarios de Google Cloud (docs/10 §5) y con JWT obligatorio.
 */
import { requireUser } from '../_shared/auth.ts'
import type { PlacesResponse } from '../_shared/contracts.ts'
import { z } from '../_shared/deps.ts'
import { env } from '../_shared/env.ts'
import { HttpError, MESSAGES, fail, handler, json, readJson } from '../_shared/errors.ts'
import { errorInfo, log } from '../_shared/log.ts'
import { MAX_BODY_BYTES } from '../_shared/logic/budgets.ts'

const Body = z.object({
  op: z.enum(['autocomplete', 'details', 'geocode']),
  input: z.string().min(1).max(200).optional(),
  place_id: z.string().min(1).max(300).optional(),
  session_token: z.string().min(8).max(100),
  bias: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
})

async function google<T>(url: string, init: RequestInit): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    if (!response.ok) throw new Error(`Google ${response.status}`)
    return (await response.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
    await requireUser(req)
    const apiKey = env('GOOGLE_MAPS_API_KEY')
    if (!apiKey) return fail(req, 503, 'not_configured', 'La búsqueda de lugares no está disponible; escribe la dirección.')
    const parsed = Body.safeParse(await readJson(req, MAX_BODY_BYTES))
    if (!parsed.success) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
    const body = parsed.data

    try {
      if (body.op === 'autocomplete') {
        if (!body.input || body.input.trim().length < 3) return json(req, 200, { ok: true, suggestions: [] } satisfies PlacesResponse)
        const request: Record<string, unknown> = {
          input: body.input.trim(),
          sessionToken: body.session_token,
          languageCode: 'es-MX',
          includedRegionCodes: ['mx'],
        }
        if (body.bias) request.locationBias = { circle: { center: { latitude: body.bias.lat, longitude: body.bias.lng }, radius: 20000 } }
        const result = await google<{ suggestions?: Array<{ placePrediction?: { placeId?: string; text?: { text?: string } } }> }>(
          'https://places.googleapis.com/v1/places:autocomplete',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Goog-Api-Key': apiKey,
              'X-Goog-FieldMask': 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text',
            },
            body: JSON.stringify(request),
          },
        )
        const suggestions = (result.suggestions ?? [])
          .map((s) => ({ place_id: s.placePrediction?.placeId ?? '', text: s.placePrediction?.text?.text ?? '' }))
          .filter((s) => s.place_id && s.text)
          .slice(0, 5)
        return json(req, 200, { ok: true, suggestions } satisfies PlacesResponse)
      }

      if (body.op === 'details') {
        if (!body.place_id || !/^[A-Za-z0-9_-]+$/.test(body.place_id)) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
        const place = await google<{ id?: string; displayName?: { text?: string }; formattedAddress?: string; location?: { latitude?: number; longitude?: number } }>(
          `https://places.googleapis.com/v1/places/${encodeURIComponent(body.place_id)}?sessionToken=${encodeURIComponent(body.session_token)}&languageCode=es-MX`,
          { headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': 'id,displayName,formattedAddress,location' } },
        )
        if (typeof place.location?.latitude !== 'number' || typeof place.location?.longitude !== 'number') {
          return fail(req, 404, 'not_found', 'No encontramos ese lugar.')
        }
        return json(req, 200, {
          ok: true,
          place: {
            name: place.displayName?.text ?? '',
            address: place.formattedAddress ?? '',
            lat: place.location.latitude,
            lng: place.location.longitude,
            google_place_id: place.id ?? body.place_id,
          },
        } satisfies PlacesResponse)
      }

      // geocode: texto libre ("vivo en Satélite").
      if (!body.input) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
      const params = new URLSearchParams({ address: body.input.trim(), key: apiKey, language: 'es', region: 'mx', components: 'country:MX' })
      const geo = await google<{ status?: string; results?: Array<{ place_id?: string; formatted_address?: string; geometry?: { location?: { lat?: number; lng?: number } } }> }>(
        `https://maps.googleapis.com/maps/api/geocode/json?${params.toString()}`,
        {},
      )
      const first = geo.results?.[0]
      if (!first?.geometry?.location || typeof first.geometry.location.lat !== 'number' || typeof first.geometry.location.lng !== 'number') {
        return fail(req, 404, 'not_found', 'No encontramos esa dirección.')
      }
      return json(req, 200, {
        ok: true,
        place: {
          name: body.input.trim().slice(0, 80),
          address: first.formatted_address ?? '',
          lat: first.geometry.location.lat,
          lng: first.geometry.location.lng,
          google_place_id: first.place_id ?? '',
        },
      } satisfies PlacesResponse)
    } catch (error) {
      if (error instanceof HttpError) throw error
      log('warn', 'places_api', { op: body.op, ...errorInfo(error) })
      return fail(req, 503, 'maps_unavailable', 'No pudimos buscar el lugar. Intenta de nuevo o escribe la dirección.')
    }
  }),
)
