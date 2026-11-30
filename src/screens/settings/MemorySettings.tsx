import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Pencil, Trash2 } from 'lucide-react'
import { Button, Card, Input, Modal } from '@/components/ui'
import { Toggle } from '@/components/ui/Toggle'
import { useAppStore } from '@/store/useAppStore'
import { MEMORY_KINDS, MEMORY_KIND_LABEL } from '@/lib/memory'
import { MIN_DIFFERENCE, MIN_SAMPLES } from '@/lib/learning'
import { clearConversation } from '@/lib/voice/conversation'
import type { AuraMemory } from '@/lib/types'
import { SettingsPage } from './SettingsShell'

/**
 * Ajustes → Lo que Aura sabe de ti (docs/09 §4.4b): las notas que Aura guardó al platicar y los
 * tiempos reales que AORA aprendió. Todo se ve, se corrige y se borra; y se puede apagar.
 */
export function MemorySettings() {
  const profile = useAppStore((state) => state.profile)
  const setProfile = useAppStore((state) => state.setProfile)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [confirmAll, setConfirmAll] = useState(false)

  const memories = profile.memories ?? []
  const enabled = profile.memoryEnabled !== false
  const learned = Object.entries(profile.learnedDurations ?? {})
    .filter(([, entry]) => entry.samples >= MIN_SAMPLES)
    .sort(([, a], [, b]) => b.samples - a.samples)

  const save = (memory: AuraMemory) => {
    const text = draft.replace(/\s+/g, ' ').trim().slice(0, 140)
    if (text.length >= 3) {
      setProfile({
        memories: memories.map((item) => (item.id === memory.id ? { ...item, text, updatedAt: new Date().toISOString() } : item)),
      })
    }
    setEditing(null)
  }
  const remove = (id: string) => setProfile({ memories: memories.filter((item) => item.id !== id) })

  return (
    <SettingsPage title="Lo que Aura sabe de ti">
      <Card className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-body text-text">Que Aura aprenda de lo que le digo</span>
            <span className="text-aux text-muted">
              Guarda datos que duran (tus preferencias, rutinas, personas y proyectos) para entenderte mejor. Te avisa cuando aprende algo, y cada
              madrugada repasa tus notas y tu semana para ordenarlas y notar lo que se repite.
            </span>
          </span>
          <Toggle label="Que Aura aprenda de lo que le digo" checked={enabled} onChange={(next) => setProfile({ memoryEnabled: next })} />
        </div>
        <p className="border-t border-line pt-3 text-micro text-muted">
          También le puedes decir: "Aura, recuerda que estudio mejor de noche" u "olvida lo de mi hermano". No guarda salud, religión, política ni
          dinero, salvo que tú se lo pidas.
        </p>
      </Card>

      {memories.length === 0 ? (
        <Card>
          <p className="text-aux text-muted">
            Todavía no sabe nada de ti. Platica con ella: cuando le digas algo que dure ("Nova es mi tienda", "los martes entreno con mi hermano"), lo
            anota aquí.
          </p>
        </Card>
      ) : (
        MEMORY_KINDS.filter((kind) => memories.some((memory) => memory.kind === kind)).map((kind) => (
          <Card key={kind} className="flex flex-col gap-1">
            <h3 className="pb-1 text-aux font-medium text-muted">{MEMORY_KIND_LABEL[kind]}</h3>
            <ul className="flex flex-col">
              {memories
                .filter((memory) => memory.kind === kind)
                .map((memory) => (
                  <li key={memory.id} className="flex min-h-[48px] items-center gap-2 border-t border-line py-1.5 first:border-t-0">
                    {editing === memory.id ? (
                      <form
                        className="flex min-w-0 flex-1 gap-2"
                        onSubmit={(event) => {
                          event.preventDefault()
                          save(memory)
                        }}
                      >
                        <Input aria-label="Corregir la nota" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={140} autoFocus />
                        <Button type="submit" size="sm" variant="primary" className="shrink-0">
                          Guardar
                        </Button>
                      </form>
                    ) : (
                      <>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="text-body text-text">{memory.text}</span>
                          {memory.source === 'notado' && <span className="text-micro text-accent">Aura lo notó en su repaso</span>}
                          {memory.kind === 'meta' && (
                            <Link to={`/metas?nueva=${encodeURIComponent(memory.text.replace(/^Estás\s+/i, ''))}`} className="w-fit text-micro text-accent underline underline-offset-4">
                              Hacerla meta
                            </Link>
                          )}
                        </span>
                        <button
                          type="button"
                          aria-label={`Corregir: ${memory.text}`}
                          onClick={() => {
                            setEditing(memory.id)
                            setDraft(memory.text)
                          }}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-button text-muted transition-colors duration-150 ease-out hover:bg-elevated hover:text-text"
                        >
                          <Pencil size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Borrar: ${memory.text}`}
                          onClick={() => remove(memory.id)}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-button text-muted transition-colors duration-150 ease-out hover:bg-elevated hover:text-danger"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </li>
                ))}
            </ul>
          </Card>
        ))
      )}

      <Card className="flex flex-col gap-2">
        <h3 className="text-body text-text">Lo que platicaron</h3>
        <p className="text-aux text-muted">
          Lo de pláticas anteriores que Aura tiene presente para retomar donde se quedaron. Lo más viejo y resuelto se va solo.
        </p>
        {profile.conversationSummary?.text ? (
          <>
            <p className="rounded-button border border-line bg-elevated px-3 py-2.5 text-aux text-text">{profile.conversationSummary.text}</p>
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => {
                setProfile({ conversationSummary: undefined })
                clearConversation()
              }}
            >
              Olvidar lo que platicamos
            </Button>
          </>
        ) : (
          <p className="text-aux text-muted">Todavía no hay nada que recordar de sus pláticas.</p>
        )}
      </Card>

      <Card className="flex flex-col gap-2">
        <h3 className="text-body text-text">Tus tiempos reales</h3>
        <p className="text-aux text-muted">
          Cuando marcas una tarea como hecha, AORA compara lo que planeó con lo que de verdad te tomó. Después de {MIN_SAMPLES} veces, si la diferencia es
          clara, las nuevas de ese tipo se agendan con tu tiempo real. Para que sea exacto, márcalas al terminarlas.
        </p>
        {learned.length === 0 ? (
          <p className="text-aux text-muted">Aún no hay suficientes tareas terminadas para saberlo.</p>
        ) : (
          <ul className="flex flex-col">
            {learned.map(([key, entry]) => {
              const applies = Math.abs(entry.ratio - 1) >= MIN_DIFFERENCE
              return (
                <li key={key} className="flex min-h-[44px] items-center justify-between gap-3 border-t border-line py-1.5 first:border-t-0">
                  <span className="min-w-0 text-body text-text first-letter:uppercase">{entry.label}</span>
                  <span className="shrink-0 text-aux text-muted">
                    {applies ? `${entry.ratio.toFixed(1)}× lo planeado` : 'como lo planeas'} · {entry.samples} veces
                  </span>
                </li>
              )
            })}
          </ul>
        )}
        {learned.length > 0 && (
          <Button variant="ghost" size="sm" className="self-start" onClick={() => setProfile({ learnedDurations: {} })}>
            Volver a empezar
          </Button>
        )}
      </Card>

      {(memories.length > 0 || learned.length > 0 || Boolean(profile.conversationSummary)) && (
        <Button variant="danger" onClick={() => setConfirmAll(true)} className="self-start">
          Borrar todo lo que sabe de mí
        </Button>
      )}

      <Modal
        open={confirmAll}
        onClose={() => setConfirmAll(false)}
        title="¿Borrar todo lo que Aura sabe de ti?"
        description="Se borran sus notas, tus tiempos aprendidos y la plática reciente. No se puede deshacer."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmAll(false)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setProfile({ memories: [], learnedDurations: {}, conversationSummary: undefined })
                clearConversation()
                setConfirmAll(false)
              }}
            >
              Borrar todo
            </Button>
          </div>
        }
      >
        <span className="sr-only">Confirma para borrar.</span>
      </Modal>
    </SettingsPage>
  )
}
