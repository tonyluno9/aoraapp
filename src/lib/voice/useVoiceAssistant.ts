import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'
import { useVoiceStore } from '@/store/useVoiceStore'
import { speechSupported } from '@/lib/speech'
import { extractWake, parseVoiceCommand } from './commands'
import { startMicLevel } from './level'
import { canListenLocally, startListener } from './listener'
import { findTask, rememberRemoved, takeRemoved, tasksToClear } from './actions'
import { speak } from './speak'

/** Tras «Aura» sin pedido, cuánto espera antes de volver a esperar su nombre. */
const AWAKE_MS = 8000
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
  const say = (message: string | null, options: { undo?: boolean; spoken?: string } = {}) => {
    window.clearTimeout(feedbackTimer.current)
    voice().setFeedback(message, options.undo)
    if (!message) return
    feedbackTimer.current = window.setTimeout(() => voice().setFeedback(null), options.undo ? UNDO_MS : FEEDBACK_MS)
    if (useAppStore.getState().voiceReplies) speak(options.spoken ?? message)
  }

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

  // La versión más nueva de la acción, para no reiniciar el micrófono cuando cambian sus dependencias.
  const actRef = useRef<(text: string) => void>(() => undefined)
  actRef.current = (text: string) => {
    sleep()
    const store = useAppStore.getState()
    const intent = parseVoiceCommand(text)
    switch (intent.kind) {
      case 'navigate':
        navigate(intent.to)
        say(intent.say)
        return
      case 'palette':
        store.setPalette(intent.palette)
        say(intent.say)
        return
      case 'theme':
        store.setTheme(intent.theme)
        say(intent.say)
        return
      case 'clear': {
        const doomed = tasksToClear(store.tasks, new Date(), intent)
        const where =
          intent.week && intent.pending ? 'de tu semana y tus pendientes' : intent.week ? 'de tu semana' : 'pendientes'
        if (!doomed.length) {
          say(`No hay tareas ${where} que borrar`)
          return
        }
        rememberRemoved(store.removeTasks(doomed.map((task) => task.id)))
        const count = doomed.length === 1 ? 'una tarea' : `${doomed.length} tareas`
        say(`Borré ${count} ${where}`, { undo: true, spoken: `Borré ${count} ${where}. Si fue un error, di Aura, deshaz.` })
        return
      }
      case 'remove': {
        const found = findTask(store.tasks, intent.query, false)
        if (!found) {
          say(`No encontré «${intent.query}»`)
          return
        }
        rememberRemoved(store.removeTasks([found.id]))
        say(`Borré «${found.title}»`, { undo: true })
        return
      }
      case 'undo': {
        const back = takeRemoved()
        if (!back.length) {
          say('No hay nada que deshacer')
          return
        }
        store.restoreTasks(back)
        say(back.length === 1 ? 'Regresé la tarea' : `Regresé ${back.length} tareas`)
        return
      }
      case 'complete': {
        const found = findTask(store.tasks, intent.query)
        if (!found) {
          say(`No encontré «${intent.query}»`)
          return
        }
        if (found.status !== 'completada') store.toggleComplete(found.id)
        say(`Listo, «${found.title}» hecha`)
        return
      }
      case 'ask':
        askAssistant(intent.text)
        navigate('/semana')
        say('Le pregunto a tu semana')
        return
      case 'capture':
        say(null)
        startCapture({ mode: 'texto', text: intent.text, autorun: true })
        return
      case 'stop':
        setEnabled(false)
        say('Dejé de escuchar')
        return
      case 'cancel':
        say('Va, aquí sigo')
        return
      case 'empty':
        return
    }
  }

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

    const open = (local: boolean) => {
      if (stopped) return
      const openedAt = Date.now()
      awakeRef.current = awakeRef.current ? { segment: null } : null
      listener = startListener(
        {
          onSegment: (segment) => {
            failures = 0
            const awake = awakeRef.current
            if (awake && (awake.segment === null || awake.segment === segment.index)) {
              const wake = extractWake(segment.text)
              const text = wake.woke ? wake.rest : segment.text
              awake.segment = segment.index
              voice().setTranscript(text)
              window.clearTimeout(awakeTimer.current)
              awakeTimer.current = window.setTimeout(sleep, AWAKE_MS)
              if (segment.final) {
                if (text) actRef.current(text)
                else awake.segment = null
              }
              return
            }
            const wake = extractWake(segment.text)
            if (!wake.woke) return
            beAwake(segment.index)
            voice().setTranscript(wake.rest)
            if (segment.final) {
              if (wake.rest) actRef.current(wake.rest)
              else if (awakeRef.current) awakeRef.current.segment = null
            }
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
    }
    return () => {
      delete scope.__aoraVoz
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
