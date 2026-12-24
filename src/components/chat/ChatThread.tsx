import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { ListeningRing } from '@/components/brand/ListeningRing'
import { useAppStore, planContextFrom } from '@/store/useAppStore'
import { useChatStore, type ChatMessage } from '@/store/useChatStore'
import { useVoiceStore } from '@/store/useVoiceStore'
import { rememberUndo, runUndo } from '@/lib/voice/actions'
import { diffSnapshots, takeSnapshot, undoSnapshots } from '@/lib/chat/changes'
import { nextSlotFor } from '@/lib/proposals'
import { dayKey, formatRelativeDay, formatTime } from '@/lib/dates'
import { useSpeaking } from '@/lib/voice/useSpeaking'
import { useVisitStore } from '@/store/useVisitStore'
import { useVisitActions } from '@/components/visits/useVisitActions'
import { ChangesCard } from './ChangesCard'

const chip =
  'min-h-[44px] rounded-full border border-lineStrong bg-surface px-4 text-aux text-text transition-colors duration-150 ease-out hover:border-accent hover:text-accent active:border-accent nav:min-h-[36px]'
const action =
  'inline-flex min-h-[44px] items-center rounded-button px-2 text-aux font-medium text-accent underline-offset-4 hover:underline nav:min-h-[32px]'

/** Contesta un "¿Hiciste…?" sin pasar por la IA: marcar o mover es inmediato. */
function answerFollowUp(message: ChatMessage, did: boolean): void {
  const chat = useChatStore.getState()
  chat.patch(message.id, { answered: true })
  chat.add({ who: 'tu', text: did ? 'Sí, la hice' : 'No, muévela' })
  const state = useAppStore.getState()
  const task = state.tasks.find((item) => item.id === message.askTaskId)
  if (!task) {
    chat.add({ who: 'aura', text: 'Esa tarea ya no está en tu agenda.' })
    return
  }
  const before = takeSnapshot()
  let text = 'Bien, la marqué como hecha.'
  if (did) {
    if (task.status !== 'completada') state.toggleComplete(task.id)
  } else {
    const now = new Date()
    const to = nextSlotFor(task, state.tasks, planContextFrom(state, now), now)
    state.updateTask(task.id, to ? { scheduledAt: to, status: 'programada' } : { scheduledAt: null })
    text = to ? `La pasé a ${formatRelativeDay(to).toLowerCase()} a las ${formatTime(to)}.` : 'No encontré hueco esta semana: la dejé en tus pendientes.'
  }
  const after = takeSnapshot()
  const undoId = rememberUndo(() => {
    undoSnapshots(before, after)
    return 'Listo, la dejé como estaba'
  })
  chat.add({ who: 'aura', text, changes: diffSnapshots(before, after), undoId })
}

/** Los botones de una visita no planeada, mientras siga sin confirmar. */
function VisitReply({ visitId }: { visitId: string }) {
  const visit = useVisitStore((state) => state.visits.find((item) => item.id === visitId))
  const { confirm, discard } = useVisitActions()
  if (!visit) return null
  if (visit.status !== 'pendiente') return <p className="text-aux text-muted">{visit.status === 'confirmada' ? 'Registrada en tu calendario.' : 'Descartada.'}</p>
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={chip} onClick={() => confirm(visit)}>
        {visit.placeId ? 'Sí, regístrala' : 'Ponerle nombre'}
      </button>
      <button type="button" className={chip} onClick={() => discard(visit)}>
        No
      </button>
    </div>
  )
}

function AuraMessage({ message, last }: { message: ChatMessage; last: boolean }) {
  const undoId = useVoiceStore((state) => state.undoId)
  const choices = useVoiceStore((state) => state.choices)
  const choose = useVoiceStore((state) => state.choose)
  const handOff = useVoiceStore((state) => state.handOff)
  const canUndo = Boolean(message.undoId) && message.undoId === undoId
  const undo = () => {
    const text = runUndo()
    useChatStore.getState().patch(message.id, { undone: true })
    useChatStore.getState().add({ who: 'aura', text: text ?? 'No hay nada que deshacer' })
    useVoiceStore.getState().setFeedback(null)
  }
  return (
    <div className="flex max-w-[94%] flex-col items-start gap-2 nav:max-w-[85%]">
      <p className="whitespace-pre-line break-words text-body text-text">
        <span className="sr-only">Aura: </span>
        {message.text}
      </p>
      {message.changes?.length ? (
        <div className="w-full min-w-[min(100%,320px)]">
          <ChangesCard changes={message.changes} undone={message.undone} />
        </div>
      ) : null}
      {(canUndo || (message.link && !message.undone)) && (
        <div className="-ml-2 flex flex-wrap items-center gap-2">
          {canUndo && (
            <button type="button" onClick={undo} className={action}>
              Deshacer
            </button>
          )}
          {message.link && !message.undone && (
            <Link to={message.link} className={action}>
              Ver
            </Link>
          )}
        </div>
      )}
      {message.askTaskId && !message.answered && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip} onClick={() => answerFollowUp(message, true)}>
            Sí, la hice
          </button>
          <button type="button" className={chip} onClick={() => answerFollowUp(message, false)}>
            No, muévela
          </button>
        </div>
      )}
      {message.visitId && <VisitReply visitId={message.visitId} />}
      {last && choices && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Opciones">
          {choices.map((label, index) => (
            <button key={label} type="button" onClick={() => choose(index)} className={chip}>
              {label}
            </button>
          ))}
        </div>
      )}
      {last && !choices && message.suggest?.length ? (
        <div className="flex flex-wrap gap-2">
          {message.suggest.map((text) => (
            <button key={text} type="button" onClick={() => handOff(text, true)} className={chip}>
              {text}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** La plática: lo tuyo a la derecha, lo de Aura a la izquierda, con el día arriba de cada tramo. */
export function ChatThread() {
  const messages = useChatStore((state) => state.messages)
  const working = useChatStore((state) => state.working)
  const thinking = useVoiceStore((state) => state.thinking)
  const speaking = useSpeaking()
  const busy = thinking || Boolean(working)
  return (
    <div role="log" aria-live="polite" aria-label="Conversación con Aura" className="flex flex-col gap-5">
      {messages.map((message, index) => {
        const previous = messages[index - 1]
        const newDay = !previous || dayKey(new Date(previous.at)) !== dayKey(new Date(message.at))
        const last = index === messages.length - 1
        return (
          <Fragment key={message.id}>
            {newDay && (
              <p className="self-center py-1 text-micro text-muted first-letter:uppercase">
                {formatRelativeDay(new Date(message.at))}, {formatTime(new Date(message.at))}
              </p>
            )}
            {message.who === 'tu' ? (
              <p className="max-w-[85%] self-end whitespace-pre-line break-words rounded-[18px] rounded-br-md bg-elevated px-4 py-2.5 text-body text-text">
                <span className="sr-only">Tú: </span>
                {message.text}
              </p>
            ) : (
              <AuraMessage message={message} last={last && !busy} />
            )}
          </Fragment>
        )
      })}
      {(busy || speaking) && (
        <p className="flex items-center gap-3 text-aux text-muted">
          <ListeningRing size={24} thinking={busy} live={!busy} source="voz" />
          {busy ? working ?? 'Pensando…' : 'Hablando…'}
        </p>
      )}
    </div>
  )
}
