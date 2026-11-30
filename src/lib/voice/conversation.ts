/**
 * La plática reciente con Aura (docs/09 §4.4b): lo que dijo la persona y lo que contestó Aura en
 * los últimos 30 minutos, máximo 8 turnos. Se le manda a Haiku para entender "no, mejor a las 6"
 * o "y el del jueves también"; lo más viejo no se manda (el contexto no crece). Se guarda en el
 * dispositivo para que una recarga no la borre.
 */

export interface Turn {
  who: 'tu' | 'aura'
  text: string
  at: number
}

const KEY = 'aoraa-conversacion'
export const WINDOW_MS = 30 * 60 * 1000
export const MAX_TURNS = 8
const MAX_CHARS = 220

let turns: Turn[] | null = null

function load(): Turn[] {
  if (turns) return turns
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
    turns = raw ? (JSON.parse(raw) as Turn[]).filter((turn) => typeof turn?.text === 'string') : []
  } catch {
    turns = []
  }
  return turns
}

function save(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(turns ?? []))
  } catch {
    // sin espacio o modo privado: se queda solo en memoria
  }
}

/** Anota un turno (los vacíos y los repetidos seguidos no cuentan). */
export function recordTurn(who: Turn['who'], text: string | null | undefined, now: number = Date.now()): void {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS)
  if (!clean) return
  const list = load()
  const last = list[list.length - 1]
  if (last && last.who === who && last.text === clean) return
  list.push({ who, text: clean, at: now })
  turns = list.filter((turn) => now - turn.at <= WINDOW_MS).slice(-MAX_TURNS)
  save()
}

/** Los turnos que todavía cuentan. */
export function recentTurns(now: number = Date.now()): Turn[] {
  return load()
    .filter((turn) => now - turn.at <= WINDOW_MS)
    .slice(-MAX_TURNS)
}

/** Para Haiku: "Tú: mueve el dentista al viernes" / "Aura: Listo, el viernes a las 5". */
export function conversationLines(now: number = Date.now(), skipLastUser?: string): string[] {
  const list = recentTurns(now)
  // El pedido actual va aparte (en <entrada>): no se repite.
  const last = list[list.length - 1]
  const shown = skipLastUser && last?.who === 'tu' && last.text === skipLastUser.replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS) ? list.slice(0, -1) : list
  return shown.map((turn) => `${turn.who === 'tu' ? 'Tú' : 'Aura'}: ${turn.text}`)
}

/** Borra la plática ("olvida lo que hablamos", al cerrar sesión). */
export function clearConversation(): void {
  turns = []
  save()
}
