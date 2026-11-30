import type { AuraMemory, MemoryKind } from './types'

/**
 * Lo que Aura sabe de la persona (docs/09 §4.4b). Notas cortas y duraderas ("Nova es tu tienda",
 * "estudias mejor de noche") que Haiku propone al platicar y la persona puede ver, corregir o
 * borrar en Ajustes. Tope fijo para que el contexto nunca crezca de más.
 */

export const MAX_MEMORIES = 40
const MAX_TEXT = 140
export const MEMORY_KINDS: MemoryKind[] = ['meta', 'patron', 'preferencia', 'rutina', 'persona', 'lugar', 'proyecto', 'otro']

export const MEMORY_KIND_LABEL: Record<MemoryKind, string> = {
  preferencia: 'Preferencias',
  rutina: 'Rutinas',
  persona: 'Personas',
  lugar: 'Lugares',
  proyecto: 'Proyectos',
  patron: 'Lo que se repite',
  meta: 'Tus metas',
  otro: 'Otras cosas',
}

/** Lo que propone Haiku: notas nuevas, correcciones y las que ya no aplican (por su número). */
export interface MemoryChanges {
  add: Array<{ text: string; kind: MemoryKind }>
  update: Array<{ id: string; text: string }>
  remove: string[]
}

/** Para Haiku: "n1 [rutina] Entrenas los martes con tu hermano". El número sirve para corregirla. */
export function memoryLines(memories: AuraMemory[] | undefined): string[] {
  return (memories ?? []).slice(0, MAX_MEMORIES).map((memory, index) => `n${index + 1} [${memory.kind}] ${memory.text}`)
}

function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function clean(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT)
  return one.charAt(0).toLocaleUpperCase('es-MX') + one.slice(1)
}

let counter = 0
function newId(): string {
  counter += 1
  return `mem-${Date.now().toString(36)}-${counter}`
}

/**
 * Aplica lo que propuso Haiku. Una nota igual a una que ya está no se repite; si se pasa del
 * tope, se van las que llevan más tiempo sin tocarse.
 */
export function applyMemoryChanges(
  memories: AuraMemory[] | undefined,
  changes: MemoryChanges | null | undefined,
  now: Date = new Date(),
): { memories: AuraMemory[]; added: number; updated: number; removed: number } {
  // Copias: no se toca lo que viene del store.
  const list = (memories ?? []).map((memory) => ({ ...memory }))
  if (!changes) return { memories: list, added: 0, updated: 0, removed: 0 }
  const at = now.toISOString()
  const byRef = (ref: string) => {
    const index = Number(/^n(\d+)$/.exec(ref.trim())?.[1]) - 1
    return index >= 0 && index < list.length ? list[index] : undefined
  }
  const removeIds = new Set(changes.remove.map(byRef).filter((memory): memory is AuraMemory => Boolean(memory)).map((memory) => memory.id))
  let updated = 0
  for (const change of changes.update) {
    const target = byRef(change.id)
    const text = clean(change.text)
    if (!target || !text || removeIds.has(target.id)) continue
    target.text = text
    target.updatedAt = at
    updated += 1
  }
  let next = list.filter((memory) => !removeIds.has(memory.id))
  let added = 0
  for (const item of changes.add) {
    const text = clean(item.text)
    if (text.length < 3) continue
    const same = next.find((memory) => fold(memory.text) === fold(text))
    if (same) {
      same.updatedAt = at
      continue
    }
    next.push({ id: newId(), text, kind: MEMORY_KINDS.includes(item.kind) ? item.kind : 'otro', createdAt: at, updatedAt: at, source: 'dicho' })
    added += 1
  }
  if (next.length > MAX_MEMORIES) {
    const keep = new Set(
      [...next]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, MAX_MEMORIES)
        .map((memory) => memory.id),
    )
    next = next.filter((memory) => keep.has(memory.id))
  }
  return { memories: next, added, updated, removed: removeIds.size }
}
