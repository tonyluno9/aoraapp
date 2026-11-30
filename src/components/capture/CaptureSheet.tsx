import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { Inbox, Keyboard, Mic, Pencil, Sparkles, WifiOff } from 'lucide-react'
import { Button, Chip, Field, Sheet, Textarea, useToast } from '@/components/ui'
import { CapacityRing } from '@/components/brand/CapacityRing'
import { planContextFrom, useAppStore, visibleTasks } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'
import { QuotaMeter } from '@/components/ui/QuotaMeter'
import { usePlanContext } from '@/lib/usePlanContext'
import { analyzePhrase } from '@/lib/parser'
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
import { formatTime } from '@/lib/dates'
import type { Task } from '@/lib/types'
import { cn } from '@/lib/cn'
import { speakLine } from '@/lib/voice/speak'
import { confirmationLine } from '@/lib/voice/confirmar'
import { ParsedTaskCard, type CaptureDraft } from './ParsedTaskCard'
import { VoiceWave } from './VoiceWave'

type Phase = 'idle' | 'dictando' | 'procesando' | 'revision'
type Mode = 'texto' | 'voz'

/** Campos del intérprete que la tarjeta no muestra pero la tarea sí guarda. */
type DraftExtras = Pick<
  Task,
  'placeId' | 'attendance' | 'setupMin' | 'teardownMin' | 'resourceId' | 'recurrenceRule'
>

function extrasOf(item: ParsedTask): DraftExtras {
  const extras: DraftExtras = {}
  if (item.placeId) extras.placeId = item.placeId
  if (item.attendance) extras.attendance = item.attendance
  if (item.setupMin !== undefined) extras.setupMin = item.setupMin
  if (item.teardownMin !== undefined) extras.teardownMin = item.teardownMin
  if (item.resourceId) extras.resourceId = item.resourceId
  if (item.recurrenceRule) extras.recurrenceRule = item.recurrenceRule
  return extras
}

type Draft = CaptureDraft & DraftExtras & { review?: ReviewField[] }

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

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
  const [adjusting, setAdjusting] = useState(false)
  const dictationTimer = useRef<number | null>(null)
  const speechSession = useRef<SpeechSession | null>(null)
  const transcript = useRef('')
  /** La captura la pidió el asistente de voz: al guardar, se confirma hablando. */
  const fromAssistant = useRef(false)
  const [voiceSource, setVoiceSource] = useState<'micro' | 'demo'>('micro')
  const [voiceError, setVoiceError] = useState<string | null>(null)
  // Cada interpretación lleva un número; si llega una más nueva o se cierra la hoja, la vieja se ignora.
  const runId = useRef(0)

  useEffect(() => {
    if (open) return
    setMode('texto')
    setPhase('idle')
    setText('')
    setDrafts([])
    setAnalysis(null)
    setOutcome(null)
    setLastPhrase('')
    aiController.current?.abort()
    setAdjusting(false)
    setVoiceError(null)
    runId.current += 1
    stopDictation()
  }, [open])

  useEffect(() => () => stopDictation(), [])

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
    if (needsAI(decision)) setStage('revisando')
    const routed = await routeCapture(phrase, deps, { clarification })
    if (id !== runId.current) return
    setOutcome(routed)
    setLastPhrase(clarification?.original ?? phrase)
    const analyzed = routed.analysis
    setAnalysis(analyzed)
    const parsed = analyzed.tasks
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
    const result = planCaptured(
      parsed.map((item) => ({
        task: asTask(item),
        preferredDay: item.preferredDay,
        afterId: routed.afterIds[item.id],
      })),
      tasks,
      planContextFrom({ ...state, ...preview }, now),
    )

    setDrafts(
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
          explanation: item.scheduledAt
            ? `Respetamos la hora que dijiste: ${formatTime(item.scheduledAt)}.`
            : (placement?.explanation ?? 'Sin hueco disponible; queda en pendientes.'),
          conflict: conflict?.reason,
          review: routed.review[item.id],
          ...extrasOf(item),
        }
      }),
    )
    setPhase('revision')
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
    const session = startSpeech({
      onText: (value) => {
        transcript.current = value
        setText(value)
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
          void runRef.current(heard, true)
          return
        }
        setPhase('idle')
        if (!failed) setVoiceError('No te escuché. Toca "Grabar otra vez" o usa la frase de demostración.')
      },
    })

    if (!session) {
      startDemo()
      return
    }
    speechSession.current = session
    setPhase('dictando')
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
      })
      created.push(task.id)
    }
    const updates = analysis?.profileUpdates ?? []
    if (updates.length > 0) applyProfileUpdates(updates)
    const count = drafts.length
    // Si se capturó hablando, AORA confirma en voz alta (docs/15-voz.md §5).
    if ((mode === 'voz' || fromAssistant.current) && useAppStore.getState().voiceReplies) {
      speakLine(confirmationLine(drafts.map((draft) => ({ title: draft.title, scheduledAt: draft.scheduledAt }))))
    }
    fromAssistant.current = false
    onClose()
    toast({
      message:
        count === 0 ? 'Guardé lo que me dijiste' : count === 1 ? 'Guardé 1 tarea' : `Guardé ${count} tareas`,
      actionLabel: 'Deshacer',
      durationMs: 8000,
      onAction: () => {
        const state = useAppStore.getState()
        for (const id of created) state.removeTask(id)
        if (updates.length > 0) useAppStore.setState(snapshot)
        toast({ message: 'Deshice lo que guardé' })
      },
    })
  }

  /** Lo que no tiene hueco o no quieres agendar aún: a Pendientes sin hora. */
  const sendToPending = () => {
    setDrafts((current) => current.map((item) => ({ ...item, scheduledAt: null })))
  }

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
    ) : phase === 'revision' ? (
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => setAdjusting((value) => !value)}>
          {adjusting ? 'Listo' : 'Ajustar'}
        </Button>
        <Button variant="primary" fullWidth onClick={confirm}>
          {drafts.length > 1 ? `Guardar ${drafts.length}` : 'Guardar'}
        </Button>
      </div>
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

        {phase === 'revision' && !blocked && !assistant && (
          <div className="flex flex-col gap-3">
            {outcome && (
              <div className="flex flex-wrap items-center gap-2">
                <AIBadge kind={outcome.badge} />
                {outcome.model && <Chip>{outcome.model === 'claude-sonnet-5-5' ? 'Sonnet' : 'Haiku'}</Chip>}
              </div>
            )}
            {quotaOut && (
              <div role="status" className="flex flex-col gap-3 rounded-card border border-warn/40 bg-warnDim p-3">
                <p className="text-aux text-text">
                  Ya usaste tus frases con IA de hoy. Guardé lo que entendí; puedes editarlo o mandarlo a Pendientes.
                  Mañana tienes más.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => setAdjusting(true)}>
                    <Pencil size={14} aria-hidden="true" />
                    Editar
                  </Button>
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
                adjusting={adjusting}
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
