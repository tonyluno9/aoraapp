import type { FixedBlock } from './types'
import type { ScheduleDraft } from './onboarding'
import { CLOUD_ENABLED, SUPABASE_ANON_KEY, SUPABASE_URL, devHeaders, functionsUrl } from './cloud/mode'
import { getAccessToken } from './cloud/supabase'
import type { HorarioBlock } from '../../supabase/functions/_shared/logic/horario.ts'

/**
 * Subir la foto o el PDF de tu horario y que la IA lo lea (función `horario`, Haiku con visión).
 * La bienvenida pasa antes de iniciar sesión: si no hay sesión, se usa una anónima temporal que
 * no se guarda ni cambia la de la app (al entrar con Google sigue todo igual).
 */

export const HORARIO_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf'

export function canImportSchedule(): boolean {
  return CLOUD_ENABLED
}

export type ImportResult =
  | { ok: true; legible: boolean; blocks: HorarioBlock[] }
  | { ok: false; message: string }

const MAX_SIDE = 1600
const MAX_PDF_BYTES = 4 * 1024 * 1024

async function fileToBase64(file: Blob): Promise<string> {
  const buffer = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let index = 0; index < buffer.length; index += 0x8000) {
    binary += String.fromCharCode(...buffer.subarray(index, index + 0x8000))
  }
  return btoa(binary)
}

/** Fotos: a lo mucho 1600 px de lado y en JPEG, para que suba rápido y cueste poco. */
async function prepare(file: File): Promise<{ data: string; media_type: string } | { error: string }> {
  if (file.type === 'application/pdf') {
    if (file.size > MAX_PDF_BYTES) return { error: 'El PDF pesa mucho. Prueba con una foto o un PDF de 4 MB o menos.' }
    return { data: await fileToBase64(file), media_type: 'application/pdf' }
  }
  if (!file.type.startsWith('image/')) return { error: 'Sube una foto (JPG o PNG) o un PDF de tu horario.' }
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob) throw new Error('sin imagen')
    return { data: await fileToBase64(blob), media_type: 'image/jpeg' }
  } catch {
    return { error: 'No pude abrir esa imagen. Prueba con otra foto.' }
  }
}

let tempToken: { value: string; expires: number } | null = null

/** La sesión de la app o, si todavía no hay, una anónima temporal (no se guarda). */
async function token(): Promise<string | null> {
  const current = await getAccessToken()
  if (current) return current
  if (tempToken && tempToken.expires > Date.now() + 60_000) return tempToken.value
  const { createClient } = await import('@supabase/supabase-js')
  const temp = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'aora-horario-temporal' },
  })
  const { data, error } = await temp.auth.signInAnonymously()
  if (error || !data.session) return null
  tempToken = { value: data.session.access_token, expires: (data.session.expires_at ?? 0) * 1000 }
  return tempToken.value
}

export async function importSchedule(file: File): Promise<ImportResult> {
  if (!CLOUD_ENABLED) return { ok: false, message: 'Leer tu horario necesita internet.' }
  const prepared = await prepare(file)
  if ('error' in prepared) return { ok: false, message: prepared.error }
  const jwt = await token()
  if (!jwt) return { ok: false, message: 'No pude conectarme. Revisa tu internet e inténtalo otra vez.' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 45_000)
  try {
    const response = await fetch(functionsUrl('horario'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwt}`, apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json', ...devHeaders() },
      body: JSON.stringify(prepared),
      signal: controller.signal,
    })
    const body = (await response.json().catch(() => null)) as
      | { ok: true; legible: boolean; blocks: HorarioBlock[] }
      | { ok: false; message_es?: string }
      | null
    if (body && body.ok) return { ok: true, legible: body.legible, blocks: body.blocks }
    return { ok: false, message: body?.message_es ?? 'No pude leer tu horario ahora. Ajústalo a mano o inténtalo en un momento.' }
  } catch {
    return { ok: false, message: 'Tardó demasiado. Inténtalo otra vez o ajústalo a mano.' }
  } finally {
    clearTimeout(timer)
  }
}

function minutes(value: string): number {
  const [hours, mins] = value.split(':').map(Number)
  return hours * 60 + mins
}

/**
 * Lo leído pasa a ser los bloques fijos del horario de la bienvenida: reemplaza los sugeridos
 * por la ocupación y suma sus días a los días para acomodar.
 */
export function scheduleFromImport(blocks: HorarioBlock[], current: ScheduleDraft): ScheduleDraft {
  const imported: Array<Omit<FixedBlock, 'id'>> = blocks.map((block) => ({
    label: block.label,
    days: [...block.days],
    startMin: minutes(block.start),
    endMin: minutes(block.end),
  }))
  const days = Array.from(new Set([...current.days, ...imported.flatMap((block) => block.days)])).sort((a, b) => a - b)
  return { ...current, days, blocks: imported }
}
