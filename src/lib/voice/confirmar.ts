/**
 * Lo que AORA dice al guardar lo que capturaste (docs/15-voz.md §5): una frase grabada con su
 * voz, sin el título ni la hora (ya se ven en la pantalla). Sin costo por uso.
 */

export interface SavedTask {
  title: string
  scheduledAt: string | null
}

/** Id de la frase grabada (src/lib/voice/frases.json) que confirma lo que se guardó. */
export function confirmationLine(tasks: SavedTask[]): string {
  const scheduled = tasks.filter((task) => task.scheduledAt).length
  if (tasks.length === 0) return 'guardado-varias'
  if (scheduled === 0) return 'guardado-pendiente'
  if (tasks.length === 1) return 'guardado-agendado'
  return scheduled === tasks.length ? 'guardado-varias' : 'guardado-mixto'
}
