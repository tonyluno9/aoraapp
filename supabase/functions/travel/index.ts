/**
 * Edge Function `travel` (docs/05 §8.2, docs/06 §3): tiempos de traslado entre los lugares de la
 * persona con Google Routes API (computeRouteMatrix, field mask mínima) y caché corta.
 *
 * - Solo pide los pares sin fila vigente en travel_times.
 * - Cuota 'travel' por usuario: cuenta un par de lugares (ida y vuelta, todos los medios) por
 *   unidad (propuesta de docs/06 §3). Con departure_at (tráfico) usa 'travel_traffic' y no guarda.
 * - Caché de Google con vencimiento corto (TRAVEL_CACHE_TTL_HOURS, 24 h por defecto) porque los
 *   términos de Google no dicen claramente que se puedan guardar duraciones (docs/07 §4.4).
 * - Sin llave, sin coordenadas, sin cuota o si Google falla: reglas (src/lib/travel.ts), 30 días.
 */
import { requireUser } from '../_shared/auth.ts'
import type { TravelModeId, TravelResponse } from '../_shared/contracts.ts'
import { z } from '../_shared/deps.ts'
import { env, envNumber } from '../_shared/env.ts'
import { HttpError, MESSAGES, handler, json, readJson } from '../_shared/errors.ts'
import { errorInfo, log } from '../_shared/log.ts'
import { MAX_BODY_BYTES } from '../_shared/logic/budgets.ts'
import {
  ROUTE_MATRIX_FIELD_MASK,
  ROUTE_MATRIX_URL,
  TRAVEL_MODES,
  type MatrixPair,
  buildRouteMatrixRequest,
  chunkPairs,
  maxElements,
  parseRouteMatrix,
  ruleTravel,
  toDbMode,
} from '../_shared/logic/travelRules.ts'
import { consumeQuota, refundQuota } from '../_shared/quota.ts'
import { supabaseAdmin } from '../_shared/supabaseAdmin.ts'

const Body = z.object({
  pairs: z.array(z.object({ from_place_id: z.string().uuid(), to_place_id: z.string().uuid() })).min(1).max(100),
  modes: z.array(z.enum(TRAVEL_MODES as [TravelModeId, ...TravelModeId[]])).min(1).max(5),
  departure_at: z.string().datetime({ offset: true }).optional(),
})

const RULE_TTL_MS = 30 * 86_400_000

interface PlaceRow {
  id: string
  lat: number | null
  lng: number | null
}

type Time = TravelResponse['times'][number]

async function googleMatrix(apiKey: string, pairs: MatrixPair[], mode: TravelModeId, departureAt?: string) {
  const results: Array<{ from: string; to: string; duration_min: number; distance_m: number }> = []
  for (const block of chunkPairs(pairs, maxElements(mode, Boolean(departureAt)))) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10_000)
    try {
      const response = await fetch(ROUTE_MATRIX_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': ROUTE_MATRIX_FIELD_MASK },
        body: JSON.stringify(buildRouteMatrixRequest(block, mode, departureAt)),
        signal: controller.signal,
      })
      const text = await response.text()
      if (!response.ok) throw new Error(`Routes API ${response.status}`)
      results.push(...parseRouteMatrix(text, block))
    } finally {
      clearTimeout(timer)
    }
  }
  return results
}

