import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { Inbox, Keyboard, Mic, Sparkles, WifiOff } from 'lucide-react'
import { Button, Chip, Field, Sheet, Textarea, useToast } from '@/components/ui'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { planContextFrom, useAppStore, visibleTasks } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'
import { QuotaMeter } from '@/components/ui/QuotaMeter'
import { usePlanContext } from '@/lib/usePlanContext'
import { analyzePhrase, hasExplicitDuration, isListPhrase } from '@/lib/parser'
import { applyLearnedDurations } from '@/lib/learning'
import { applyScienceDefaults, scienceWarning } from '@/lib/science'
import { WeekImpact } from './WeekImpact'
import { DEMO_DICTATION, STAGE_LABEL, type AIStage } from '@/lib/fakeAI'
import type { ParsedTask, PhraseAnalysis } from '@/lib/parser'
import { decideRoute, needsAI, routeCapture, type CaptureOutcome } from '@/lib/ai/router'
import { currentRouterDeps } from '@/lib/ai/deps'
import type { ReviewField } from '@/lib/ai/confidence'
import { AIBadge } from '@/components/assistant/AIBadge'
import { AssistantResult } from '@/components/assistant/AssistantResult'
import { applyProfileUpdatesToState, describeProfileUpdate } from '@/lib/profile'
import { findPresenceClash, planCaptured } from '@/lib/scheduler'
import { speechSupported, startSpeech, type SpeechSession } from '@/lib/speech'
import { atMinutes, dayKey, formatLongDate, formatTime, startOfDay, toDate } from '@/lib/dates'
import type { Task } from '@/lib/types'
import { cn } from '@/lib/cn'
import { speakLine } from '@/lib/voice/speak'
import { confirmationLine } from '@/lib/voice/confirmar'
import { parseDraftEdit, parseRedirect, type DraftEdit } from '@/lib/voice/draftEdits'
import { isAgendaOrder, parseVoiceCommands, type VoiceIntent } from '@/lib/voice/commands'
import { useVoiceStore } from '@/store/useVoiceStore'
import { playCue } from '@/lib/sounds'
import { applyDayChange } from '@/lib/dayChange'
import { splitLongTasks } from '@/lib/sessions'
import { ParsedTaskCard, type CaptureDraft } from './ParsedTaskCard'
import { VoiceWave } from './VoiceWave'
import { TripQuestion, tripLineId, type TripState } from './TripQuestion'
import { transportIn } from '@/lib/placesVoice'
import { saveTripMode } from '@/lib/trips'
import type { TransportModeId } from '@/lib/types'

type Phase = 'idle' | 'dictando' | 'procesando' | 'revision'

/** Silencio tras el cual el dictado se da por terminado (las pausas para pensar son más cortas). */
const PAUSE_MS = 2000
/** Al pedir cambios por voz: silencio que cierra el cambio y cuánto espera a que empiece a hablar. */
const EDIT_PAUSE_MS = 1600
const EDIT_WAIT_MS = 9000

type EditStatus = 'idle' | 'escuchando' | 'pensando'

/** Tras un sonido, cuánto esperar antes de que hable Aura (que no se encimen). */
const AFTER_CUE_MS = 350
type Mode = 'texto' | 'voz'

/** Campos del intérprete que la tarjeta no muestra pero la tarea sí guarda. */
type DraftExtras = Pick<
  Task,
  'placeId' | 'attendance' | 'setupMin' | 'teardownMin' | 'resourceId' | 'recurrenceRule' | 'notes' | 'reminderMin'
> & { placeAlias?: string }

function extrasOf(item: ParsedTask): DraftExtras {
  const extras: DraftExtras = {}
  if (item.placeId) extras.placeId = item.placeId
  if (item.placeId && item.placeAlias) extras.placeAlias = item.placeAlias
  if (item.attendance) extras.attendance = item.attendance
  if (item.setupMin !== undefined) extras.setupMin = item.setupMin
  if (item.teardownMin !== undefined) extras.teardownMin = item.teardownMin
  if (item.resourceId) extras.resourceId = item.resourceId
  if (item.recurrenceRule) extras.recurrenceRule = item.recurrenceRule
  if (item.reminderMin !== undefined) extras.reminderMin = item.reminderMin
  if (item.notes) extras.notes = item.notes
  return extras
}

type Draft = CaptureDraft & DraftExtras & { review?: ReviewField[] }

