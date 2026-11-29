import type { TableName } from './repos/rows'

/**
 * Cola de salida (docs/03-arquitectura.md §4.1): cada cambio local se guarda aquí y se manda
 * al servidor en orden cuando hay red. Sobrevive a recargar la página (localStorage
 * `aoraa-outbox`). Dos cambios a la misma fila se juntan en uno (gana el último) sin perder
 * su lugar en la fila, para que un lugar se cree antes que la tarea que lo usa.
 */

export type OutboxOp =
  | { kind: 'upsert'; table: TableName; key: string; row: Record<string, unknown>; onConflict?: string }
  | { kind: 'update'; table: TableName; key: string; patch: Record<string, unknown>; match: Record<string, string> }
  | { kind: 'delete'; table: TableName; key: string; id: string; soft: boolean }

export interface OutboxEntry {
  op: OutboxOp
  attempts: number
  /** Milisegundos desde 1970: antes de esto no se reintenta. */
  nextAttemptAt: number
  lastError?: string
}

export type SendResult = { ok: true } | { ok: false; retry: boolean; error: string }

export type OutboxSender = (op: OutboxOp) => Promise<SendResult>

export interface OutboxStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface OutboxOptions {
  storage?: OutboxStorage
  storageKey?: string
  now?: () => number
  /** Intentos antes de descartar un cambio que el servidor rechaza siempre. */
  maxAttempts?: number
}

/** Espera antes del intento `n` (1 s, 2 s, 4 s… hasta 5 min). */
export function backoffMs(attempts: number): number {
  return Math.min(5 * 60 * 1000, 1000 * 2 ** Math.max(0, attempts - 1))
}

export interface FlushReport {
  sent: number
  failed: number
  dropped: number
  pending: number
}

export function createOutbox(options: OutboxOptions = {}) {
  const storageKey = options.storageKey ?? 'aoraa-outbox'
  const now = options.now ?? (() => Date.now())
  const maxAttempts = options.maxAttempts ?? 8
  const storage: OutboxStorage | null =
    options.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null)
  let flushing: Promise<FlushReport> | null = null

  function load(): OutboxEntry[] {
    try {
      const raw = storage?.getItem(storageKey)
      const parsed = raw ? (JSON.parse(raw) as unknown) : []
      return Array.isArray(parsed) ? (parsed as OutboxEntry[]) : []
    } catch {
      return []
    }
  }

  let queue: OutboxEntry[] = load()

  function save() {
    try {
      storage?.setItem(storageKey, JSON.stringify(queue))
    } catch {
      // Sin espacio: la cola sigue en memoria.
    }
  }

  function enqueue(op: OutboxOp): void {
    const index = queue.findIndex((entry) => entry.op.key === op.key && entry.op.table === op.table)
    const entry: OutboxEntry = { op, attempts: 0, nextAttemptAt: 0 }
    if (index >= 0) queue[index] = entry
    else queue.push(entry)
    save()
  }

  async function runFlush(send: OutboxSender): Promise<FlushReport> {
    const report: FlushReport = { sent: 0, failed: 0, dropped: 0, pending: 0 }
    while (queue.length > 0) {
      const entry = queue[0]
      if (entry.nextAttemptAt > now()) break
      const result = await send(entry.op).catch(
        (error: unknown): SendResult => ({ ok: false, retry: true, error: String(error) }),
      )
      // Mientras se mandaba pudo llegar un cambio nuevo a la misma fila: ese se queda.
      const current = queue[0]
      const sameEntry = current === entry
      if (result.ok) {
        if (sameEntry) queue.shift()
        report.sent += 1
        save()
        continue
      }
      report.failed += 1
      if (!sameEntry) continue
      entry.attempts += 1
      entry.lastError = result.error
      if (!result.retry || entry.attempts >= maxAttempts) {
        // Un cambio que el servidor rechaza siempre no debe frenar a los demás.
        queue.shift()
        report.dropped += 1
        save()
        continue
      }
      entry.nextAttemptAt = now() + backoffMs(entry.attempts)
      save()
      // Se respeta el orden: lo de atrás espera a que este pase.
      break
    }
    report.pending = queue.length
    return report
  }

  return {
    enqueue,
    /** Manda lo pendiente en orden. Si ya se está mandando, espera a esa vuelta. */
    flush(send: OutboxSender): Promise<FlushReport> {
      if (!flushing) {
        flushing = runFlush(send).finally(() => {
          flushing = null
        })
      }
      return flushing
    },
    size: () => queue.length,
    entries: (): readonly OutboxEntry[] => queue,
    /** Permite reintentar ya (por ejemplo, al volver la red). */
    wake(): void {
      for (const entry of queue) entry.nextAttemptAt = 0
      save()
    },
    clear(): void {
      queue = []
      save()
    },
  }
}

export type Outbox = ReturnType<typeof createOutbox>
