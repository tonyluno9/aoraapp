import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'
import { useVoiceStore } from '@/store/useVoiceStore'
import { speechSupported } from '@/lib/speech'
import { extractWake, foldSpeech, parseVoiceCommands, type VoiceIntent } from './commands'
import { startMicLevel } from './level'
import { canListenLocally, startListener } from './listener'
import { matchChoice, rememberTask, rememberUndo, resolveTask, runUndo, tasksToClear } from './actions'
import { CAN_DO, OFF_TOPIC, answerFor } from './answers'
import { askAura } from './auraAI'
import { atMinutes, formatDuration, formatRelativeDay, formatTime, startOfDay, toDate } from '@/lib/dates'
import { speak, stopSpeaking } from './speak'
import { isSpeaking } from './speechLevel'
import { splitWakes } from './wake'

/** Tras «Aura» sin pedido, cuánto espera antes de volver a esperar su nombre. */
const AWAKE_MS = 8000
/** Silencio tras el pedido que basta para actuar, sin esperar a que el navegador cierre la frase. */
const SETTLE_MS = 900
/** Cuánto espera la respuesta a una pregunta suya. */
const CHOICE_MS = 12000
const FEEDBACK_MS = 2600
/** Tras borrar, la pastilla con Deshacer se queda más. */
const UNDO_MS = 8000

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState === 'visible')
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return visible
}

/**
 * El asistente que escucha siempre con la app abierta (docs/09 §4.4). Vive en AppShell: abre el
 * micrófono (para el aro) y el reconocimiento continuo, espera «Aura» y convierte lo que sigue
 * en una acción. Se pausa mientras la hoja de captura usa el micrófono o la pestaña no se ve.
 */