Deno.serve(
  handler(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'bad_request', MESSAGES.method)
    const auth = await requireUser(req)
    const parsed = Body.safeParse(await readJson(req, MAX_BODY_BYTES))
    if (!parsed.success) throw new HttpError(400, 'bad_request', MESSAGES.bad_request)
    const { pairs, modes, departure_at: departureAt } = parsed.data
    const admin = supabaseAdmin()

    // Solo lugares de la persona (nunca se cruzan con los de otro usuario).
    const ids = Array.from(new Set(pairs.flatMap((pair) => [pair.from_place_id, pair.to_place_id])))
    const { data: placeRows } = await admin.from('places').select('id, lat, lng').eq('user_id', auth.id).in('id', ids)
    const places = new Map<string, PlaceRow>((placeRows ?? []).map((row) => [row.id as string, row as PlaceRow]))
    const { data: prefs } = await admin.from('preferences').select('default_travel_min').eq('user_id', auth.id).maybeSingle()
    const defaultMin = (prefs?.default_travel_min as number | undefined) ?? 15

    const validPairs = pairs.filter((pair) => pair.from_place_id !== pair.to_place_id && places.has(pair.from_place_id) && places.has(pair.to_place_id))
    const times: Time[] = []
    const now = new Date()

    // 1) Caché vigente (sin tráfico).
    const missing: Array<{ from: PlaceRow; to: PlaceRow; mode: TravelModeId }> = []
    if (!departureAt && validPairs.length > 0) {
      const { data: cachedRows } = await admin
        .from('travel_times')
        .select('from_place_id, to_place_id, mode, duration_min, distance_m, expires_at')
        .eq('user_id', auth.id)
        .in('from_place_id', ids)
        .in('mode', modes.map(toDbMode))
      const cache = new Map<string, { duration_min: number; distance_m: number | null; expires_at: string | null }>()
      for (const row of cachedRows ?? []) {
        cache.set(`${row.from_place_id}|${row.to_place_id}|${row.mode}`, row as never)
      }
      for (const pair of validPairs) {
        for (const mode of modes) {
          const hit = cache.get(`${pair.from_place_id}|${pair.to_place_id}|${toDbMode(mode)}`)
          if (hit && (hit.expires_at === null || new Date(hit.expires_at).getTime() > now.getTime())) {
            times.push({ from: pair.from_place_id, to: pair.to_place_id, mode, duration_min: hit.duration_min, distance_m: hit.distance_m ?? 0, source: 'cache' })
          } else {
            missing.push({ from: places.get(pair.from_place_id)!, to: places.get(pair.to_place_id)!, mode })
          }
        }
      }
    } else {
      for (const pair of validPairs) for (const mode of modes) missing.push({ from: places.get(pair.from_place_id)!, to: places.get(pair.to_place_id)!, mode })
    }

    // 2) Google para lo que falta (con coordenadas, llave y cuota).
    const apiKey = env('GOOGLE_MAPS_API_KEY')
    const withCoords = missing.filter((item) => typeof item.from.lat === 'number' && typeof item.to.lat === 'number')
    const resolved = new Set<string>()
    const keyOf = (from: string, to: string, mode: string) => `${from}|${to}|${mode}`
    if (apiKey && withCoords.length > 0) {
      const unorderedPairs = new Set(withCoords.map((item) => [item.from.id, item.to.id].sort().join('|')))
      const quotaAction = departureAt ? 'travel_traffic' : 'travel'
      const decision = await consumeQuota(auth.id, quotaAction, { amount: unorderedPairs.size, req })
      if (decision.ok) {
        const ttlMs = Math.max(1, envNumber('TRAVEL_CACHE_TTL_HOURS', 24)) * 3_600_000
        let failed = false
        for (const mode of modes) {
          const forMode = withCoords.filter((item) => item.mode === mode) as unknown as Array<{ from: MatrixPair['from']; to: MatrixPair['to'] }>
          if (forMode.length === 0) continue
          try {
            const results = await googleMatrix(apiKey, forMode, mode, departureAt)
            const rows = results.map((result) => {
              resolved.add(keyOf(result.from, result.to, mode))
              times.push({ ...result, mode, source: 'google' })
              return {
                from_place_id: result.from,
                to_place_id: result.to,
                mode: toDbMode(mode),
                user_id: auth.id,
                duration_min: result.duration_min,
                distance_m: result.distance_m,
                source: 'google',
                computed_at: now.toISOString(),
                expires_at: new Date(now.getTime() + ttlMs).toISOString(),
              }
            })
            if (!departureAt && rows.length > 0) {
              await admin.from('travel_times').upsert(rows, { onConflict: 'from_place_id,to_place_id,mode' })
            }
          } catch (error) {
            failed = true
            log('warn', 'routes_api', { mode, ...errorInfo(error) })
          }
        }
        if (failed && resolved.size === 0) await refundQuota(auth.id, quotaAction, unorderedPairs.size)
      }
    }

    // 3) Reglas para todo lo demás.
    const ruleRows: Array<Record<string, unknown>> = []
    for (const item of missing) {
      if (resolved.has(keyOf(item.from.id, item.to.id, item.mode))) continue
      const rule = ruleTravel(item.from, item.to, item.mode, defaultMin)
      times.push({ from: item.from.id, to: item.to.id, mode: item.mode, ...rule, source: 'reglas' })
      ruleRows.push({
        from_place_id: item.from.id,
        to_place_id: item.to.id,
        mode: toDbMode(item.mode),
        user_id: auth.id,
        duration_min: rule.duration_min,
        distance_m: rule.distance_m,
        source: 'regla',
        computed_at: now.toISOString(),
        expires_at: new Date(now.getTime() + RULE_TTL_MS).toISOString(),
      })
    }
    // No se pisa una fila manual o de Google vigente con una regla.
    if (!departureAt && ruleRows.length > 0) {
      await admin.from('travel_times').upsert(ruleRows, { onConflict: 'from_place_id,to_place_id,mode', ignoreDuplicates: false })
    }

    const response: TravelResponse = { ok: true, times }
    return json(req, 200, response)
  }),
)