/** "hoy a las 15:15", "mañana a las 9:00", "el jueves 3 de diciembre a las 10:00". */
function whenText(at: Date): string {
  const days = Math.round((startOfDay(at).getTime() - startOfDay(new Date()).getTime()) / 86_400_000)
  const day = days === 0 ? 'hoy' : days === 1 ? 'mañana' : `el ${formatLongDate(at).toLowerCase()}`
  return `${day} a las ${formatTime(at)}`
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

/** Pedidos que cambian lo que ya tiene: dichos en la hoja, los hace Aura (no son tareas nuevas). */
const AGENDA_KINDS = new Set<VoiceIntent['kind']>([
  'replan', 'move-day', 'day-change', 'tidy-day', 'move', 'remove', 'clear', 'complete', 'rename', 'postpone', 'reminder', 'shift', 'undo', 'goal', 'goals', 'preset',
])

interface CaptureSheetProps {
  open: boolean
  onClose: () => void
}

export function CaptureSheet({ open, onClose }: CaptureSheetProps) {
  const toast = useToast()
  const reduceMotion = useReducedMotion()
  const captureRequest = useUIStore((state) => state.captureRequest)
  const clearCaptureRequest = useUIStore((state) => state.clearCaptureRequest)
  const places = useAppStore((state) => state.places)
  const resources = useAppStore((state) => state.resources)
  const { capacity: capacityOptions } = usePlanContext()
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  const tasks = useAppStore((state) => state.tasks)
  const integrations = useAppStore((state) => state.integrations)
  const availability = useAppStore((state) => state.availability)
  const addTask = useAppStore((state) => state.addTask)
  const applyProfileUpdates = useAppStore((state) => state.applyProfileUpdates)
  const updatePlace = useAppStore((state) => state.updatePlace)
  /** "¿En qué vas a ir a la escuela?": la primera vez que una tarea va a un lugar sin medio. */
  const [trip, setTrip] = useState<TripState | null>(null)
  // Si hay que preguntar en qué va, eso va primero y solo (sin la tarea debajo).
  const asksTripFirst = trip?.step === 'pregunta'
  const tripRef = useRef<TripState | null>(null)
  tripRef.current = trip

  const [mode, setMode] = useState<Mode>('texto')
  const [phase, setPhase] = useState<Phase>('idle')
  const [text, setText] = useState('')
  const [stage, setStage] = useState<AIStage>('escuchando')
  const [drafts, setDrafts] = useState<Draft[]>([])
  // Resultado completo del intérprete: datos del perfil, confianza y si hace falta la IA.
  const [analysis, setAnalysis] = useState<PhraseAnalysis | null>(null)
  // Lo que decidió el enrutador: insignia, aclaración, cuota, bloqueo o respuesta.
  const [outcome, setOutcome] = useState<CaptureOutcome | null>(null)
  const [lastPhrase, setLastPhrase] = useState('')
  const aiController = useRef<AbortController | null>(null)
  const dictationTimer = useRef<number | null>(null)
  const speechSession = useRef<SpeechSession | null>(null)
  const transcript = useRef('')
  /** La captura la pidió el asistente de voz: al guardar, se confirma hablando. */
  const fromAssistant = useRef(false)
  /** Aura o Haiku ya decidieron que es una tarea: no se le regresa a Aura. */
  const decided = useRef(false)
  const [voiceSource, setVoiceSource] = useState<'micro' | 'demo'>('micro')
  const [voiceError, setVoiceError] = useState<string | null>(null)
  // Cada interpretación lleva un número; si llega una más nueva o se cierra la hoja, la vieja se ignora.
  const runId = useRef(0)
  // Cambios por voz antes de guardar (docs/09 §5.2): "cambia todas para el lunes".
  const [editStatus, setEditStatus] = useState<EditStatus>('idle')
  const [editHeard, setEditHeard] = useState('')
  const [editNote, setEditNote] = useState<string | null>(null)
  /** Cada vez que la hoja muestra una propuesta nueva (para que Aura la diga una vez). */
  const [reviewTick, setReviewTick] = useState(0)
  /** Haiku está revisando lo que ya se muestra (lo de las reglas). */
  const [reviewing, setReviewing] = useState(false)
  // Lo último que se mostró y lo que hay ahora: si la persona ya lo cambió, la revisión no lo pisa.
  const presented = useRef<Draft[] | null>(null)
  /** La propuesta que se ve ahora y su frase (para re-acomodarla sin volver a preguntar). */
  const shownOutcome = useRef<{ routed: CaptureOutcome; said: string } | null>(null)
  const draftsRef = useRef<Draft[]>([])
  draftsRef.current = drafts
  const editSession = useRef<SpeechSession | null>(null)
  const editTimers = useRef<number[]>([])

  useEffect(() => {
    if (open) return
    setMode('texto')
    setPhase('idle')
    setText('')
    setDrafts([])
    setAnalysis(null)
    setOutcome(null)
    setLastPhrase('')
    setReviewing(false)
    setTrip(null)
    aiController.current?.abort()
    setVoiceError(null)
    runId.current += 1
    stopDictation()
    stopEditListening()
    setEditStatus('idle')
    setEditHeard('')
    setEditNote(null)
  }, [open])

  useEffect(
    () => () => {
      stopDictation()
      stopEditListening()
    },
    [],
  )

  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  // Lo que pidió Inicio: dictar de una vez o acomodar lo que escribió en la caja.
  useEffect(() => {
    if (!open || !captureRequest) return
    const request = captureRequest
    clearCaptureRequest()
    // Lo que llega del asistente ("Aura, …") se pidió hablando: la confirmación también se dice.
    fromAssistant.current = Boolean(request.autorun)
    decided.current = Boolean(request.decided)
    if (request.mode === 'voz') {
      startDictationRef.current()
      return
    }
    setMode('texto')
    if (request.text) {
      setText(request.text)
      if (request.autorun) void runRef.current(request.text, false)
    }
  }, [open, captureRequest, clearCaptureRequest])

  /** Deja de escuchar cambios por voz. */
  function stopEditListening() {
    for (const timer of editTimers.current) window.clearTimeout(timer)
    editTimers.current = []
    editSession.current?.abort()
    editSession.current = null
  }

  /** Detiene cualquier dictado en curso: el del micrófono y el de demostración. */
  function stopDictation() {
    if (dictationTimer.current) {
      window.clearInterval(dictationTimer.current)
      dictationTimer.current = null
    }
    speechSession.current?.abort()
    speechSession.current = null
  }

  /** Etapas visibles mientras se entiende la frase (el intérprete es instantáneo). */
  const stages = async (fromVoice: boolean, id: number) => {
    if (!fromVoice) {
      setStage('escuchando')
      await wait(180)
    }
    if (id !== runId.current) return
    setStage('entendiendo')
    await wait(220)
    if (id !== runId.current) return
    setStage('buscando')
    await wait(200)
  }

  const run = async (
    phrase: string,
    fromVoice: boolean,
    clarification?: { question: string; answer: string; original: string },
  ) => {
    stopDictation()
    if (phrase.trim().length === 0) return
    // Mover, borrar o reacomodar lo que ya tiene ("acomoda mi día", "muévelas para hoy, me
    // levanto a las 10", "borra el gimnasio") no es anotar tareas nuevas: lo hace Aura, y lo
    // que las reglas no entiendan lo decide Haiku. Lo que ya decidieron Aura o Haiku se anota.
    const wasDecided = decided.current
    decided.current = false
    if (!clarification && !wasDecided) {
      const intents = parseVoiceCommands(phrase)
      const agenda = intents.some((intent) => AGENDA_KINDS.has(intent.kind))
      if (isAgendaOrder(phrase) || (agenda && intents.every((intent) => AGENDA_KINDS.has(intent.kind) || intent.kind === 'capture'))) {
        fromAssistant.current = false
        onClose()
        useVoiceStore.getState().handOff(phrase)
        return
      }
    }
    setPhase('procesando')
    const id = ++runId.current
    aiController.current?.abort()
    const controller = new AbortController()
    aiController.current = controller
    await stages(fromVoice, id)
    if (id !== runId.current) return

    // Enrutador: reglas sin IA primero; la IA solo si hace falta (y si se puede).
    const deps = currentRouterDeps(controller.signal)
    const decision = decideRoute(clarification?.original ?? phrase, {
      places: deps.state.places,
      resources: deps.state.resources,
      answeringClarification: Boolean(clarification),
    })
    setReviewing(false)
    // Lo que las reglas entendieron se ve al instante y Haiku lo revisa mientras (título, día,
    // hora, duración). Si lo corrige, la propuesta se cambia, salvo que ya la hayas tocado.
    if (decision.kind === 'capture' && decision.review) {
      present(await routeCapture(phrase, deps, { clarification, localOnly: true }), fromVoice, clarification?.original ?? phrase)
      setReviewing(true)
      const reviewed = await routeCapture(phrase, deps, { clarification })
      if (id !== runId.current) return
      setReviewing(false)
      if (reviewed.usedAI && draftsRef.current === presented.current) present(reviewed, fromVoice, clarification?.original ?? phrase, { quiet: true })
      return
    }
    if (needsAI(decision)) setStage('revisando')
    const routed = await routeCapture(phrase, deps, { clarification })
    if (id !== runId.current) return
    present(routed, fromVoice, clarification?.original ?? phrase)
  }

  /** Muestra la propuesta: planea las tareas entendidas y las deja listas para confirmar. */
  const present = (
    routed: CaptureOutcome,
    fromVoice: boolean,
    said: string,
    { quiet = false }: { quiet?: boolean } = {},
  ) => {
    setOutcome(routed)
    setLastPhrase(said)
    shownOutcome.current = { routed, said }
    const analyzed = routed.analysis
    setAnalysis(analyzed)
    // Lo largo (estudiar 6 horas) va en sesiones repartidas antes de la fecha límite.
    // Con lo que AORA aprendió de tus tiempos reales (src/lib/learning.ts): lo que siempre te toma
    // más (o menos) de lo que calculas se agenda con el tiempo de verdad, si no dijiste cuánto dura.
    const profileNow = useAppStore.getState().profile
    const learned = applyScienceDefaults(applyLearnedDurations(analyzed.tasks, profileNow.learnedDurations, hasExplicitDuration).tasks, hasExplicitDuration)
    const parsed = splitLongTasks(learned, new Date(), profileNow.focusBlockMin)
    const state = useAppStore.getState()

    const asTask = (item: ParsedTask): Task => ({
      id: item.id,
      title: item.title,
      category: item.category,
      priority: item.priority,
      status: item.scheduledAt ? 'programada' : 'pendiente',
      durationMin: item.durationMin,
      scheduledAt: item.scheduledAt ?? null,
      deadline: item.deadline,
      locked: false,
      source: fromVoice ? 'voz' : 'texto',
      ...extrasOf(item),
    })

    // Se planea como si lo que se entendió del perfil ya estuviera guardado ("el coche está
    // en el taller y mañana voy al gimnasio"): se guarda de verdad al confirmar.
    const now = new Date()
    const preview = applyProfileUpdatesToState(state, analyzed.profileUpdates, now)

    // Las tareas con hora dicha ocupan su lugar: las flexibles de la misma frase no deben caer
    // encima. Las demás se acomodan una por una: si la persona dijo un día ("mañana
    // entregar…"), se busca hueco desde ese día y no antes. Las secuencias ("lo imprimo y
    // luego lo entrego") van después de la anterior.
    // "El sábado no puedo, tengo torneo": el torneo es la razón de bloquear el sábado, así que va
    // ese día aunque el día quede cerrado para lo demás.
    const blocked = new Set(
      analyzed.profileUpdates.flatMap((update) => (update.kind === 'bloqueo-dia' ? [update.date] : [])),
    )
    const onBlockedDay = (item: ParsedTask) => {
      const when = item.scheduledAt ?? item.preferredDay
      return Boolean(when) && blocked.has(dayKey(when as string))
    }
    const context = planContextFrom({ ...state, ...preview }, now)
    const toPlan = (items: ParsedTask[], ctx: typeof context) =>
      planCaptured(
        items.map((item) => ({ task: asTask(item), preferredDay: item.preferredDay, afterId: routed.afterIds[item.id] })),
        tasks,
        ctx,
      )
    const regular = toPlan(parsed.filter((item) => !onBlockedDay(item)), context)
    const reasons = toPlan(parsed.filter(onBlockedDay), planContextFrom(state, now))
    const result = {
      placements: [...regular.placements, ...reasons.placements],
      conflicts: [...regular.conflicts, ...reasons.conflicts],
    }

    const next: Draft[] =
      parsed.map((item) => {
        const placement = result.placements.find((entry) => entry.taskId === item.id)
        const conflict = result.conflicts.find((entry) => entry.taskId === item.id)
        return {
          id: item.id,
          title: item.title,
          category: item.category,
          priority: item.priority,
          durationMin: item.durationMin,
          scheduledAt: item.scheduledAt ?? placement?.scheduledAt ?? null,
          deadline: item.deadline,
          explanation: `${
            item.scheduledAt
              ? `Respetamos la hora que dijiste: ${formatTime(item.scheduledAt)}.`
              : (placement?.explanation ?? 'Sin hueco disponible; queda en pendientes.')
          }${item.notes ? ` ${item.notes}` : ''}${(() => {
            // Una hora que pusiste y va contra lo que dice la ciencia del sueño: se avisa (docs/18).
            const warning = item.scheduledAt ? scienceWarning({ ...item, scheduledAt: item.scheduledAt }, profileNow.bedtimeMin) : null
            return warning ? ` ${warning}` : ''
          })()}`,
          conflict: conflict?.reason,
          review: routed.review[item.id],
          ...extrasOf(item),
        }
      })
    presented.current = next
    draftsRef.current = next
    setDrafts(next)
    setPhase('revision')
    // Una tarea en un lugar al que todavía no sabes en qué vas: se pregunta una vez.
    if (!tripRef.current || tripRef.current.step === 'pregunta') {
      const known = useAppStore.getState().places
      const home = known.find((place) => place.kind === 'casa')
      const pending = next
        .map((draft) => known.find((place) => place.id === draft.placeId))
        .find((place) => place && place.kind !== 'casa' && !place.mode && (home || place.kind !== 'otro'))
      const ask: TripState | null = pending ? { step: 'pregunta', place: pending, listening: false } : null
      tripRef.current = ask
      setTrip(ask)
    }
    // La corrección de Haiku cambia la propuesta sin volver a presentarla en voz alta.
    if (quiet) return
    setEditStatus('idle')
    setReviewTick((tick) => tick + 1)
  }

  /** Respuesta rápida a la aclaración de la IA: se vuelve a mandar la frase con la respuesta. */
  const answerClarification = (answer: string) => {
    if (!outcome?.clarification) return
    void run(`${lastPhrase} — ${answer}`, mode === 'voz', {
      question: outcome.clarification.question,
      answer,
      original: lastPhrase,
    })
  }

  /** Cancela la revisión con IA: si no llegó la respuesta, no cuenta. */
  const cancelAI = () => {
    aiController.current?.abort()
  }

  // `run` cambia en cada render; el micrófono avisa más tarde, así que usa siempre la última.
  const runRef = useRef(run)
  runRef.current = run

  /** Vista previa en vivo mientras se dicta: el intérprete local, sin IA (docs/09 §5.2). */
  const liveTitles =
    phase === 'dictando' && text.trim().split(/\s+/).length >= 3
      ? analyzePhrase(text, new Date(), { places, resources }).tasks.map((item) => item.title)
      : []

  /** Graba con el micrófono; si el navegador no tiene dictado, usa la demostración. */
  const startDictation = () => {
    // Si ya se está dictando, un segundo toque no arranca otro dictado encima.
    if (phase === 'dictando') return
    if (!speechSupported()) {
      startDemo()
      return
    }
    stopDictation()
    setMode('voz')
    setVoiceSource('micro')
    setVoiceError(null)
    setText('')
    transcript.current = ''

    let failed = false
    let pause: number | undefined
    // El navegador cierra el micrófono en las pausas para pensar. No se acomoda ahí: se vuelve a
    // escuchar y lo nuevo se pega a lo ya dicho. Se acomoda tras PAUSE_MS sin hablar, o al tocar
    // "Detener y acomodar".
    const listen = (base: string): SpeechSession | null => {
      const session = startSpeech({
        onText: (value) => {
          window.clearTimeout(pause)
          const joined = base && value ? `${base} ${value}` : base || value
          transcript.current = joined
          setText(joined)
        },
        onError: (message) => {
          failed = true
          setVoiceError(message)
        },
        onEnd: () => {
          if (speechSession.current !== session) return
          speechSession.current = null
          const heard = transcript.current.trim()
          if (heard.length > 0 && !failed) {
            speechSession.current = listen(heard)
            // No se pudo volver a escuchar: se acomoda lo que hay.
            if (!speechSession.current) {
              playCue('oido')
              void runRef.current(heard, true)
              return
            }
            pause = window.setTimeout(() => {
              if (!speechSession.current) return
              speechSession.current.abort()
              speechSession.current = null
              playCue('oido')
              void runRef.current(transcript.current.trim(), true)
            }, PAUSE_MS)
            return
          }
          setPhase('idle')
          if (!failed) setVoiceError('No te escuché. Toca "Grabar otra vez" o usa la frase de demostración.')
        },
      })
      return session
    }
    const session = listen('')

    if (!session) {
      startDemo()
      return
    }
    speechSession.current = session
    setPhase('dictando')
    playCue('escucha')
  }

  const startDictationRef = useRef(startDictation)
  startDictationRef.current = startDictation

  /** "Detener y acomodar": corta el micrófono e interpreta lo que se alcanzó a escuchar. */
  const finishDictation = () => {
    const heard = voiceSource === 'micro' ? transcript.current.trim() : text
    stopDictation()
    if (heard.trim().length === 0) {
      setPhase('idle')
      setVoiceError('No te escuché. Toca "Grabar otra vez" o usa la frase de demostración.')
      return
    }
    playCue('oido')
    void run(heard, true)
  }

  /** Dictado simulado con la frase de ejemplo, para presentar sin micrófono. */
  const startDemo = () => {
    if (phase === 'dictando') return
    stopDictation()
    setMode('voz')
    setVoiceSource('demo')
    setVoiceError(null)
    setPhase('dictando')
    setText('')
    const words = DEMO_DICTATION.split(' ')
    let index = 0
    dictationTimer.current = window.setInterval(() => {
      index += 1
      setText(words.slice(0, index).join(' '))
      if (index >= words.length) {
        void run(DEMO_DICTATION, true)
      }
    }, 130)
  }

  /** Vuelve a acomodar la propuesta con lo que cambió del lugar, si no la has tocado. */
  const replanQuietly = () => {
    const shown = shownOutcome.current
    if (shown && draftsRef.current === presented.current) present(shown.routed, mode === 'voz', shown.said, { quiet: true })
  }

  /** Eligió en qué va: se guarda en el lugar y se calcula una vez cuánto tarda desde casa. */
  const chooseTrip = async (chosen: TransportModeId) => {
    const current = tripRef.current
    if (!current || current.step !== 'pregunta') return
    const place = current.place
    const id = runId.current
    stopEditListening()
    setTrip({ step: 'calculando', place, mode: chosen })
    const result = await saveTripMode(place.id, chosen)
    if (id !== runId.current) return
    setTrip({ step: 'listo', place, mode: chosen, minutes: result.minutes, source: result.source })
    replanQuietly()
  }
  const chooseTripRef = useRef(chooseTrip)
  chooseTripRef.current = chooseTrip

  /** "Me toma más": ±5 minutos sobre lo que se guardó. */
  const adjustTrip = (delta: number) => {
    const current = tripRef.current
    if (!current || current.step !== 'listo' || current.minutes === null) return
    const minutes = Math.max(5, Math.min(240, current.minutes + delta))
    updatePlace(current.place.id, { travelMin: minutes })
    setTrip({ ...current, minutes })
    replanQuietly()
  }

  const confirm = () => {
    // Lo de antes, para poder deshacer exactamente lo que se guardó.
    const before = useAppStore.getState()
    const snapshot = {
      profile: before.profile,
      places: before.places,
      transport: before.transport,
      resources: before.resources,
      sleepLogs: before.sleepLogs,
      dayConstraints: before.dayConstraints,
      locationReminders: before.locationReminders,
      availability: before.availability,
    }
    // Primero el cambio del día ("el sábado no puedo, tengo torneo"): lo que ya tenía y quedó
    // fuera se re-acomoda; después se agregan las tareas nuevas, que sí van ese día (el torneo).
    const updates = analysis?.profileUpdates ?? []
    const changesDay = updates.some((update) => update.kind === 'disponibilidad-dia' || update.kind === 'bloqueo-dia')
    const dayChange = changesDay ? applyDayChange(updates) : null
    if (!changesDay && updates.length > 0) applyProfileUpdates(updates)
    // "A la Facultad de Ingeniería" con tu Escuela: ese nombre se queda de apodo del lugar.
    for (const draft of drafts) {
      if (!draft.placeId || !draft.placeAlias) continue
      const place = useAppStore.getState().places.find((item) => item.id === draft.placeId)
      if (!place) continue
      const aliases = place.aliases ?? []
      if (aliases.some((alias) => alias.toLowerCase() === draft.placeAlias!.toLowerCase())) continue
      updatePlace(place.id, { aliases: [...aliases, draft.placeAlias].slice(-12) })
    }
    const created: string[] = []
    for (const draft of drafts) {
      const task = addTask({
        title: draft.title.trim() || 'Tarea nueva',
        category: draft.category,
        priority: draft.priority,
        status: draft.scheduledAt ? 'programada' : 'pendiente',
        durationMin: draft.durationMin,
        scheduledAt: draft.scheduledAt,
        deadline: draft.deadline,
        locked: false,
        source: mode === 'voz' ? 'voz' : 'texto',
        recurrence: null,
        placeId: draft.placeId,
        attendance: draft.attendance,
        setupMin: draft.setupMin,
        teardownMin: draft.teardownMin,
        resourceId: draft.resourceId,
        ...(draft.recurrenceRule ? { recurrenceRule: draft.recurrenceRule } : {}),
        ...(draft.notes ? { notes: draft.notes } : {}),
        ...(draft.reminderMin !== undefined ? { reminderMin: draft.reminderMin } : {}),
      })
      created.push(task.id)
    }
    const moved = dayChange?.moved.length ?? 0
    const count = drafts.length
    // "Agrega a pendientes que…": quedó en tus pendientes y además con hora en la semana.
    const toPendingList = count > 0 && isListPhrase(lastPhrase) && drafts.every((draft) => draft.scheduledAt)
    stopEditListening()
    playCue('guardado')
    // Si se capturó hablando, AORA confirma en voz alta (docs/15-voz.md §5), después del sonido.
    if ((mode === 'voz' || fromAssistant.current) && useAppStore.getState().voiceReplies) {
      const line = toPendingList
        ? 'guardado-semana'
        : confirmationLine(drafts.map((draft) => ({ title: draft.title, scheduledAt: draft.scheduledAt })))
      window.setTimeout(() => speakLine(line), AFTER_CUE_MS + 150)
    }
    fromAssistant.current = false
    onClose()
    toast({
      message: toPendingList
        ? `Listo, lo dejé en tus pendientes y ${count === 1 ? 'lo' : 'los'} agendé ${count === 1 && drafts[0].scheduledAt ? whenText(toDate(drafts[0].scheduledAt)) : 'en la semana'}. Puedes verlo en tu calendario.`
        : (count === 0 ? 'Guardé lo que me dijiste' : count === 1 ? 'Guardé 1 tarea' : `Guardé ${count} tareas`) +
        (moved ? ` y moví ${moved === 1 ? '1 tarea' : `${moved} tareas`} que quedaban fuera` : ''),
      actionLabel: 'Deshacer',
      durationMs: 8000,
      onAction: () => {
        const state = useAppStore.getState()
        for (const id of created) state.removeTask(id)
        dayChange?.undo()
        if (updates.length > 0) useAppStore.setState(snapshot)
        toast({ message: 'Deshice lo que guardé' })
      },
    })
  }

  /** Lo que no tiene hueco o no quieres agendar aún: a Pendientes sin hora. */
  const sendToPending = () => {
    setDrafts((current) => current.map((item) => ({ ...item, scheduledAt: null })))
  }

  // ── Cambios por voz antes de guardar ─────────────────────────────────────────

  const draftAsTask = (draft: Draft, patch: Partial<Task> = {}): Task => ({
    id: draft.id,
    title: draft.title,
    category: draft.category,
    priority: draft.priority,
    status: 'programada',
    durationMin: draft.durationMin,
    scheduledAt: draft.scheduledAt,
    deadline: draft.deadline,
    locked: false,
    source: 'voz',
    placeId: draft.placeId,
    attendance: draft.attendance,
    setupMin: draft.setupMin,
    teardownMin: draft.teardownMin,
    resourceId: draft.resourceId,
    ...patch,
  })

  /** Aplica un cambio a la propuesta. Devuelve qué se hizo, para mostrarlo. */
  const applyDraftEdit = (edit: Exclude<DraftEdit, { kind: 'confirm' | 'cancel' | 'unknown' }>): string => {
    const current = drafts
    const picked = current.filter((draft) => 'ids' in edit && edit.ids.includes(draft.id))
    const name = (list: Draft[]) => (list.length === 1 ? `«${list[0].title}»` : `${list.length} tareas`)
    switch (edit.kind) {
      case 'remove':
        setDrafts(current.filter((draft) => !edit.ids.includes(draft.id)))
        return `Quité ${name(picked)}.`
      case 'pending':
        setDrafts(
          current.map((draft) =>
            edit.ids.includes(draft.id) ? { ...draft, scheduledAt: null, explanation: 'La mandaste a Pendientes, sin hora.' } : draft,
          ),
        )
        return `Mandé ${name(picked)} a Pendientes.`
      case 'duration':
        setDrafts(current.map((draft) => (edit.ids.includes(draft.id) ? { ...draft, durationMin: edit.minutes } : draft)))
        return `Ahora ${picked.length === 1 ? 'dura' : 'duran'} ${edit.minutes >= 60 ? `${edit.minutes / 60} h` : `${edit.minutes} min`}.`
      case 'notes': {
        setDrafts(
          current.map((draft) =>
            draft.id === edit.id ? { ...draft, notes: draft.notes ? `${draft.notes.replace(/[.\s]+$/, '')}. ${edit.text}` : edit.text } : draft,
          ),
        )
        return 'Lo puse en la descripción.'
      }
      case 'rename': {
        const before = current.find((draft) => draft.id === edit.id)
        setDrafts(current.map((draft) => (draft.id === edit.id ? { ...draft, title: edit.title } : draft)))
        return `«${before?.title ?? ''}» ahora se llama «${edit.title}».`
      }
      case 'move': {
        const now = new Date()
        // El día que dice manda sobre la fecha límite que se entendió antes ("mañana tengo que…").
        const deadlineFor = (draft: Draft, day: Date | null): string | null => {
          if (!day || !draft.deadline) return draft.deadline
          const endOfDay = atMinutes(startOfDay(day), 23 * 60 + 59)
          return toDate(draft.deadline) < endOfDay ? endOfDay.toISOString() : draft.deadline
        }
        // Con hora: justo ahí (el día que dijo, o el que ya tenía).
        if (edit.timeMin !== null) {
          const timeMin = edit.timeMin
          setDrafts(
            current.map((draft) => {
              if (!edit.ids.includes(draft.id)) return draft
              const day = edit.day ?? (draft.scheduledAt ? toDate(draft.scheduledAt) : now)
              const at = atMinutes(startOfDay(day), timeMin).toISOString()
              return {
                ...draft,
                scheduledAt: at,
                deadline: deadlineFor(draft, day),
                explanation: `La pusiste tú: ${formatTime(at)}.`,
                conflict: undefined,
              }
            }),
          )
          return `Moví ${name(picked)}.`
        }
        // Solo el día: el planeador busca hueco ese día, sin encimarse con las demás.
        const state = useAppStore.getState()
        const others = current.filter((draft) => !edit.ids.includes(draft.id) && draft.scheduledAt).map((draft) => draftAsTask(draft))
        const result = planCaptured(
          picked.map((draft) => ({
            task: draftAsTask(draft, { scheduledAt: null, deadline: deadlineFor(draft, edit.day) }),
            preferredDay: edit.day ? edit.day.toISOString() : null,
          })),
          [...visibleTasks(tasks, integrations), ...others],
          planContextFrom(state, now),
        )
        setDrafts(
          current.map((draft) => {
            if (!edit.ids.includes(draft.id)) return draft
            const placement = result.placements.find((entry) => entry.taskId === draft.id)
            return {
              ...draft,
              deadline: deadlineFor(draft, edit.day),
              scheduledAt: placement?.scheduledAt ?? null,
              explanation: placement?.explanation ?? 'Sin hueco ese día; queda en pendientes.',
              conflict: result.conflicts.find((entry) => entry.taskId === draft.id)?.reason,
            }
          }),
        )
        return `Moví ${name(picked)}.`
      }
    }
  }

  const voiceOn = () => useAppStore.getState().voiceReplies

  /** Lo que dijo como cambio: reglas sin IA; si no, Haiku con la frase original y el cambio. */
  /**
   * Se sale de la revisión sin guardar y le pasa a Aura lo que pidió en su lugar: Aura hace lo
   * que quieras siempre, no solo cambiar estas tareas.
   */
  const leaveFor = (request: string) => {
    stopEditListening()
    fromAssistant.current = false
    onClose()
    if (request) useVoiceStore.getState().handOff(request)
    else toast({ message: 'Va, no guardé nada' })
  }

  const handleEdit = async (heard: string) => {
    setEditHeard(heard)
    // "No era eso, …", "me entendiste mal", "olvídalo": fuera de la revisión y a lo nuevo.
    const redirect = parseRedirect(heard)
    if (redirect) {
      leaveFor(redirect.rest)
      return
    }
    const edit = parseDraftEdit(heard, drafts, new Date())
    if (edit.kind === 'confirm') {
      confirm()
      return
    }
    if (edit.kind === 'cancel') {
      onClose()
      return
    }
    if (edit.kind === 'unknown' || edit.kind === 'notes') {
      // No es un cambio a estas tareas pero sí algo que Aura sabe hacer ("muéstrame mi semana",
      // "mueve todo lo del martes a hoy", "¿qué tengo mañana?"): sale de la revisión y lo hace.
      const elsewhere = parseVoiceCommands(heard).some((intent) => !['capture', 'ai', 'unknown', 'empty', 'cancel', 'remove', 'clear', 'complete', 'undo'].includes(intent.kind))
      if (elsewhere) {
        leaveFor(heard)
        return
      }
    }
    if (edit.kind === 'notes') {
      setEditNote(applyDraftEdit(edit))
      setEditStatus('idle')
      playCue('listo')
      if (voiceOn()) window.setTimeout(() => speakLine('captura-descripcion', () => listenForEditRef.current()), AFTER_CUE_MS)
      else window.setTimeout(() => listenForEditRef.current(), AFTER_CUE_MS)
      return
    }
    if (edit.kind === 'unknown') {
      if (!lastPhrase) {
        setEditStatus('idle')
        setEditNote('No entendí el cambio. Dímelo de otra forma o toca la tarea para editarla.')
        playCue('duda')
        if (voiceOn()) window.setTimeout(() => speakLine('captura-no-entendi', () => listenForEditRef.current()), AFTER_CUE_MS)
        return
      }
      // Haiku vuelve a leer todo con el cambio; lo que se pidió antes va en la frase.
      setEditStatus('pensando')
      setEditNote(`Le pido a la IA: «${heard}»`)
      playCue('oido')
      const original = lastPhrase
      // Lo que ya platicó de la tarea no se pierde cuando la IA la vuelve a leer.
      const kept = drafts.length === 1 ? drafts[0].notes : undefined
      await run(`${original} — ${heard}`, true, { question: '¿Qué quieres cambiar de estas tareas?', answer: heard, original })
      if (kept) setDrafts((current) => (current.length === 1 && !current[0].notes ? [{ ...current[0], notes: kept }] : current))
      setLastPhrase(`${original}. ${heard}`)
      return
    }
    setEditNote(applyDraftEdit(edit))
    setLastPhrase((phrase) => (phrase ? `${phrase}. ${heard}` : phrase))
    setEditStatus('idle')
    playCue('listo')
    if (voiceOn()) window.setTimeout(() => speakLine('captura-cambiado', () => listenForEditRef.current()), AFTER_CUE_MS)
    else window.setTimeout(() => listenForEditRef.current(), AFTER_CUE_MS)
  }
  const handleEditRef = useRef(handleEdit)
  handleEditRef.current = handleEdit

  /** Escucha un cambio: termina tras EDIT_PAUSE_MS sin hablar; si no dice nada, deja de escuchar. */
  const listenForEdit = () => {
    stopEditListening()
    if (!speechSupported()) return
    setEditHeard('')
    let heard = ''
    const later = (fn: () => void, ms: number) => editTimers.current.push(window.setTimeout(fn, ms))
    let silence: number | undefined
    const finish = () => {
      const text = heard.trim()
      stopEditListening()
      if (text) void handleEditRef.current(text)
      else setEditStatus('idle')
    }
    const session = startSpeech({
      onText: (value) => {
        heard = value
        setEditHeard(value)
        window.clearTimeout(silence)
        silence = window.setTimeout(finish, EDIT_PAUSE_MS)
        editTimers.current.push(silence)
      },
      onError: () => {
        stopEditListening()
        setEditStatus('idle')
      },
      onEnd: () => {
        if (editSession.current !== session) return
        editSession.current = null
        finish()
      },
    })
    if (!session) return
    editSession.current = session
    setEditStatus('escuchando')
    playCue('escucha')
    later(() => {
      if (!heard && editSession.current === session) {
        stopEditListening()
        setEditStatus('idle')
      }
    }, EDIT_WAIT_MS)
  }
  const listenForEditRef = useRef(listenForEdit)
  listenForEditRef.current = listenForEdit

  /** Escucha la respuesta a "¿en qué vas a ir?"; si dice otra cosa, se toma como un cambio. */
  const listenForTrip = () => {
    stopEditListening()
    if (!speechSupported()) return
    let heard = ''
    let silence: number | undefined
    const listening = (on: boolean) => {
      const current = tripRef.current
      if (current?.step === 'pregunta') setTrip({ ...current, listening: on })
    }
    const finish = () => {
      const text = heard.trim()
      stopEditListening()
      listening(false)
      const chosen = text ? transportIn(text)[0] : undefined
      if (chosen) {
        void chooseTripRef.current(chosen).then(() => {
          if (voiceOn()) speakLine('viaje-listo', () => listenForEditRef.current())
          else listenForEditRef.current()
        })
      } else if (text) void handleEditRef.current(text)
      else setEditStatus('idle')
    }
    const session = startSpeech({
      onText: (value) => {
        heard = value
        window.clearTimeout(silence)
        silence = window.setTimeout(finish, EDIT_PAUSE_MS)
        editTimers.current.push(silence)
      },
      onError: () => {
        stopEditListening()
        listening(false)
      },
      onEnd: () => {
        if (editSession.current !== session) return
        editSession.current = null
        finish()
      },
    })
    if (!session) return
    editSession.current = session
    listening(true)
    playCue('escucha')
    editTimers.current.push(
      window.setTimeout(() => {
        if (!heard && editSession.current === session) {
          stopEditListening()
          listening(false)
        }
      }, EDIT_WAIT_MS),
    )
  }
  const listenForTripRef = useRef(listenForTrip)
  listenForTripRef.current = listenForTrip

  // Al mostrar la propuesta de algo dictado, Aura la presenta y se queda escuchando cambios.
  useEffect(() => {
    if (!open || phase !== 'revision' || reviewTick === 0) return
    if (outcome?.assistant || outcome?.blocked || outcome?.clarification || drafts.length === 0) return
    if (mode !== 'voz' && !fromAssistant.current) return
    // Primero "¿en qué vas a ir a la escuela?" si hace falta; luego, los cambios.
    const asking = tripRef.current?.step === 'pregunta' ? tripRef.current.place : null
    if (asking) {
      if (voiceOn()) speakLine(tripLineId(asking), () => listenForTripRef.current())
      else listenForTripRef.current()
    } else if (voiceOn()) speakLine(drafts.length === 1 ? 'captura-detalle' : 'captura-revisa', () => listenForEditRef.current())
    else listenForEditRef.current()
    return () => stopEditListening()
    // Solo una vez por propuesta nueva.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewTick])

  const quotaOut = outcome?.failure?.error === 'quota_exceeded'

  /** Las tareas que se van a guardar, para "Así queda tu semana". */
  const draftTasks: Task[] = drafts
    .filter((draft) => draft.scheduledAt)
    .map((draft) => ({
      id: draft.id,
      title: draft.title,
      category: draft.category,
      priority: draft.priority,
      status: 'programada',
      durationMin: draft.durationMin,
      scheduledAt: draft.scheduledAt,
      deadline: draft.deadline,
      locked: false,
      source: 'texto',
      placeId: draft.placeId,
      attendance: draft.attendance,
      setupMin: draft.setupMin,
      teardownMin: draft.teardownMin,
      resourceId: draft.resourceId,
    }))

  /** "Entendí: el coche no está disponible hasta el viernes; te levantas a las 06:00." */
  const understood =
    analysis && analysis.profileUpdates.length > 0
      ? `Entendí: ${analysis.profileUpdates.map((update) => describeProfileUpdate(update)).join('; ')}.`
      : null

  const assistant = outcome?.assistant ?? null
  const blocked = outcome?.blocked ?? null

  const footer =
    phase === 'revision' && (assistant || blocked) ? (
      <Button variant="secondary" fullWidth onClick={onClose}>
        Cerrar
      </Button>
    ) : phase === 'revision' && asksTripFirst ? null : phase === 'revision' ? (
      <Button variant="primary" fullWidth onClick={confirm}>
        {drafts.length > 1 ? `Guardar ${drafts.length}` : 'Guardar'}
      </Button>
    ) : phase === 'idle' && mode === 'texto' ? (
      <Button variant="primary" fullWidth onClick={() => void run(text, false)} disabled={text.trim().length === 0}>
        Interpretar
      </Button>
    ) : null

  return (
    <Sheet open={open} onClose={onClose} title="Capturar" footer={footer}>
      <div className="flex flex-col gap-5">
        {phase !== 'procesando' && phase !== 'revision' && (
          <div className="flex gap-2">
            <ModeButton
              active={mode === 'texto'}
              onClick={() => {
                stopDictation()
                setMode('texto')
                setPhase('idle')
              }}
              icon={<Keyboard size={14} aria-hidden="true" />}
              label="Texto"
            />
            <ModeButton
              active={mode === 'voz'}
              onClick={startDictation}
              icon={<Mic size={14} aria-hidden="true" />}
              label="Voz"
            />
          </div>
        )}

        {!online && phase !== 'revision' && (
          <p role="status" className="flex items-center gap-2 rounded-card border border-line px-3 py-2 text-aux text-muted">
            <WifiOff size={14} aria-hidden="true" />
            Sin conexión: entiendo lo básico sin internet.
          </p>
        )}

        {phase === 'idle' && mode === 'texto' && (
          <Field
            label="Dilo con tus palabras"
            hint="Puedes juntar varias tareas en una sola frase."
          >
            {(props) => (
              <Textarea
                {...props}
                rows={4}
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={DEMO_DICTATION}
              />
            )}
          </Field>
        )}

        {phase === 'idle' && mode === 'texto' && text.trim().length === 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="self-start"
            onClick={() => setText(DEMO_DICTATION)}
          >
            <Sparkles size={14} aria-hidden="true" />
            Usar la frase de ejemplo
          </Button>
        )}

        {phase === 'dictando' && (
          <div className="flex flex-col gap-4">
            <VoiceState text={text} source={voiceSource} onFinish={finishDictation} />
            {liveTitles.length > 0 && (
              <ul className="flex flex-col gap-2" aria-live="polite" aria-label="Lo que voy entendiendo">
                {liveTitles.map((title, index) => (
                  <li
                    key={`${title}-${index}`}
                    className="flex animate-fade-in items-center justify-between gap-3 rounded-card border border-line bg-surface px-3 py-2"
                  >
                    <span className="truncate text-aux text-text">{title}</span>
                    <span className="shrink-0 text-micro text-muted">entendiendo…</span>
                  </li>
                ))}
              </ul>
            )}
            <Button variant="primary" fullWidth onClick={finishDictation}>
              Listo, acomódalo
            </Button>
          </div>
        )}

        {phase === 'idle' && mode === 'voz' && (
          <div className="flex flex-col gap-3">
            {voiceError && (
              <p role="alert" className="text-aux text-warn">
                {voiceError}
              </p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button variant="primary" fullWidth onClick={startDictation}>
                <Mic size={16} aria-hidden="true" />
                Grabar otra vez
              </Button>
              <Button variant="secondary" fullWidth onClick={startDemo}>
                <Sparkles size={16} aria-hidden="true" />
                Usar la frase de demostración
              </Button>
            </div>
          </div>
        )}

        {phase === 'procesando' && (
          <div role="status" className="flex flex-col items-center gap-4 py-6">
            <motion.div
              animate={reduceMotion ? undefined : { rotate: 360 }}
              transition={{ duration: 1.4, repeat: Number.POSITIVE_INFINITY, ease: 'linear' }}
            >
              <CapacityRing value={28} size="md" showValue={false} decorative />
            </motion.div>
            <p className="text-body text-text">{stage === 'revisando' ? 'Revisando…' : STAGE_LABEL[stage]}</p>
            {stage === 'revisando' && (
              <>
                <p className="text-aux text-muted">{STAGE_LABEL.revisando}</p>
                <QuotaMeter compact />
                <Button size="sm" variant="ghost" onClick={cancelAI}>
                  Cancelar
                </Button>
              </>
            )}
            <p className="max-w-xs text-center text-aux text-muted">&ldquo;{text}&rdquo;</p>
          </div>
        )}

        {phase === 'revision' && blocked && (
          <div role="alert" className="flex flex-col gap-2">
            <p className="text-body text-warn">{blocked.message}</p>
            <p className="text-aux text-muted">
              {blocked.reason === 'too_long'
                ? 'Divide lo que tienes en frases más cortas.'
                : 'Cuéntame tareas, horarios o cambios de tu semana.'}
            </p>
          </div>
        )}

        {phase === 'revision' && assistant && <AssistantResult outcome={assistant} onDone={onClose} />}

        {/* "¿En qué vas a ir?" primero, sola: la tarea se muestra ya con el camino calculado. */}
        {phase === 'revision' && !blocked && !assistant && asksTripFirst && trip && (
          <TripQuestion
            trip={trip}
            prominent
            onChoose={(chosen) => void chooseTrip(chosen)}
            onAdjust={adjustTrip}
            onSkip={() => {
              stopEditListening()
              setTrip(null)
            }}
          />
        )}

        {phase === 'revision' && !blocked && !assistant && !asksTripFirst && (
          <div className="flex flex-col gap-3">
            {outcome && (
              <div className="flex flex-wrap items-center gap-2">
                {reviewing ? (
                  <p role="status" className="text-aux text-muted">
                    Aura lo está revisando…
                  </p>
                ) : (
                  <AIBadge kind={outcome.badge} />
                )}
                {!reviewing && outcome.model && <Chip>{outcome.model === 'claude-sonnet-5-5' ? 'Sonnet' : 'Haiku'}</Chip>}
              </div>
            )}
            {quotaOut && (
              <div role="status" className="flex flex-col gap-3 rounded-card border border-warn/40 bg-warnDim p-3">
                <p className="text-aux text-text">
                  Ya usaste tus frases con IA de hoy. Guardé lo que entendí; puedes editarlo o mandarlo a Pendientes.
                  Mañana tienes más.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={sendToPending}>
                    <Inbox size={14} aria-hidden="true" />A Pendientes
                  </Button>
                  <Link to="/planes" onClick={onClose} className="ml-auto text-aux text-text underline underline-offset-4">
                    Ver Pro
                  </Link>
                </div>
              </div>
            )}
            {outcome?.notice && !quotaOut && (
              <p role="status" className={cn('text-aux', outcome.badge === 'revisar' ? 'text-warn' : 'text-muted')}>
                {outcome.notice}
              </p>
            )}
            {trip && !asksTripFirst && <TripQuestion trip={trip} onChoose={(chosen) => void chooseTrip(chosen)} onAdjust={adjustTrip} />}
            {outcome?.clarification && (
              <div className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3">
                <p className="text-aux text-text">{outcome.clarification.question}</p>
                {outcome.clarification.options.length > 0 && (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Respuestas rápidas">
                    {outcome.clarification.options.map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => answerClarification(option)}
                        className="rounded-full border border-line px-3 py-1 text-aux text-text transition-colors duration-150 ease-out hover:border-accent"
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {understood && <p className="text-aux text-text">{understood}</p>}
            {drafts.length > 0 ? (
              <p className="text-aux text-muted">
                {drafts.length === 1
                  ? 'Entendí una tarea y la acomodé así:'
                  : `Entendí ${drafts.length} tareas y las acomodé así:`}
              </p>
            ) : (
              <p className="text-aux text-muted">No hay tareas nuevas; lo guardo al confirmar.</p>
            )}
            {drafts.length > 0 && speechSupported() && (
              <VoiceEditBar
                status={editStatus}
                heard={editHeard}
                note={editNote}
                single={drafts.length === 1}
                onListen={listenForEdit}
                onStop={() => {
                  stopEditListening()
                  setEditStatus('idle')
                }}
              />
            )}
            {drafts.map((draft) => (
              <ParsedTaskCard
                key={draft.id}
                draft={draft}
                warning={
                  draft.scheduledAt
                    ? findPresenceClash(
                        {
                          scheduledAt: draft.scheduledAt,
                          durationMin: draft.durationMin,
                          attendance: draft.attendance,
                          setupMin: draft.setupMin,
                          teardownMin: draft.teardownMin,
                        },
                        [
                          ...visibleTasks(tasks, integrations),
                          ...drafts
                            .filter((other) => other.id !== draft.id)
                            .map((other) => ({ ...other, status: 'programada' as const })),
                        ],
                        availability,
                      )
                    : null
                }
                review={draft.review}
                places={places}
                resources={resources}
                onChange={(patch) =>
                  setDrafts((current) =>
                    current.map((item) => (item.id === draft.id ? { ...item, ...patch } : item)),
                  )
                }
              />
            ))}
            {draftTasks.length > 0 && (
              <WeekImpact
                tasks={visibleTasks(tasks, integrations)}
                added={draftTasks}
                availability={availability}
                options={capacityOptions}
                onNavigate={onClose}
              />
            )}
            {outcome?.usedAI && <QuotaMeter compact />}
          </div>
        )}
      </div>
    </Sheet>
  )
}

/**
 * "¿Quieres cambiar algo? Dímelo": el micrófono para corregir la propuesta hablando antes de
 * guardarla ("todas para el lunes", "quita la de TikTok"). Aura la abre sola si se dictó.
 */
function VoiceEditBar({
  status,
  heard,
  note,
  single,
  onListen,
  onStop,
}: {
  status: EditStatus
  heard: string
  note: string | null
  single: boolean
  onListen: () => void
  onStop: () => void
}) {
  const listening = status === 'escuchando'
  const thinking = status === 'pensando'
  return (
    <div className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={listening ? onStop : onListen}
          disabled={thinking}
          aria-label={listening ? 'Dejar de escuchar' : 'Dime qué cambiar'}
          aria-pressed={listening}
          className={cn(
            'relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors duration-150 ease-out disabled:opacity-60',
            listening ? 'bg-accent text-ink' : 'border border-lineStrong text-text hover:border-accent hover:text-accent',
          )}
        >
          {listening && (
            <span
              aria-hidden="true"
              className="absolute -inset-1.5 animate-breathe rounded-full border-2 border-accent/60 motion-reduce:animate-none"
            />
          )}
          <Mic size={18} aria-hidden="true" />
        </button>
        <div className="flex min-w-0 flex-col" aria-live="polite">
          <p className="text-body text-text">
            {thinking
              ? 'Lo reviso con IA…'
              : listening
                ? heard || 'Te escucho…'
                : single
                  ? 'Cuéntame más de la tarea o ajusta el detalle'
                  : '¿Quieres cambiar algo? Dímelo'}
          </p>
          {!listening && !thinking && (
            <p className="text-micro text-muted">
              {single
                ? 'Lo que me platiques va a la descripción · «a las 5», «dura una hora», «listo»'
                : '«Todas para el lunes», «quita la de TikTok», «la primera a las 5», «listo»'}
            </p>
          )}
        </div>
      </div>
      {note && (
        <p role="status" className="text-aux text-muted">
          {note}
        </p>
      )}
    </div>
  )
}

function VoiceState({
  text,
  source,
  onFinish,
}: {
  text: string
  source: 'micro' | 'demo'
  onFinish: () => void
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface p-5">
      <button
        type="button"
        onClick={onFinish}
        aria-label="Terminar de dictar"
        className="relative my-2 flex h-20 w-20 items-center justify-center rounded-full bg-accent text-ink"
      >
        {/* Anillo que respira; con menos movimiento se queda fijo. */}
        <span
          aria-hidden="true"
          className="absolute -inset-2.5 animate-breathe rounded-full border-2 border-accent/70 motion-reduce:animate-none"
        />
        <Mic size={30} aria-hidden="true" />
      </button>
      <VoiceWave active className="h-10 w-full" bars={22} />
      <p className="min-h-[48px] text-center text-body text-text" aria-live="polite">
        {text || <span className="text-muted">Te escucho…</span>}
      </p>
      <p className="text-micro text-muted">
        {source === 'micro' ? 'Te escucho · toca el micrófono para terminar' : 'Frase de demostración: no se usa el micrófono.'}
      </p>
    </div>
  )
}

function ModeButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'flex flex-1 items-center justify-center gap-2 rounded-button border px-3 py-2 text-aux transition-colors duration-150 ease-out',
        active ? 'border-accent bg-accentDim text-text' : 'border-line text-muted hover:text-text',
      )}
    >
      {icon}
      {label}
    </button>
  )
}
