import type { LearnedDuration, Task } from './types'

/**
 * Lo que AORA aprende sola de tus tiempos (docs/09 §4.4b), sin IA y sin preguntarte: al marcar
 * una tarea como hecha compara cuánto planeó con cuánto pasó desde que empezaba. Con tres veces o
 * más del mismo tipo ("ensayo", "gimnasio") y una diferencia clara, las nuevas de ese tipo se
 * agendan con el tiempo real.
 */

/** Palabras de relleno que no dicen de qué es la tarea. */
const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'mi', 'mis', 'para', 'con', 'al', 'en', 'por', 'que', 'sobre'])
/** Verbos que no distinguen ("hacer el ensayo" es un ensayo; "estudiar" sí dice algo). */
const GENERIC = new Set(['hacer', 'terminar', 'empezar', 'comenzar', 'seguir', 'continuar', 'avanzar', 'acabar', 'ir', 'tener', 'sesion'])

/** Cuántas veces hace falta verlo antes de cambiar algo, y qué tanta diferencia cuenta. */
export const MIN_SAMPLES = 3
export const MIN_DIFFERENCE = 0.2
const MAX_KEYS = 80

function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** "escuela:ensayo" para "Hacer el ensayo de historia". null si el título no dice nada. */
export function durationKey(task: Pick<Task, 'title' | 'category'>): { key: string; label: string } | null {
  const words = fold(task.title)
    .split(' ')
    .filter((word) => word.length >= 3 && !STOP.has(word) && !/^\d+$/.test(word))
  if (!words.length) return null
  const label = GENERIC.has(words[0]) && words[1] ? words[1] : words[0]
  return { key: `${task.category}:${label}`, label }
}

/**
 * Lo que dice una tarea recién marcada como hecha. Solo cuenta si se marcó mientras o poco
 * después de hacerla (entre 30 % y 3 veces lo planeado desde que empezaba): marcarla horas después
 * no dice cuánto tardó.
 */
export function observeCompletion(
  learned: Record<string, LearnedDuration> | undefined,
  task: Task,
  completedAt: Date,
): Record<string, LearnedDuration> | undefined {
  if (!task.scheduledAt || task.locked || task.externalOrigin || task.attendance === 'desatendida' || task.durationMin < 10) return learned
  const id = durationKey(task)
  if (!id) return learned
  const actual = (completedAt.getTime() - new Date(task.scheduledAt).getTime()) / 60000
  if (actual < 5 || actual < task.durationMin * 0.3 || actual > task.durationMin * 3) return learned
  const sample = Math.min(2.5, Math.max(0.4, actual / task.durationMin))
  const previous = learned?.[id.key]
  const samples = (previous?.samples ?? 0) + 1
  // Promedio de las primeras cinco; después pesa más lo reciente (la gente cambia).
  const weight = 1 / Math.min(samples, 5)
  const ratio = previous ? previous.ratio + (sample - previous.ratio) * weight : sample
  const next: Record<string, LearnedDuration> = {
    ...(learned ?? {}),
    [id.key]: { ratio: Math.round(ratio * 100) / 100, samples, label: id.label, updatedAt: completedAt.toISOString() },
  }
  const keys = Object.keys(next)
  if (keys.length > MAX_KEYS) {
    keys
      .sort((a, b) => next[a].updatedAt.localeCompare(next[b].updatedAt))
      .slice(0, keys.length - MAX_KEYS)
      .forEach((key) => delete next[key])
  }
  return next
}

/** ¿Ya se sabe lo suficiente de este tipo de tarea para cambiar su duración? */
export function learnedFor(task: Pick<Task, 'title' | 'category'>, learned: Record<string, LearnedDuration> | undefined): LearnedDuration | null {
  const id = durationKey(task)
  const entry = id ? learned?.[id.key] : undefined
  if (!entry || entry.samples < MIN_SAMPLES || Math.abs(entry.ratio - 1) < MIN_DIFFERENCE) return null
  return entry
}

/** La duración con lo aprendido, redondeada a 15 min (entre 15 min y 10 h). */
export function adjustedDuration(durationMin: number, entry: LearnedDuration): number {
  return Math.min(600, Math.max(15, Math.round((durationMin * entry.ratio) / 15) * 15))
}

/** "Tus ensayos te toman como 1.5 veces lo que calculas". */
export function describeLearned(entry: LearnedDuration): string {
  const times = entry.ratio.toFixed(1).replace(/\.0$/, '')
  return entry.ratio > 1
    ? `Le puse más tiempo: lo de "${entry.label}" te toma como ${times} veces lo que calculas.`
    : `Le puse menos tiempo: lo de "${entry.label}" lo haces en como ${Math.round(entry.ratio * 100)} % de lo que calculas.`
}

/**
 * Aplica lo aprendido a las tareas nuevas que no dijeron cuánto duran. Devuelve las tareas (con
 * una nota que lo explica) y cuántas cambió.
 */
export function applyLearnedDurations<T extends { title: string; category: Task['category']; durationMin: number; raw?: string; attendance?: Task['attendance']; notes?: string }>(
  tasks: T[],
  learned: Record<string, LearnedDuration> | undefined,
  hasExplicitDuration: (raw: string) => boolean,
): { tasks: T[]; changed: number } {
  if (!learned) return { tasks, changed: 0 }
  let changed = 0
  const out = tasks.map((task) => {
    if (task.attendance === 'desatendida' || (task.raw && hasExplicitDuration(task.raw))) return task
    const entry = learnedFor(task, learned)
    if (!entry) return task
    const durationMin = adjustedDuration(task.durationMin, entry)
    if (durationMin === task.durationMin) return task
    changed += 1
    const note = describeLearned(entry)
    return { ...task, durationMin, notes: task.notes ? `${task.notes}\n${note}` : note }
  })
  return { tasks: out, changed }
}

/** Para Aura: "ensayo: 1.5x lo planeado (4 veces)". Solo lo que ya cambia algo. */
export function learnedSummary(learned: Record<string, LearnedDuration> | undefined, max = 8): string[] {
  if (!learned) return []
  return Object.values(learned)
    .filter((entry) => entry.samples >= MIN_SAMPLES && Math.abs(entry.ratio - 1) >= MIN_DIFFERENCE)
    .sort((a, b) => b.samples - a.samples)
    .slice(0, max)
    .map((entry) => `Tiempo real medido: lo de "${entry.label}" le toma ${entry.ratio.toFixed(1)}x lo planeado (${entry.samples} veces)`)
}
