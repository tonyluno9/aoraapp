/**
 * Las tablas usan `uuid`; la app local usa ids cortos ("task-…", "place-casa",
 * "serie@2026-12-01"). Para no reescribir ids en el store, cada id local se convierte en un
 * UUID determinista (el mismo id local del mismo usuario da siempre el mismo UUID). Un id
 * que ya es UUID (lo que viene del servidor) se queda igual.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: string): boolean {
  return UUID.test(value)
}

/** Hash de 128 bits (cyrb128): rápido, síncrono y suficiente para ids, no para seguridad. */
function cyrb128(text: string): [number, number, number, number] {
  let h1 = 1779033703
  let h2 = 3144134277
  let h3 = 1013904242
  let h4 = 2773480762
  for (let index = 0; index < text.length; index += 1) {
    const k = text.charCodeAt(index)
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067)
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213)
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179)
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
  h1 ^= h2 ^ h3 ^ h4
  h2 ^= h1
  h3 ^= h1
  h4 ^= h1
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0]
}

/** UUID determinista (versión 8, "definido por la app") a partir de un texto. */
export function deterministicUuid(text: string): string {
  const hex = cyrb128(text)
    .map((part) => part.toString(16).padStart(8, '0'))
    .join('')
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

/** Id de fila para un id local del usuario. */
export function rowId(userId: string, localId: string): string {
  if (isUuid(localId)) return localId.toLowerCase()
  // Una repetición ("serie@2026-12-01") da el mismo id en todos los dispositivos, venga la serie
  // con su id corto (donde se creó) o con su UUID (donde se bajó).
  const instance = /^(.+)@(\d{4}-\d{2}-\d{2})$/.exec(localId)
  if (instance) return deterministicUuid(`${userId}|${rowId(userId, instance[1])}@${instance[2]}`)
  return deterministicUuid(`${userId}|${localId}`)
}

/** Igual que `rowId`, pero respeta `undefined` y `null` (referencias opcionales). */
export function refId(userId: string, localId: string | null | undefined): string | null {
  return localId ? rowId(userId, localId) : null
}