export function useVoiceAssistant(): void {
  const navigate = useNavigate()
  const enabled = useAppStore((state) => state.voiceAlways)
  const setEnabled = useAppStore((state) => state.setVoiceAlways)
  const captureOpen = useUIStore((state) => state.captureOpen)
  const startCapture = useUIStore((state) => state.startCapture)
  const askAssistant = useUIStore((state) => state.askAssistant)
  const wakeAt = useVoiceStore((state) => state.wakeAt)
  const visible = usePageVisible()
  const supported = speechSupported()
  const active = enabled && supported && visible && !captureOpen

  // Segmento donde se oyó «Aura» (null: esperando el siguiente). Sin valor: no está atento.
  const awakeRef = useRef<{ segment: number | null } | null>(null)
  const awakeTimer = useRef<number | undefined>(undefined)
  const feedbackTimer = useRef<number | undefined>(undefined)
  const listeningRef = useRef(false)
  const pendingWake = useRef(false)

  const voice = useVoiceStore.getState

  /** Lo muestra en la pastilla y, si la persona quiere, lo dice en voz alta. */
  const say = (message: string | null, options: { undo?: boolean; spoken?: string; ms?: number } = {}) => {
    window.clearTimeout(feedbackTimer.current)
    voice().setFeedback(message, options.undo)
    if (!message) return
    // Las respuestas largas se quedan lo que tarda leerlas; una pregunta, lo que espera respuesta.
    const readMs = options.ms ?? Math.max(options.undo ? UNDO_MS : FEEDBACK_MS, message.length * 65)
    feedbackTimer.current = window.setTimeout(() => voice().setFeedback(null), readMs)
    if (useAppStore.getState().voiceReplies) speak(options.spoken ?? message)
  }

  // Una pregunta de Aura esperando respuesta ("¿Cambiar la app o anotarlo como tarea?").
  const pendingChoice = useRef<{ options: Array<{ label: string; intent: VoiceIntent }>; at: number } | null>(null)

  const sleep = () => {
    awakeRef.current = null
    window.clearTimeout(awakeTimer.current)
    voice().setTranscript('')
    if (listeningRef.current) voice().setStatus('esperando')
  }

  const beAwake = (segment: number | null) => {
    awakeRef.current = { segment }
    voice().setTranscript('')
    voice().setStatus('atento')
    window.clearTimeout(awakeTimer.current)
    awakeTimer.current = window.setTimeout(sleep, AWAKE_MS)
  }

  /** Hace un pedido y devuelve qué decir (o null si no hay nada que decir). */
  const run = (intent: VoiceIntent): { text: string; undo?: boolean; spoken?: string } | null => {
    const store = useAppStore.getState()
    const notFound = (query: string) => ({ text: query ? `No encontré «${query}». Dime cómo se llama la tarea.` : 'No sé de qué tarea me hablas. Dime su nombre.' })
    switch (intent.kind) {
      case 'navigate':
        navigate(intent.to)
        return { text: intent.say }
      case 'palette':
        store.setPalette(intent.palette)
        return { text: intent.say }
      case 'theme':
        store.setTheme(intent.theme)
        return { text: intent.say }
      case 'clear': {
        const doomed = tasksToClear(store.tasks, new Date(), intent)
        const where =
          intent.week && intent.pending ? 'de tu semana y tus pendientes' : intent.week ? 'de tu semana' : 'pendientes'
        if (!doomed.length) return { text: `No hay tareas ${where} que borrar` }
        const removed = store.removeTasks(doomed.map((task) => task.id))
        rememberUndo(() => {
          useAppStore.getState().restoreTasks(removed)
          return removed.length === 1 ? 'Regresé la tarea' : `Regresé ${removed.length} tareas`
        })
        const count = doomed.length === 1 ? 'una tarea' : `${doomed.length} tareas`
        return { text: `Borré ${count} ${where}`, undo: true, spoken: `Borré ${count} ${where}. Si fue un error, toca Deshacer.` }
      }
      case 'remove': {
        const found = resolveTask(store.tasks, intent.query, false)
        if (!found) return notFound(intent.query)
        const removed = store.removeTasks([found.id])
        rememberUndo(() => {
          useAppStore.getState().restoreTasks(removed)
          return `Regresé «${found.title}»`
        })
        return { text: `Borré «${found.title}»`, undo: true }
      }
      case 'undo':
        return { text: runUndo() ?? 'No hay nada que deshacer' }
      case 'complete': {
        const found = resolveTask(store.tasks, intent.query)
        if (!found) return notFound(intent.query)
        rememberTask(found.id)
        if (found.status !== 'completada') {
          store.toggleComplete(found.id)
          rememberUndo(() => {
            useAppStore.getState().toggleComplete(found.id)
            return `«${found.title}» vuelve a estar pendiente`
          })
        }
        return { text: `Listo, «${found.title}» hecha`, undo: true }
      }
      case 'move':
      case 'postpone': {
        const found = resolveTask(store.tasks, intent.query)
        if (!found) return notFound(intent.query)
        rememberTask(found.id)
        const before = found.scheduledAt
        const base = before ? toDate(before) : null
        let at: Date
        if (intent.kind === 'postpone') {
          at = new Date((base ?? new Date()).getTime() + intent.minutes * 60000)
        } else {
          const day = intent.dateISO ? toDate(`${intent.dateISO}T00:00:00`) : startOfDay(base ?? new Date())
          const minutes = intent.timeMin ?? (base ? base.getHours() * 60 + base.getMinutes() : 9 * 60)
          at = atMinutes(day, minutes)
        }
        store.moveTask(found.id, at.toISOString())
        rememberUndo(() => {
          const current = useAppStore.getState()
          if (before) current.moveTask(found.id, before)
          else current.updateTask(found.id, { scheduledAt: null, status: 'pendiente' })
          return `«${found.title}» regresó a donde estaba`
        })
        // "al viernes", "para mañana", "para hoy".
        const relative = formatRelativeDay(at)
        const when = relative.startsWith('el ') ? `al ${relative.slice(3)}` : `para ${relative}`
        return { text: `Moví «${found.title}» ${when} a las ${formatTime(at)}`, undo: true }
      }
      case 'reminder': {
        const found = resolveTask(store.tasks, intent.query)
        if (!found) return notFound(intent.query)
        rememberTask(found.id)
        const before = found.reminderMin
        store.updateTask(found.id, { reminderMin: intent.minutes })
        rememberUndo(() => {
          useAppStore.getState().updateTask(found.id, { reminderMin: before })
          return 'Dejé el aviso como estaba'
        })
        return { text: `Te aviso ${formatDuration(intent.minutes)} antes de «${found.title}»`, undo: true }
      }
      case 'rename': {
        const found = resolveTask(store.tasks, intent.query)
        if (!found) return notFound(intent.query)
        rememberTask(found.id)
        const before = found.title
        store.updateTask(found.id, { title: intent.title })
        rememberUndo(() => {
          useAppStore.getState().updateTask(found.id, { title: before })
          return `Regresé el nombre a «${before}»`
        })
        return { text: `Ahora se llama «${intent.title}»`, undo: true }
      }
      case 'answer':
        return { text: answerFor(intent, store) }
      case 'offtopic':
        return { text: OFF_TOPIC }
      case 'clarify':
        pendingChoice.current = { options: intent.options, at: Date.now() }
        voice().setChoices(intent.options.map((option) => option.label))
        // Se queda atenta para que conteste sin volver a decir «Aura».
        beAwake(null)
        window.clearTimeout(awakeTimer.current)
        awakeTimer.current = window.setTimeout(() => {
          pendingChoice.current = null
          voice().setChoices(null)
          sleep()
        }, CHOICE_MS)
        return { text: intent.question }
      case 'ask':
        askAssistant(intent.text)
        navigate('/semana')
        return { text: 'Le pregunto a tu semana' }
      case 'capture':
        startCapture({ mode: 'texto', text: intent.text, autorun: true })
        return null
      case 'stop':
        setEnabled(false)
        return { text: 'Dejé de escuchar' }
      case 'cancel':
        return { text: 'Va, aquí sigo' }
      case 'unknown':
        return { text: `No entendí bien. ${CAN_DO}` }
      // La IA se atiende aparte (es asíncrona): ver `actOn`.
      case 'ai':
      case 'empty':
        return null
    }
  }

  /**
   * Lo que las reglas no entendieron, a Haiku: anota la tarea, hace la orden (con las reglas de
   * siempre) o dice la respuesta. Sin IA, hace el `fallback`.
   */
  const thinking = useRef<AbortController | null>(null)
  const askAI = async (intent: Extract<VoiceIntent, { kind: 'ai' }>) => {
    thinking.current?.abort()
    const controller = new AbortController()
    thinking.current = controller
    voice().setFeedback('Déjame pensarlo…')
    const outcome = await askAura(intent.text, controller.signal)
    if (controller.signal.aborted) return
    thinking.current = null
    if (!outcome.ok) {
      // Sin IA (modo local, sin internet, sin cuota): lo de siempre, y si hubo aviso, se dice.
      const local = run(intent.fallback)
      say(local ? local.text : null, local ? { undo: local.undo, spoken: local.spoken } : {})
      return
    }
    const { kind, reply, text } = outcome.result
    if (kind === 'tarea' && text) {
      say(reply)
      startCapture({ mode: 'texto', text, autorun: true })
      return
    }
    if (kind === 'comando' && text) {
      const intents = parseVoiceCommands(text).filter((item) => item.kind !== 'ai' && item.kind !== 'capture')
      if (intents.length) {
        actOn(intents)
        return
      }
    }
    say(reply)
  }

  // La versión más nueva de la acción, para no reiniciar el micrófono cuando cambian sus dependencias.
  const actRef = useRef<(text: string) => void>(() => undefined)
  actRef.current = (text: string) => {
    // ¿Contesta una pregunta de Aura? ("la primera", "tarea", "cambiar la app").
    const choice = pendingChoice.current
    if (choice && Date.now() - choice.at < CHOICE_MS) {
      const index = matchChoice(text, choice.options.map((option) => option.label))
      if (index !== null) {
        actOn([choice.options[index].intent])
        return
      }
    }
    actOn(parseVoiceCommands(text))
  }

  /** Hace los pedidos en orden; la captura (abre la hoja) va al final. Dice todo junto. */
  const actOn = (intents: VoiceIntent[]) => {
    const clarifying = intents.some((intent) => intent.kind === 'clarify')
    if (!clarifying) {
      pendingChoice.current = null
      voice().setChoices(null)
      sleep()
    }
    const ordered = [...intents.filter((intent) => intent.kind !== 'capture'), ...intents.filter((intent) => intent.kind === 'capture')]
    const replies = ordered.map(run).filter((reply): reply is NonNullable<ReturnType<typeof run>> => Boolean(reply))
    // Lo que va a Haiku se atiende después de lo demás (una sola pregunta a la vez).
    const ai = intents.find((intent): intent is Extract<VoiceIntent, { kind: 'ai' }> => intent.kind === 'ai')
    if (ai && !replies.length) {
      void askAI(ai)
      return
    }
    if (ai) void askAI(ai)
    if (!replies.length) {
      if (!clarifying) say(null)
      return
    }
    say(replies.map((reply) => reply.text).join('. '), {
      undo: replies.some((reply) => reply.undo),
      spoken: replies.map((reply) => reply.spoken ?? reply.text).join('. '),
      ...(clarifying ? { ms: CHOICE_MS } : {}),
    })
  }

  // Tocó una opción de la pregunta en la pastilla.
  const chosen = useVoiceStore((state) => state.chosen)
  useEffect(() => {
    if (!chosen) return
    const choice = pendingChoice.current
    if (!choice) return
    const option = choice.options[chosen.index]
    if (option) actOn([option.intent])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen])

  // Estado cuando no escucha.
  useEffect(() => {
    if (active) return
    awakeRef.current = null
    window.clearTimeout(awakeTimer.current)
    voice().setTranscript('')
    if (voice().status === 'bloqueado' && enabled) return
    voice().setStatus(!enabled ? 'apagado' : !supported ? 'sin-soporte' : 'pausa')
  }, [active, enabled, supported, voice])

  // Micrófono y reconocimiento mientras está activo.
  useEffect(() => {
    if (!active) return
    let stopped = false
    let listener: { stop: () => void } | null = null
    let stopLevel: (() => void) | null = null
    let restartTimer: number | undefined
    let failures = 0

    // El tramo que va oyendo y cuántas de sus palabras ya se atendieron (src/lib/voice/wake.ts).
    let tramo = { index: -1, consumed: 0 }
    let settle: number | undefined

    const open = (local: boolean) => {
      if (stopped) return
      const openedAt = Date.now()
      tramo = { index: -1, consumed: 0 }
      listener = startListener(
        {
          onSegment: (segment) => {
            failures = 0
            if (segment.index !== tramo.index) tramo = { index: segment.index, consumed: 0 }
            const split = splitWakes(segment.text, tramo.consumed, awakeRef.current !== null)
            // Su propia voz: al decir "si fue un error, di: Aura, deshaz" no se despierta sola.
            if (split.woke && isSpeaking() && /^(?:deshaz|deshacer)$/i.test(foldSpeech(split.tail ?? ''))) {
              tramo.consumed = split.total
              return
            }
            // Pedidos cerrados por otro «Aura» en el mismo tramo: uno tras otro, sin esperar.
            for (const part of split.done) actRef.current(part)
            tramo.consumed = split.consumed
            window.clearTimeout(settle)
            if (split.tail === null) return
            if (split.woke) {
              // Le hablan mientras contesta: se calla y escucha.
              stopSpeaking()
              if (!awakeRef.current) beAwake(null)
            }
            voice().setTranscript(split.tail)
            window.clearTimeout(awakeTimer.current)
            awakeTimer.current = window.setTimeout(sleep, AWAKE_MS)
            if (!split.tail) return
            const run = () => {
              tramo.consumed = Math.max(tramo.consumed, split.total)
              actRef.current(split.tail as string)
            }
            // Al terminar la frase se actúa ya; si el navegador tarda en cerrarla, a los SETTLE_MS de silencio.
            if (segment.final) run()
            else settle = window.setTimeout(run, SETTLE_MS)
          },
          onEnd: () => {
            listener = null
            if (stopped) return
            // El navegador corta solo cada tanto: se vuelve a abrir. Si corta enseguida, con calma.
            failures = Date.now() - openedAt < 1500 ? failures + 1 : 0
            restartTimer = window.setTimeout(() => open(local), failures > 2 ? 4000 : 250)
          },
          onError: (code) => {
            if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
              stopped = true
              listeningRef.current = false
              voice().setStatus('bloqueado')
            }
          },
        },
        local,
      )
    }

    void (async () => {
      try {
        stopLevel = await startMicLevel()
      } catch {
        if (!stopped) voice().setStatus('bloqueado')
        return
      }
      if (stopped) {
        stopLevel()
        return
      }
      const local = await canListenLocally()
      if (stopped) return
      voice().setLocal(local)
      listeningRef.current = true
      voice().setStatus('esperando')
      open(local)
      if (pendingWake.current) {
        pendingWake.current = false
        beAwake(null)
      }
    })()

    return () => {
      stopped = true
      listeningRef.current = false
      window.clearTimeout(restartTimer)
      window.clearTimeout(settle)
      listener?.stop()
      stopLevel?.()
    }
    // `sleep`, `beAwake` y `voice` solo tocan refs y el store: no reinician el micrófono.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  // Tocar el aro: si no escuchaba, se enciende (el toque da permiso); si escucha, atento ya.
  useEffect(() => {
    if (!wakeAt) return
    if (!enabled) {
      pendingWake.current = true
      setEnabled(true)
      return
    }
    if (voice().status === 'bloqueado') {
      // Otro intento: quizá ya dio permiso en el navegador.
      voice().setStatus('pausa')
      pendingWake.current = true
      setEnabled(false)
      window.setTimeout(() => setEnabled(true), 0)
      return
    }
    if (listeningRef.current) {
      if (awakeRef.current) sleep()
      else beAwake(null)
    } else pendingWake.current = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wakeAt])

  useEffect(
    () => () => {
      window.clearTimeout(awakeTimer.current)
      window.clearTimeout(feedbackTimer.current)
    },
    [],
  )

  // Para probar sin micrófono en desarrollo: window.__aoraVoz('Aura, muéstrame mi semana').
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const scope = window as unknown as { __aoraVoz?: (text: string) => void }
    scope.__aoraVoz = (text: string) => {
      const wake = extractWake(text)
      if (wake.woke && wake.rest) actRef.current(wake.rest)
      else if (wake.woke) beAwake(null)
      // Atenta (tras «Aura» o una pregunta suya): lo dicho sin su nombre también cuenta.
      else if (awakeRef.current) actRef.current(text)
    }
    return () => {
      delete scope.__aoraVoz
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
