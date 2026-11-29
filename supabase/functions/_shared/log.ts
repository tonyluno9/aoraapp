/**
 * Logger en JSON que filtra secretos (docs/08 §4): nunca registra tokens, contraseñas,
 * encabezados de autorización ni el texto de la persona.
 */
const SECRET_KEY = /token|password|secret|authorization|cookie|code_verifier|refresh|access|text|title|agenda|prompt/i

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[…]'
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redact(item, depth + 1))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SECRET_KEY.test(key) ? '[oculto]' : redact(inner, depth + 1)
    }
    return out
  }
  if (typeof value === 'string' && value.length > 300) return `${value.slice(0, 300)}…`
  return value
}

export function log(level: 'info' | 'warn' | 'error', event: string, data: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ level, event, ...(redact(data) as Record<string, unknown>) })
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}

export function errorInfo(error: unknown): Record<string, unknown> {
  if (error && typeof error === 'object') {
    const e = error as { name?: string; message?: string; status?: number; code?: string }
    return { name: e.name, message: e.message?.slice(0, 200), status: e.status, code: e.code }
  }
  return { message: String(error).slice(0, 200) }
}
