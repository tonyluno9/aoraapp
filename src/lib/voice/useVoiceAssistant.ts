import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAppStore } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'
import { useVoiceStore } from '@/store/useVoiceStore'
import { speechSupported } from '@/lib/speech'
import { extractWake, foldSpeech, parseVoiceCommands, throughAura, type VoiceIntent } from './commands'
import { CLOUD_ENABLED } from '../cloud/mode'
import { startMicLevel } from './level'
import { canListenLocally, startListener } from './listener'
import { matchChoice, rememberTask, rememberUndo, resolveTask, runUndo, tasksToClear } from './actions'
import { CAN_DO, OFF_TOPIC, answerFor, answerRoute, routeForQuestion } from './answers'
import { askAura } from './auraAI'
import { atMinutes, dayKey, formatDuration, formatRelativeDay, formatTime, startOfDay, toDate } from '@/lib/dates'
import { speak, speakLine, stopSpeaking } from './speak'
import { isSpeaking } from './speechLevel'
import { RequestGate, splitWakes } from './wake'
import { playCue } from '../sounds'
import { applyDayChange, describeDayChange, findSlot, moveDayTasks, tidyDay } from '../dayChange'
import { describeProfileUpdate } from '../profile'
import { clearExpired, recordTurn } from './conversation'
import { applyMemoryChanges } from '../memory'
import { logActivity } from '@/store/useActivityStore'
import { scienceWarning } from '../science'
import { recommendSlots } from '../recommend'
import { describeGoal, goalProgress, parseGoal } from '../goals'
import { createGoal, removeGoal, setGoalStatus } from '../goalEngine'
import { TRIP_OPTIONS, needsTripMode, placeForActivity, saveTripMode, toPlace, tripSavedLine } from '../trips'
import { transportIn } from '../placesVoice'
import type { Place, Task } from '../types'
import { ALL_DAYS, mealsOf } from '../meals'
import { ordersToIntents, type AppOrder } from './orders'
import { bestTranscript, cloudListening, transcribe } from './transcribe'
import { confirmationQuestion, needsConfirmation } from './confirm'
import { isConfirmation } from './draftEdits'
import { placeDetails } from '../cloud/places'
import { useChatStore } from '@/store/useChatStore'
import { diffSnapshots, takeSnapshot, undoSnapshots, type Change, type Snapshot } from '../chat/changes'
import { runAgent, type AgentOutcome, type ChatStep } from '../chat/agent'
import { isChatPath } from '../chat/path'
import { ruleOf } from '../recurrence'
import { describeRule } from '../recurrenceLabel'
import { planParsed, savePlanned } from '../planParsed'
import { routeCapture } from '../ai/router'
import { currentRouterDeps } from '../ai/deps'
import { usePlacePicker } from '@/components/places/PlacePickerSheet'
import {
  AFTER_MEAL_MIN, GYM_TRAINING, WINDOW_IDEAL, gymBedBuffer, gymGoal, gymLateWarning, gymPlace, gymTipLine, nextStep, presetQuestion,
  type PresetAnswers,
} from '../presets'
import { CATALOG, catalogGoal, catalogPlace, catalogQuestion, catalogTipLine, catalogVariant, nextCatalogStep, type CatalogId } from '../presetCatalog'

/** Tras «Aura» sin pedido, cuánto espera antes de volver a esperar su nombre. */
const AWAKE_MS = 8000
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Silencio tras el pedido que basta para actuar, sin esperar a que el navegador cierre la frase. */
const SETTLE_MS = 900
/**
 * Silencio que espera cuando le dictan tareas (o algo para Haiku) antes de actuar. Al dictar se
 * hacen pausas para pensar y el navegador cierra la frase en cada una: actuar ahí corta el pedido
 * a la mitad ("mañana tengo que ir temprano…" y lo demás se perdía).
 */
const PATIENT_MS = 2000

/** Una orden corta se hace al instante; tareas y lo que va a Haiku esperan a que termine de hablar. */
function isQuickRequest(text: string, answeringChoice: boolean): boolean {
  if (answeringChoice) return true
  const intents = parseVoiceCommands(text)
  return intents.length > 0 && intents.every((intent) => !['capture', 'ai', 'unknown', 'empty'].includes(intent.kind))
}

/** Cuánto espera la respuesta a una pregunta suya. */
const CHOICE_MS = 12000
/**
 * Las preguntas de un preset (docs/19) no se quitan solas mientras piensas: duran 3 minutos o
 * hasta que contestas o dices "cancela".
 */
const PRESET_CHOICE_MS = 180_000
/** En el chat una pregunta sigue abierta más: los botones están en la conversación. */
const CHAT_CHOICE_MS = 15 * 60_000
/** Lo que se oye hasta este tiempo después de que Aura dejó de hablar es el eco de su voz. */
const ECHO_TAIL_MS = 700
const FEEDBACK_MS = 2600
/** Tras borrar, la pastilla con Deshacer se queda más. */
const UNDO_MS = 8000
/** Pedidos que cambian algo: van a "Lo que hizo Aura" (las metas las anota el motor). */
const CHANGES = new Set<VoiceIntent['kind']>([
  'move', 'remove', 'clear', 'complete', 'rename', 'postpone', 'reminder', 'shift', 'undo',
  'move-day', 'tidy-day', 'day-change', 'replan', 'theme', 'voice-replies', 'nudges', 'preset', 'app',
])

/** "el martes a las 18:00, el jueves a las 18:00 y 2 más". */
function sessionsList(tasks: Task[]): string {
  const sessions = tasks
    .slice(0, 3)
    .map((task) => `${toDate(task.scheduledAt as string).toLocaleDateString('es-MX', { weekday: 'long' })} a las ${formatTime(task.scheduledAt as string)}`)
  if (tasks.length > 3) return `${sessions.join(', ')} y ${tasks.length - 3} más`
  return sessions.length > 1 ? `${sessions.slice(0, -1).join(', ')} y ${sessions[sessions.length - 1]}` : (sessions[0] ?? '')
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState === 'visible')
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return visible
}

/** En desarrollo se puede probar el chat con un modelo de mentira: window.__aoraChat. */
const fakeStep = () => (import.meta.env.DEV ? (window as unknown as { __aoraChat?: ChatStep }).__aoraChat : undefined)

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
  const choiceTimer = useRef<number | undefined>(undefined)
  const feedbackTimer = useRef<number | undefined>(undefined)
  const listeningRef = useRef(false)
  const pendingWake = useRef(false)

  const voice = useVoiceStore.getState

  // En el chat (docs/20) todo pasa en la conversación: lo que contesta no te cambia de pantalla,
  // deja un "Ver" en su mensaje.
  const { pathname } = useLocation()
  const pathRef = useRef(pathname)
  pathRef.current = pathname
  const onChat = () => isChatPath(pathRef.current)
  const linkRef = useRef<string | null>(null)
  const go = (to: string) => {
    linkRef.current = to
    if (!onChat()) navigate(to)
  }
  /** Lo último se lo escribieron: contesta escrito, sin voz. */
  const typedRef = useRef(false)

  /** Lo muestra en la pastilla y, si la persona quiere, lo dice en voz alta. */
  const say = (message: string | null, options: { undo?: boolean; spoken?: string; ms?: number; fallbackLine?: string; lines?: string[]; changes?: Change[]; link?: string } = {}) => {
    window.clearTimeout(feedbackTimer.current)
    voice().setFeedback(message, options.undo)
    if (!message) return
    // La plática reciente, para que Haiku entienda "no, mejor a las 6" (docs/09 §4.4b).
    recordTurn('aura', message)
    const link = options.link ?? linkRef.current ?? undefined
    linkRef.current = null
    const undoId = options.undo ? voice().undoId : null
    useChatStore.getState().add({
      who: 'aura',
      text: message,
      ...(options.changes?.length ? { changes: options.changes.slice(0, 40) } : {}),
      ...(link ? { link } : {}),
      ...(undoId ? { undoId } : {}),
    })
    // Las respuestas largas se quedan lo que tarda leerlas; una pregunta, lo que espera respuesta.
    const readMs = options.ms ?? Math.max(options.undo ? UNDO_MS : FEEDBACK_MS, message.length * 65)
    feedbackTimer.current = window.setTimeout(() => voice().setFeedback(null), readMs)
    if (!useAppStore.getState().voiceReplies || typedRef.current) return
    // Frases grabadas (presets, docs/19): una tras otra, sin voz generada ni cuota.
    if (options.lines?.length) {
      const [first, ...rest] = options.lines
      const next = (ids: string[]) => (ids.length ? () => speakLine(ids[0], next(ids.slice(1))) : undefined)
      speakLine(first, next(rest))
      return
    }
    speak(options.spoken ?? message, undefined, { fallbackLine: options.fallbackLine })
  }

  // Una pregunta de Aura esperando respuesta ("¿Cambiar la app o anotarlo como tarea?").
  const pendingChoice = useRef<{
    options: Array<{ label: string; intent: VoiceIntent }>
    at: number
    ms: number
    /** Respuesta que no es una opción ("a las 7", "lunes y jueves"). */
    free?: (text: string) => VoiceIntent | null
    /** La pregunta, para repetirla si no se entendió la respuesta (presets). */
    prompt?: string
  } | null>(null)

  const statusBeforeAwake = useRef<ReturnType<typeof voice>['status'] | null>(null)
  const sleep = () => {
    // Con una pregunta de preset abierta sigue atenta (contestas sin decir "Aura") hasta que
    // contestes o se acabe su tiempo.
    const open = pendingChoice.current
    if (open?.free && Date.now() - open.at < open.ms) {
      voice().setTranscript('')
      window.clearTimeout(awakeTimer.current)
      awakeTimer.current = window.setTimeout(sleep, open.ms - (Date.now() - open.at))
      return
    }
    awakeRef.current = null
    window.clearTimeout(awakeTimer.current)
    voice().setTranscript('')
    if (listeningRef.current) voice().setStatus('esperando')
    // Sin micrófono (contestó tocando o escribiendo): vuelve al estado de antes, para que se vea
    // lo que dice Aura en vez de "te escucho".
    else if (voice().status === 'atento' && statusBeforeAwake.current) voice().setStatus(statusBeforeAwake.current)
  }

  /** Atenta a un pedido. `cue`: suena "te escucho" (no tras una pregunta suya, que ya habla). */
  const beAwake = (segment: number | null, cue = true) => {
    if (cue) playCue('escucha')
    if (voice().status !== 'atento') statusBeforeAwake.current = voice().status
    awakeRef.current = { segment }
    voice().setTranscript('')
    voice().setStatus('atento')
    window.clearTimeout(awakeTimer.current)
    awakeTimer.current = window.setTimeout(sleep, AWAKE_MS)
  }

  /** Deja la pregunta abierta: opciones en la pastilla y el micrófono atento sin decir «Aura». */
  const holdChoice = (
    options: Array<{ label: string; intent: VoiceIntent }>,
    free?: (text: string) => VoiceIntent | null,
    ms = CHOICE_MS,
    prompt?: string,
  ) => {
    // En el chat la pregunta se queda a la vista: hay tiempo para leerla. El micrófono sí se
    // cansa de esperar a su hora.
    const openMs = onChat() ? Math.max(ms, CHAT_CHOICE_MS) : ms
    pendingChoice.current = { options, at: Date.now(), free, ms: openMs, prompt }
    voice().setChoices(options.map((option) => option.label))
    if (!typedRef.current) beAwake(null, false)
    window.clearTimeout(choiceTimer.current)
    choiceTimer.current = window.setTimeout(() => {
      pendingChoice.current = null
      voice().setChoices(null)
    }, openMs)
    window.clearTimeout(awakeTimer.current)
    awakeTimer.current = window.setTimeout(sleep, ms)
  }

  /**
   * Tras agendar algo en un lugar al que no sabe en qué vas, pregunta (docs/06 §1b): la respuesta
   * guarda el medio y calcula una vez cuánto tardas desde casa.
   */
  const withTripQuestion = (
    reply: { text: string; undo?: boolean },
    place: Place | undefined,
  ): { text: string; undo?: boolean; fallbackLine?: string } => {
    if (!needsTripMode(place)) return reply
    holdChoice(TRIP_OPTIONS.map((option) => ({ label: option.label, intent: { kind: 'trip-mode', placeId: place.id, mode: option.mode } })))
    const line = place.kind === 'escuela' || place.kind === 'trabajo' || place.kind === 'gimnasio' ? `viaje-${place.kind}` : 'viaje-otro'
    return { ...reply, text: `${reply.text} ¿En qué vas a ir ${toPlace(place)}?`, fallbackLine: line }
  }

  /** Hace un pedido y devuelve qué decir (o null si no hay nada que decir). */
  /** Termina el preset del gimnasio (docs/19): la meta, la hora, en qué va y el consejo. */
  const finishGym = (answers: PresetAnswers & Required<Pick<PresetAnswers, 'training' | 'perWeek'>>): Reply => {
    // "¿A qué hora comes?": se guarda como tu Comida de todos los días (docs/19), y así la ve
    // el recomendador y aparece en tu calendario.
    const lunchSaved = answers.lunchMin !== undefined && answers.lunchMin >= 0
    if (lunchSaved) {
      const lunch = answers.lunchMin as number
      useAppStore.getState().addFixedBlock({ label: 'Comida', days: ALL_DAYS, startMin: lunch, endMin: lunch + 60 })
    }
    const store = useAppStore.getState()
    const now = new Date()
    const spec = GYM_TRAINING[answers.training]
    const routine = answers.training === 'normal' ? 'gimnasio' : spec.label.toLowerCase()
    let gym = gymPlace(store.places)
    const addedPlace = !gym
    if (!gym) gym = store.addPlace({ name: 'Gimnasio', kind: 'gimnasio', radiusM: 150 })
    let preferredMin = answers.timeMin
    let why = ''
    if (preferredMin === undefined) {
      const rec = recommendSlots(
        'ir al gimnasio',
        {
          days: answers.days, count: answers.perWeek, durationMin: spec.sessionMin, bedBufferMin: gymBedBuffer(answers.training),
          afterMealMin: AFTER_MEAL_MIN, ideal: WINDOW_IDEAL[answers.window ?? 'recomienda'],
        },
        store,
        now,
      )
      const first = rec ? toDate(rec.slots[0]) : null
      preferredMin = rec?.timeMin ?? (first ? first.getHours() * 60 + first.getMinutes() : WINDOW_IDEAL[answers.window ?? 'recomienda'])
      why = rec?.why ?? ''
    }
    const warning = answers.timeMin !== undefined ? gymLateWarning(answers.timeMin, answers.training, store.profile) : null
    const created = createGoal(gymGoal(answers, preferredMin, gym.id))
    if (answers.mode) void saveTripMode(gym.id, answers.mode)
    rememberUndo(() => {
      created.undo()
      if (addedPlace && gym) useAppStore.getState().removePlace(gym.id)
      return `Quité tu rutina de ${routine}`
    })
    go('/metas')
    playCue('listo')
    const hh = `${String(Math.floor(preferredMin / 60)).padStart(2, '0')}:${String(preferredMin % 60).padStart(2, '0')}`
    const placed = created.plan.tasks.length
    const parts = [
      `Listo, tu rutina de ${routine}: ${answers.perWeek} días a la semana a las ${hh}, ${spec.sessionMin} min (${spec.sessions.map((session) => session.title.replace('Gimnasio · ', '')).join(' y ')}).`,
      placed ? `Esta semana: ${sessionsList(created.plan.tasks)}.` : 'Esta semana ya no hay huecos; empiezo la que viene.',
      why ? `Elegí esa hora porque ${why}.` : null,
      warning,
      'En cada sesión te dejé qué hacer.',
      lunchSaved ? 'Guardé tu hora de comida en tu horario; tus demás comidas las pones en Ajustes → Horario.' : null,
      addedPlace ? 'Agregué tu Gimnasio a tus lugares: ponle la dirección en Ajustes → Lugares y te digo a qué hora salir.' : null,
    ]
    return { text: parts.filter(Boolean).join(' '), undo: true, lines: warning ? [gymTipLine(answers.training), 'gym-aviso-tarde'] : [gymTipLine(answers.training)] }
  }

  type Reply = { text: string; undo?: boolean; spoken?: string; fallbackLine?: string; lines?: string[]; hold?: boolean }

  /** Termina un preset del catálogo (correr, fútbol, idioma, escuela; docs/19). */
  const finishCatalog = (id: CatalogId, answers: PresetAnswers): Reply => {
    const def = CATALOG[id]
    const variant = catalogVariant(id, answers)
    if (answers.lunchMin !== undefined && answers.lunchMin >= 0) {
      const lunch = answers.lunchMin
      useAppStore.getState().addFixedBlock({ label: 'Comida', days: ALL_DAYS, startMin: lunch, endMin: lunch + 60 })
    }
    const store = useAppStore.getState()
    const now = new Date()
    let place = catalogPlace(def, store.places)
    const addedPlace = Boolean(def.placeKind && !place)
    if (def.placeKind && !place) place = store.addPlace({ name: 'Escuela', kind: def.placeKind, radiusM: 150 })
    let preferredMin = answers.timeMin
    let why = ''
    if (preferredMin === undefined) {
      const activity = id === 'correr' ? 'correr' : id === 'futbol' ? 'jugar futbol' : id === 'idioma' ? `estudiar ${answers.language ?? 'ingles'}` : 'estudiar'
      const ideal = answers.window && answers.window !== 'recomienda' ? WINDOW_IDEAL[answers.window] : variant.ideal
      const rec = recommendSlots(
        activity,
        {
          days: answers.days ?? variant.days, count: answers.perWeek ?? variant.perWeek, durationMin: variant.sessionMin, bedBufferMin: def.bedBufferMin,
          ...(def.category === 'deporte' ? { afterMealMin: AFTER_MEAL_MIN } : {}),
          ...(ideal !== undefined ? { ideal } : {}),
        },
        store,
        now,
      )
      const first = rec ? toDate(rec.slots[0]) : null
      preferredMin = rec?.timeMin ?? (first ? first.getHours() * 60 + first.getMinutes() : (ideal ?? 18 * 60))
      why = rec?.why ?? ''
    }
    const created = createGoal(catalogGoal(id, answers, preferredMin, place?.id))
    if (answers.mode && place) void saveTripMode(place.id, answers.mode)
    rememberUndo(() => {
      created.undo()
      if (addedPlace && place) useAppStore.getState().removePlace(place.id)
      return `Quité tu plan de ${def.noun}`
    })
    const hh = `${String(Math.floor(preferredMin / 60)).padStart(2, '0')}:${String(preferredMin % 60).padStart(2, '0')}`
    const placed = created.plan.tasks.length
    const perWeek = answers.perWeek ?? variant.perWeek
    const parts = [
      `Listo, ${created.goal.title.toLowerCase().startsWith('estudiar') ? 'tu tiempo de estudio' : `tu plan: ${created.goal.title}`}, ${perWeek === 7 ? 'diario' : `${perWeek} días a la semana`} a las ${hh}.`,
      placed ? `Esta semana: ${sessionsList(created.plan.tasks)}.` : 'Esta semana ya no hay huecos; empiezo la que viene.',
      why ? `Elegí esa hora porque ${why}.` : null,
      'En cada sesión te dejé qué hacer.',
      answers.horario === 'foto' ? 'Ahora sube la foto de tu horario: te abrí Ajustes → Horario.' : null,
      addedPlace ? 'Agregué tu Escuela a tus lugares: ponle la dirección y te digo a qué hora salir.' : null,
    ]
    if (answers.horario === 'foto') navigate('/ajustes/horario?importar=1')
    else go('/metas')
    playCue('listo')
    return { text: parts.filter(Boolean).join(' '), undo: true, lines: [catalogTipLine(id, answers)] }
  }

  /**
   * Las órdenes que solo escribe Haiku (orders.ts, docs/04 §2c): editar una tarea, tus comidas,
   * tu sueño, tu horario, tus metas y tus lugares. Cada una se puede deshacer.
   */
  const runAppOrder = (order: AppOrder): Reply | null => {
    const store = useAppStore.getState()
    const findPlace = (name: string) =>
      placeForActivity(name, store.places) ?? store.places.find((item) => foldSpeech(item.name) === foldSpeech(name)) ??
      (/\bcasa\b/.test(foldSpeech(name)) ? store.places.find((item) => item.kind === 'casa') : undefined)
    const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
    switch (order.op) {
      case 'anota':
        // Lo nuevo se anota en la hoja de captura (Haiku lo vuelve a leer con la agenda).
        capture(order.text)
        return null
      case 'tarea': {
        const found = resolveTask(store.tasks, order.query)
        if (!found) return { text: `No encontré «${order.query}».` }
        const before = { durationMin: found.durationMin, category: found.category, priority: found.priority, notes: found.notes }
        const patch = { ...order.patch }
        if (patch.notes && found.notes) patch.notes = `${found.notes.replace(/[.\s]+$/, '')}. ${patch.notes}`
        store.updateTask(found.id, patch)
        rememberTask(found.id)
        rememberUndo(() => {
          useAppStore.getState().updateTask(found.id, before)
          return `Regresé «${found.title}» como estaba`
        })
        const what = patch.durationMin
          ? `ahora dura ${formatDuration(patch.durationMin)}`
          : patch.category
            ? `ahora es de ${patch.category}`
            : patch.priority
              ? `ahora tiene prioridad ${patch.priority}`
              : 'tiene descripción nueva'
        return { text: `Listo, «${found.title}» ${what}.`, undo: true }
      }
      case 'comidas': {
        const before = mealsOf(store.availability.fixedBlocks).map((block) => ({ label: block.label, startMin: block.startMin, durationMin: block.endMin - block.startMin }))
        store.setMeals(order.meals)
        rememberUndo(() => {
          useAppStore.getState().setMeals(before)
          return 'Regresé tus comidas como estaban'
        })
        return { text: `Listo, tus comidas: ${order.meals.map((meal) => `${meal.label.toLowerCase()} a las ${hhmm(meal.startMin)}`).join(', ')}.`, undo: true }
      }
      case 'sueno': {
        const before = { bedtimeMin: store.profile.bedtimeMin, wakeMin: store.profile.wakeMin }
        store.setProfile({
          ...(order.bedtimeMin !== undefined ? { bedtimeMin: order.bedtimeMin } : {}),
          ...(order.wakeMin !== undefined ? { wakeMin: order.wakeMin } : {}),
        })
        rememberUndo(() => {
          useAppStore.getState().setProfile(before)
          return 'Regresé tu horario de sueño'
        })
        const parts = [
          order.bedtimeMin !== undefined ? `te duermes a las ${hhmm(order.bedtimeMin)}` : null,
          order.wakeMin !== undefined ? `te levantas a las ${hhmm(order.wakeMin)}` : null,
        ].filter(Boolean)
        return { text: `Listo, ${parts.join(' y ')}. Protejo ese tiempo para que duermas.`, undo: true }
      }
      case 'horario': {
        const before = { days: store.availability.days, startMin: store.availability.startMin, endMin: store.availability.endMin }
        store.setAvailability({
          ...(order.days ? { days: order.days } : {}),
          ...(order.startMin !== undefined ? { startMin: order.startMin } : {}),
          ...(order.endMin !== undefined ? { endMin: order.endMin } : {}),
        })
        rememberUndo(() => {
          useAppStore.getState().setAvailability(before)
          return 'Regresé tu horario'
        })
        const range = order.startMin !== undefined && order.endMin !== undefined ? ` de ${hhmm(order.startMin)} a ${hhmm(order.endMin)}` : ''
        return { text: `Listo, tu horario${range} quedó guardado.`, undo: true }
      }
      case 'meta': {
        const words = foldSpeech(order.query).split(' ').filter((word) => word.length > 2)
        const goal = (store.profile.goals ?? []).find((item) => {
          const title = foldSpeech(`${item.title} ${item.sessionTitle}`)
          return words.length > 0 && words.every((word) => title.includes(word.replace(/s$/, '')))
        })
        if (!goal) return { text: `No encontré la meta «${order.query}».` }
        const snapshot = { goals: store.profile.goals, tasks: store.tasks }
        if (order.action === 'borra') removeGoal(goal.id)
        else setGoalStatus(goal.id, order.action === 'pausa' ? 'pausada' : 'activa')
        rememberUndo(() => {
          useAppStore.setState((state) => ({ tasks: snapshot.tasks, profile: { ...state.profile, goals: snapshot.goals } }))
          return `Regresé tu meta «${goal.title}»`
        })
        const verb = order.action === 'borra' ? 'Borré' : order.action === 'pausa' ? 'Pausé' : 'Reanudé'
        return { text: `${verb} tu meta «${goal.title}».`, undo: true }
      }
      case 'lugar': {
        const place = store.addPlace({ name: order.name, kind: order.kind, radiusM: 150 })
        rememberUndo(() => {
          useAppStore.getState().removePlace(place.id)
          return `Quité «${place.name}» de tus lugares`
        })
        return { text: `Agregué «${place.name}» a tus lugares. Ponle la dirección en Ajustes → Lugares para calcular el camino.`, undo: true }
      }
      case 'viaje': {
        const place = findPlace(order.place)
        if (!place) return { text: `No encontré el lugar «${order.place}».` }
        return run({ kind: 'trip-mode', placeId: place.id, mode: order.mode })
      }
      case 'direccion': {
        // "Mi gimnasio es el Smart Fit de Insurgentes": se abre "¿Es este lugar?" con el mapa
        // (PlacePickerSheet), con lo que encontró el buscador; eliges y ajustas el punto.
        const place = findPlace(order.place)
        if (!place) return { text: `No encontré el lugar «${order.place}». Dime primero cómo se llama, por ejemplo «agrega mi gimnasio».` }
        usePlacePicker.getState().open(place.id, order.query)
        return { text: `Busqué «${order.query}». ¿Es este lugar? Elige en el mapa y lo guardo.`, lines: ['lugar-es-este'] }
      }
      case 'direccion-elegida': {
        void (async () => {
          const details = await placeDetails(order.suggestionId, order.token)
          if (!details) {
            say('No pude guardar esa dirección. Inténtalo en Ajustes → Lugares.', { lines: ['lugar-sin-direccion'] })
            return
          }
          const current = useAppStore.getState()
          const place = current.places.find((item) => item.id === order.placeId)
          if (!place) return
          const before = { address: place.address, lat: place.lat, lng: place.lng }
          current.updatePlace(place.id, { address: details.address, lat: details.lat, lng: details.lng })
          rememberUndo(() => {
            useAppStore.getState().updatePlace(place.id, before)
            return `Regresé la dirección de «${place.name}»`
          })
          // Con dirección, Maps ya puede calcular cuánto tardas (una vez) si sabe en qué vas.
          if (place.mode) void saveTripMode(place.id, place.mode)
          say(`Listo, guardé la dirección de «${place.name}»: ${details.address}.`, { lines: ['lugar-direccion-lista'], undo: true })
        })()
        return null
      }
    }
  }

  const run = (intent: VoiceIntent): Reply | null => {
    const store = useAppStore.getState()
    const notFound = (query: string): { text: string } | null => {
      const message = query ? `No encontré «${query}». Dime cómo se llama la tarea.` : 'No sé de qué tarea me hablas. Dime su nombre.'
      // "Cambia mi turno del miércoles": no hay tarea "turno", pero Haiku ve la agenda y sabe que
      // es "Trabajo en la cafetería". Una sola vez por pedido; sin IA, el aviso de siempre.
      const heard = heardRef.current
      if (heard) {
        heardRef.current = null
        void askAI({ kind: 'ai', text: heard, fallback: { kind: 'say', text: message } })
        return null
      }
      return { text: message }
    }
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
        // "Borra todas las tareas": ¿solo las que vienen o también las que ya pasaron?
        if (intent.all && intent.past === undefined) {
          const now = new Date()
          const coming = tasksToClear(store.tasks, now, { week: true, pending: true, future: true, past: false }).length
          const past = tasksToClear(store.tasks, now, { week: false, pending: false, past: true }).length
          if (!coming && !past) return { text: 'No tienes tareas que borrar' }
          holdChoice(
            [
              { label: `Solo las que vienen (${coming})`, intent: { kind: 'clear', week: true, pending: true, all: true, future: true, past: false } },
              { label: `Todas, también las pasadas (${coming + past})`, intent: { kind: 'clear', week: true, pending: true, all: true, future: true, past: true } },
              { label: 'No borres nada', intent: { kind: 'say', text: 'Va, no cambié nada.' } },
            ],
            (text) => {
              const folded = foldSpeech(text)
              if (/\b(?:pasadas|todas|todo|tambien|absolutamente)\b/.test(folded) && !/\bsolo\b/.test(folded)) {
                return { kind: 'clear', week: true, pending: true, all: true, future: true, past: true }
              }
              if (/\b(?:que vienen|futuras|siguientes|solo)\b/.test(folded)) return { kind: 'clear', week: true, pending: true, all: true, future: true, past: false }
              if (/^(?:no|nada|cancela|mejor no)\b/.test(folded)) return { kind: 'say', text: 'Va, no cambié nada.' }
              return null
            },
            PRESET_CHOICE_MS,
          )
          playCue('duda')
          return {
            text: `¿Borro solo las que vienen (${coming}) o también las que ya pasaron (${past})?`,
            lines: ['borrar-cuales'],
            hold: true,
          }
        }
        const doomed = tasksToClear(store.tasks, new Date(), intent)
        const where = intent.dateISO
          ? `de ${formatRelativeDay(toDate(`${intent.dateISO}T12:00:00`)).toLowerCase()}`
          : intent.past
            ? 'de tu semana y tus pendientes, también las que ya pasaron'
            : intent.future
              ? 'de tu semana y tus pendientes'
              : intent.week && intent.pending
            ? 'de tu semana y tus pendientes'
            : intent.week
              ? 'de tu semana'
              : 'pendientes'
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
        if (!found) {
          // "Pon la lavadora mañana": no había tarea con ese nombre, así que es algo nuevo.
          if (intent.kind === 'move' && intent.captureIfMissing) {
            playCue('oido')
            capture(intent.captureIfMissing)
            return null
          }
          return notFound(intent.query)
        }
        rememberTask(found.id)
        const before = found.scheduledAt
        const base = before ? toDate(before) : null
        let at: Date
        if (intent.kind === 'postpone') {
          at = new Date((base ?? new Date()).getTime() + intent.minutes * 60000)
        } else {
          const day = intent.dateISO ? toDate(`${intent.dateISO}T00:00:00`) : startOfDay(base ?? new Date())
          if (intent.timeMin !== null) {
            // Una hora dicha se respeta tal cual.
            at = atMinutes(day, intent.timeMin)
          } else {
            // "En la tarde", "después del entrenamiento" o solo el día: el primer hueco que no
            // choque con su horario, sus bloques ni otras tareas.
            const same = base ? base.getHours() * 60 + base.getMinutes() : 9 * 60
            at = findSlot(found, day, store, { part: intent.part, after: intent.after, prefer: intent.part || intent.after ? null : same })
          }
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
        // Si la hora que pidió va contra la ciencia del sueño, se respeta pero se avisa (docs/18).
        const warning = scienceWarning({ ...found, scheduledAt: at.toISOString() }, store.profile.bedtimeMin)
        return { text: `Moví «${found.title}» ${when} a las ${formatTime(at)}${warning ? `. ${warning}` : ''}`, undo: true }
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
      case 'answer': {
        // Además de decirlo, abre donde se ve: el día, Pendientes, el calendario, Sueño…
        const to = answerRoute(intent)
        if (to) go(to)
        return { text: answerFor(intent, store), fallbackLine: 'respuesta-en-pantalla' }
      }
      case 'day-change': {
        // Cambia el día y vuelve a acomodar lo que quedó fuera; dice qué movió y se puede deshacer.
        const result = applyDayChange(intent.updates)
        rememberUndo(() => {
          result.undo()
          return 'Regresé tu día como estaba'
        })
        const first = intent.updates[0]
        if (first && 'date' in first) go(`/dia/${first.date}`)
        const what = intent.updates.map((update) => describeProfileUpdate(update)).join('; ')
        playCue('listo')
        return { text: `Listo: ${what}. ${describeDayChange(result)}`, undo: true, fallbackLine: 'respuesta-en-pantalla' }
      }
      case 'replan': {
        // "No las cambies para el martes, regrésalas a hoy y ponlas cuando esté disponible, me
        // levanto a las 10": sin IA. Regresa las tareas, aplica la hora y re-acomoda lo que cae fuera.
        // De dónde: el día dicho que de verdad tiene tareas (al dictar se corrige: "las del lunes
        // para martes, perdón…"); si ninguno, solo se re-acomoda el día a donde las lleva.
        const hasTasks = (iso: string) =>
          store.tasks.some((task) => task.scheduledAt && dayKey(task.scheduledAt) === iso && task.status !== 'completada' && !task.externalOrigin)
        const from = intent.fromISO && hasTasks(intent.fromISO) ? intent.fromISO : intent.fromCandidates?.find(hasTasks)
        if (intent.toISO && (from || intent.updates.length)) {
          const toISO = intent.toISO
          const back = from ? moveDayTasks(from, toISO) : null
          const day = applyDayChange(intent.updates, new Date(), [toISO])
          rememberUndo(() => {
            day.undo()
            back?.undo()
            return 'Regresé todo como estaba'
          })
          go(`/dia/${toISO}`)
          playCue('listo')
          const toLabel = formatRelativeDay(toDate(`${toISO}T12:00:00`)).toLowerCase()
          const what = intent.updates.length ? ` ${capitalize(intent.updates.map((update) => describeProfileUpdate(update)).join('; '))}.` : ''
          const moved =
            back && from
              ? `Pasé ${back.moved.length === 1 ? 'una tarea' : `${back.moved.length} tareas`} de ${formatRelativeDay(toDate(`${from}T12:00:00`)).toLowerCase()} a ${toLabel}.`
              : ''
          const fixed = day.moved.length ? ` ${describeDayChange(day).replace(/^Moví/, 'Acomodé')}` : ' Todo cabe después de esa hora.'
          return { text: `Listo. ${moved}${what}${fixed}`.replace(/\s+/g, ' ').trim(), undo: true, fallbackLine: 'respuesta-en-pantalla' }
        }
        // Lo del día se aplica ya y re-acomoda lo que quedó fuera; lo demás lo reorganiza el
        // asistente de la semana con IA y propone los cambios para aplicarlos.
        let before = ''
        if (intent.updates.length) {
          const result = applyDayChange(intent.updates)
          rememberUndo(() => {
            result.undo()
            return 'Regresé tu día como estaba'
          })
          before = `${capitalize(intent.updates.map((update) => describeProfileUpdate(update)).join('; '))}. `
        }
        askAssistant(intent.text)
        navigate('/semana')
        playCue('oido')
        return { text: `${before}Lo reviso en tu semana y te propongo cómo acomodarlas.`, fallbackLine: 'respuesta-en-pantalla' }
      }
      case 'goal': {
        // Una meta que avanza sola (docs/17 §3.3): se crea y se agenda lo de esta semana ya.
        const parsedGoal = parseGoal(intent.text)
        if (!parsedGoal) {
          playCue('duda')
          return { text: 'No entendí qué meta es. Dime algo como "quiero ir al gym 3 veces por semana".' }
        }
        // Lo que recomendó Aura (días y hora) manda sobre lo que se lee del texto.
        const draft = {
          ...parsedGoal,
          ...(intent.days?.length ? { days: intent.days, perWeek: intent.days.length } : {}),
          ...(intent.preferredMin !== undefined ? { preferredMin: intent.preferredMin } : {}),
        }
        const goalPlace = placeForActivity(`${draft.title} ${draft.sessionTitle}`, store.places)
        if (goalPlace) Object.assign(draft, { placeId: goalPlace.id })
        const created = createGoal(draft)
        rememberUndo(() => {
          created.undo()
          return `Quité la meta ${draft.title}`
        })
        go('/metas')
        playCue('listo')
        const sessions = created.plan.tasks
          .slice(0, 3)
          .map((task) => `${toDate(task.scheduledAt as string).toLocaleDateString('es-MX', { weekday: 'long' })} a las ${formatTime(task.scheduledAt as string)}`)
        const placed = created.plan.tasks.length
        const list =
          placed > 3
            ? `${sessions.join(', ')} y ${placed - 3} más`
            : sessions.length > 1
              ? `${sessions.slice(0, -1).join(', ')} y ${sessions[sessions.length - 1]}`
              : sessions[0]
        const reply = {
          text: `Listo, tu meta: ${describeGoal(created.goal)}. ${
            placed ? `Ya te agendé ${placed === 1 ? 'una sesión' : `${placed} sesiones`}: ${list}.` : 'Esta semana ya no hay huecos; la empiezo la que viene.'
          } Cada semana acomodo las que falten.`,
          undo: true,
          fallbackLine: 'respuesta-en-pantalla',
        }
        return needsTripMode(goalPlace) ? withTripQuestion(reply, goalPlace) : reply
      }
      case 'recommend': {
        // La mejor hora según la ciencia y tu agenda, sin IA (docs/18); luego pregunta si la deja.
        const rec = recommendSlots(intent.activity, { days: intent.days, count: intent.count }, store, new Date())
        if (!rec) {
          playCue('duda')
          return { text: `Esta semana no encontré un hueco para «${intent.activity}» que no choque con nada y te deje dormir bien.` }
        }
        const weekday = (iso: string) => toDate(iso).toLocaleDateString('es-MX', { weekday: 'long' })
        const join = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}` : items[0])
        const when =
          rec.timeMin !== null
            ? `${join(rec.slots.map(weekday))} a las ${formatTime(rec.slots[0])}`
            : join(rec.slots.map((slot) => `${weekday(slot)} a las ${formatTime(slot)}`))
        const first = toDate(rec.slots[0])
        const weekdays = Array.from(new Set(rec.slots.map((slot) => toDate(slot).getDay())))
        return run({
          kind: 'clarify',
          question: `Te recomiendo ${when} (${formatDuration(rec.durationMin)}): ${rec.why}. ¿Te lo dejo así cada semana?`,
          options: [
            {
              label: 'Sí, cada semana',
              intent: {
                kind: 'goal',
                text: `meta: ${rec.title} ${rec.slots.length} veces por semana ${rec.durationMin} minutos`,
                days: weekdays,
                preferredMin: rec.timeMin ?? first.getHours() * 60 + first.getMinutes(),
              },
            },
            { label: 'Solo esta semana', intent: { kind: 'add-sessions', title: rec.title, category: rec.category, durationMin: rec.durationMin, slots: rec.slots } },
            { label: 'No', intent: { kind: 'cancel' } },
          ],
        })
      }
      case 'add-sessions': {
        const sessionPlace = placeForActivity(intent.title, store.places)
        const created = intent.slots.map(
          (slot) =>
            store.addTask({
              title: intent.title, category: intent.category, priority: 'media', status: 'programada', durationMin: intent.durationMin,
              scheduledAt: slot, deadline: null, locked: false, source: 'voz',
              ...(sessionPlace ? { placeId: sessionPlace.id } : {}),
            }).id,
        )
        rememberUndo(() => {
          const current = useAppStore.getState()
          for (const id of created) current.removeTask(id)
          return 'Quité lo que agendé'
        })
        go('/semana')
        playCue('listo')
        return withTripQuestion(
          {
            text: `Listo, te agendé «${intent.title}» ${intent.slots.length === 1 ? 'una vez' : `${intent.slots.length} veces`} esta semana.`,
            undo: true,
          },
          sessionPlace,
        )
      }
      case 'app':
        return runAppOrder(intent.order)
      case 'preset': {
        // "Quiero empezar a ir al gimnasio" (docs/19): una pregunta a la vez, grabada. Correr,
        // fútbol, idiomas y escuela usan el catálogo (presetCatalog.ts).
        const hasMeals = mealsOf(store.availability.fixedBlocks).length > 0
        const gym = intent.preset === 'gimnasio'
        const catalogId = intent.preset as CatalogId
        const step = gym ? nextStep(intent.answers, store.places, hasMeals) : nextCatalogStep(catalogId, intent.answers, store.places, hasMeals)
        if (!step) {
          if (!gym) return finishCatalog(catalogId, intent.answers)
          const { training, perWeek } = intent.answers
          if (training && perWeek) return finishGym({ ...intent.answers, training, perWeek })
          return null
        }
        const question = gym ? presetQuestion(step, intent.answers) : catalogQuestion(catalogId, step, intent.answers)
        const toIntent = (patch: PresetAnswers): VoiceIntent => ({ kind: 'preset', preset: intent.preset, answers: { ...intent.answers, ...patch } })
        holdChoice(
          question.options.map((option) => ({ label: option.label, intent: toIntent(option.patch) })),
          (text) => {
            const patch = question.parse(text)
            return patch ? toIntent(patch) : null
          },
          PRESET_CHOICE_MS,
          question.text,
        )
        return { text: question.text, lines: [question.line], hold: true }
      }
      case 'trip-mode': {
        const place = store.places.find((item) => item.id === intent.placeId)
        if (!place) return { text: 'Ya no encuentro ese lugar.' }
        playCue('listo')
        voice().setFeedback('Calculando cuánto tardas…')
        void saveTripMode(place.id, intent.mode).then((result) => say(tripSavedLine(place, intent.mode, result), { fallbackLine: 'viaje-listo' }))
        return null
      }
      case 'nudges': {
        // Qué tanto avisa Aura por su cuenta (docs/17 §3.4).
        useAppStore.getState().setProfile({ auraNudges: intent.level })
        playCue('listo')
        const said: Record<typeof intent.level, string> = {
          apagado: 'Listo, ya no te aviso nada por mi cuenta. Tus recordatorios siguen igual.',
          poco: 'Listo, te aviso poco: solo si mañana no te cabe todo y lo más importante.',
          normal: 'Listo, te aviso lo normal: seguimientos, tu día de mañana y tus metas.',
          mucho: 'Listo, te aviso más: también te recuerdo empezar lo largo.',
        }
        return { text: said[intent.level] }
      }
      case 'goals': {
        go('/metas')
        const active = (store.profile.goals ?? []).filter((goal) => goal.status === 'activa')
        if (!active.length) return { text: 'Aún no tienes metas. Dime, por ejemplo, "quiero ir al gym 3 veces por semana".' }
        const now = new Date()
        return {
          text: active
            .slice(0, 3)
            .map((goal) => `${goal.title}: ${goalProgress(goal, store.tasks, now).line}`)
            .join('. '),
          fallbackLine: 'respuesta-en-pantalla',
        }
      }
      case 'tidy-day': {
        // "Acomódame hoy": lo que ya pasó sin hacerse o se encima va a sus horas libres; sin IA.
        const result = tidyDay(intent.dateISO)
        const label = formatRelativeDay(toDate(`${intent.dateISO}T12:00:00`)).toLowerCase()
        go(`/dia/${intent.dateISO}`)
        if (!result.moved.length) {
          const left = store.tasks.some(
            (task) => task.scheduledAt && dayKey(task.scheduledAt) === intent.dateISO && task.status !== 'completada',
          )
          return { text: left ? `Tu día de ${label} ya está acomodado: nada se encima y nada quedó atrás.` : `No tienes tareas ${label} que acomodar.` }
        }
        rememberUndo(() => {
          result.undo()
          return `Regresé ${label} como estaba`
        })
        playCue('listo')
        return {
          text: describeDayChange(result).replace(/^Moví/, 'Acomodé'),
          undo: true,
          fallbackLine: 'respuesta-en-pantalla',
        }
      }
      case 'move-day': {
        // Todo un día a otro, a la misma hora; se puede deshacer.
        const result = moveDayTasks(intent.fromISO, intent.toISO)
        const fromLabel = formatRelativeDay(toDate(`${intent.fromISO}T12:00:00`)).toLowerCase()
        const toLabel = formatRelativeDay(toDate(`${intent.toISO}T12:00:00`)).toLowerCase()
        if (!result.moved.length) return { text: `No tenías tareas ${fromLabel} para mover.` }
        rememberUndo(() => {
          result.undo()
          return `Regresé las tareas a ${fromLabel}`
        })
        go(`/dia/${intent.toISO}`)
        playCue('listo')
        const list = result.moved.slice(0, 3).map((move) => `${move.title} a las ${formatTime(move.to as string)}`)
        const more = result.moved.length > 3 ? ` y ${result.moved.length - 3} más` : ''
        const names = list.length > 1 ? `${list.slice(0, -1).join(', ')} y ${list[list.length - 1]}` : list[0]
        const count = result.moved.length === 1 ? 'una tarea' : `${result.moved.length} tareas`
        // Las que ya habían pasado (o chocaban) van al siguiente hueco libre: se dice.
        const how = !result.shifted
          ? 'a la misma hora'
          : result.shifted === result.moved.length
            ? 'en tus siguientes horas libres'
            : 'a la misma hora, y las que ya no cabían en tus siguientes horas libres'
        return {
          text: `Listo: pasé ${count} de ${fromLabel} a ${toLabel}, ${how}: ${names}${more}.`,
          undo: true,
          fallbackLine: 'respuesta-en-pantalla',
        }
      }
      case 'offtopic':
        return { text: OFF_TOPIC }
      case 'say':
        return { text: intent.text }
      case 'do': {
        // Lo que confirmaste: se hace y se cuenta con su tarjeta y su deshacer.
        const before = takeSnapshot()
        voice().setThinking(true)
        void intent.run().then(
          (text) => {
            voice().setThinking(false)
            tellChanges(text, before)
          },
          () => {
            voice().setThinking(false)
            say('No pude hacerlo. Inténtalo otra vez.')
          },
        )
        return null
      }
      case 'batch':
        // actOn ya las separa; aquí no llega.
        return null
      case 'voice-replies':
        useAppStore.getState().setVoiceReplies(intent.on)
        return { text: intent.on ? 'Listo, te contesto en voz alta' : 'Va, te contesto solo en la pantalla' }
      case 'shift': {
        // "Recórreme todo una hora": lo que falta de hoy (sin hacer, sin citas fijas) más tarde.
        const now = new Date()
        const moved = store.tasks.filter(
          (task) =>
            task.scheduledAt &&
            dayKey(task.scheduledAt) === intent.dateISO &&
            toDate(task.scheduledAt).getTime() >= now.getTime() - 15 * 60000 &&
            task.status !== 'completada' &&
            !task.locked &&
            !task.externalOrigin,
        )
        if (!moved.length) return { text: 'No te queda nada por hacer hoy que recorrer' }
        const before = new Map(moved.map((task) => [task.id, task.scheduledAt as string]))
        for (const task of moved) store.moveTask(task.id, new Date(toDate(task.scheduledAt as string).getTime() + intent.minutes * 60000).toISOString())
        rememberUndo(() => {
          const current = useAppStore.getState()
          for (const [id, at] of before) current.moveTask(id, at)
          return 'Regresé todo a su hora'
        })
        const amount = intent.minutes >= 60 && intent.minutes % 60 === 0 ? `${intent.minutes / 60} ${intent.minutes === 60 ? 'hora' : 'horas'}` : `${intent.minutes} minutos`
        return { text: `Recorrí ${moved.length === 1 ? 'una tarea' : `${moved.length} tareas`} ${amount} más tarde`, undo: true }
      }
      case 'clarify':
        // Se queda atenta para que conteste sin volver a decir «Aura».
        holdChoice(intent.options)
        return { text: intent.question }
      case 'ask':
        askAssistant(intent.text)
        navigate('/semana')
        return { text: 'Le pregunto a tu semana' }
      case 'capture':
        playCue('oido')
        capture(intent.text)
        return null
      case 'stop':
        setEnabled(false)
        return { text: 'Dejé de escuchar' }
      case 'cancel':
        return { text: 'Va, aquí sigo' }
      case 'unknown':
        playCue('duda')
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

  /** Dice algo con la tarjeta de lo que cambió desde `before`, y deja listo su deshacer. */
  const tellChanges = (text: string, before: Snapshot, link?: string, extra: { ms?: number } = {}) => {
    const after = takeSnapshot()
    const changes = diffSnapshots(before, after)
    if (changes.length) {
      rememberUndo(() => {
        undoSnapshots(before, after)
        return 'Listo, lo dejé como estaba'
      })
      logActivity('voz', text)
      playCue('listo')
    }
    say(text, { undo: changes.length > 0, changes, link, fallbackLine: 'respuesta-en-pantalla', ...extra })
  }

  /** Anota tareas en el mismo chat, sin abrir la hoja; en otra pantalla, la hoja para revisarlas. */
  const capture = (text: string) => {
    if (!onChat()) {
      startCapture({ mode: 'texto', text, autorun: true, decided: true })
      return
    }
    void (async () => {
      voice().setThinking(true)
      const before = takeSnapshot()
      const routed = await routeCapture(text, currentRouterDeps()).finally(() => voice().setThinking(false))
      if (routed.blocked) {
        say(routed.blocked.message)
        return
      }
      const { tasks, profileUpdates } = routed.analysis
      if (routed.clarification) {
        const { question, options } = routed.clarification
        holdChoice(options.map((label) => ({ label, intent: { kind: 'capture', text: `${text}, ${label}` } })), undefined, PRESET_CHOICE_MS)
        say(question, { ms: PRESET_CHOICE_MS })
        return
      }
      if (!tasks.length && !profileUpdates.length) {
        say(routed.notice ?? `No entendí bien. ${CAN_DO}`)
        return
      }
      const source = typedRef.current ? 'texto' : 'voz'
      const changesDay = profileUpdates.some((update) => update.kind === 'disponibilidad-dia' || update.kind === 'bloqueo-dia')
      const drafts = planParsed(tasks, { updates: profileUpdates, afterIds: routed.afterIds, source })
      if (changesDay) applyDayChange(profileUpdates)
      else if (profileUpdates.length) useAppStore.getState().applyProfileUpdates(profileUpdates)
      const created = savePlanned(drafts, source)
      useAppStore.getState().expandRecurrences(28)
      const first = created[0]
      const firstRule = first ? ruleOf(first) : null
      const clash = drafts.find((draft) => draft.conflict)?.conflict
      const text1 = !first
        ? 'Listo, lo guardé.'
        : created.length > 1
          ? `Listo, agendé ${created.length} cosas.`
          : first.scheduledAt && firstRule
            ? `Listo, «${first.title}» quedó ${describeRule(firstRule).toLowerCase()} a las ${formatTime(first.scheduledAt)}, desde ${formatRelativeDay(toDate(first.scheduledAt)).toLowerCase()}.`
          : first.scheduledAt
            ? `Listo, «${first.title}» quedó ${formatRelativeDay(toDate(first.scheduledAt)).toLowerCase()} a las ${formatTime(first.scheduledAt)}.`
            : `Listo, «${first.title}» quedó en tus pendientes.`
      const reply = withTripQuestion({ text: `${text1}${clash ? ` ${clash}` : ''}` }, useAppStore.getState().places.find((place) => place.id === first?.placeId))
      tellChanges(reply.text, before, first?.scheduledAt ? `/dia/${dayKey(first.scheduledAt)}` : first ? '/pendientes' : undefined)
    })()
  }

  /** Lo que contestó Aura con sus herramientas (docs/20): respuesta, pregunta o permiso. */
  const finishAgent = (outcome: Exclude<AgentOutcome, { kind: 'unavailable' }>, before: Snapshot) => {
    if (outcome.kind === 'cancelled') {
      // Llegó otro pedido a media faena: que quede a la vista lo que alcanzó a hacer.
      const changes = diffSnapshots(before, takeSnapshot())
      if (changes.length) useChatStore.getState().add({ who: 'aura', text: 'Esto alcancé a hacer antes de tu siguiente mensaje.', changes: changes.slice(0, 40) })
      return
    }
    if (outcome.kind === 'ask') {
      holdChoice(
        outcome.options.map((label) => ({ label, intent: { kind: 'ai', text: label, fallback: { kind: 'unknown' } } })),
        // Cualquier otra respuesta también le contesta, salvo "cancela", "deshaz" o abrir algo.
        (text) =>
          parseVoiceCommands(text).every((intent) => ['stop', 'cancel', 'undo', 'navigate', 'theme', 'palette'].includes(intent.kind))
            ? null
            : { kind: 'ai', text, fallback: { kind: 'unknown' } },
        PRESET_CHOICE_MS,
      )
      tellChanges(outcome.question, before, undefined, { ms: PRESET_CHOICE_MS })
      return
    }
    if (outcome.kind === 'confirm') {
      askYesNo({ kind: 'do', run: outcome.run })
      tellChanges(outcome.question, before, undefined, { ms: PRESET_CHOICE_MS })
      return
    }
    tellChanges(outcome.text, before, outcome.link)
    if (outcome.open) navigate(outcome.open)
  }
  const askAI = async (intent: Extract<VoiceIntent, { kind: 'ai' }>) => {
    thinking.current?.abort()
    const controller = new AbortController()
    thinking.current = controller
    voice().setFeedback('Déjame ver…')
    voice().setThinking(true)
    // Al instante, mientras Haiku piensa (1–2 s): que se note que te oyó.
    if (useAppStore.getState().voiceReplies && !typedRef.current) speakLine('pensando')
    // Primero Aura con herramientas (docs/20): consulta, actúa y revisa. Si no se pudo ni empezar,
    // la ruta de siempre (una sola respuesta de Haiku y, sin IA, las reglas).
    const before = takeSnapshot()
    const agent = await runAgent(intent.text, {
      source: typedRef.current ? 'texto' : 'voz',
      signal: controller.signal,
      pickPlace: (placeId, query) => usePlacePicker.getState().open(placeId, query),
      step: fakeStep(),
    })
    const settle = () => {
      if (thinking.current !== controller) return
      thinking.current = null
      voice().setThinking(false)
    }
    if (agent.kind !== 'unavailable') {
      settle()
      heardRef.current = null
      const learned = (useAppStore.getState().profile.memories ?? []).filter((memory) => !(before.profile.memories ?? []).some((item) => item.text === memory.text))
      if (learned.length) logActivity('memoria', `Aprendí: ${learned.map((memory) => memory.text).join(' · ')}`)
      finishAgent(agent, before)
      return
    }
    if (controller.signal.aborted) return
    if (agent.error === 'off_topic') {
      settle()
      say(agent.message, { fallbackLine: 'respuesta-en-pantalla' })
      return
    }
    // Tras esperar de más no se hace esperar otra vez: lo que entendieron las reglas.
    const outcome = agent.error === 'timeout' ? { ok: false as const } : await askAura(intent.text, controller.signal)
    if (controller.signal.aborted) return
    settle()
    if (!outcome.ok) {
      // Sin IA (modo local, sin internet, sin cuota): lo que entendieron las reglas.
      if (intent.fallbacks) {
        actOn(intent.fallbacks)
        return
      }
      const local = run(intent.fallback)
      say(local ? local.text : null, local ? { undo: local.undo, spoken: local.spoken } : {})
      return
    }
    const { kind, reply, text, memory, summary } = outcome.result
    // Lo que decidió Haiku ya tiene la agenda a la vista: si una tarea no está, no se le vuelve
    // a preguntar lo mismo (antes "no encontré" repetía la llamada y podía anotar dos veces).
    heardRef.current = null
    // Lo que conviene recordar de la persona (si lo dejó aprender): se guarda en su perfil y se
    // ve, corrige o borra en Ajustes → Lo que Aura sabe de ti.
    const app = useAppStore.getState()
    if (memory && app.profile.memoryEnabled !== false) {
      const next = applyMemoryChanges(app.profile.memories, memory)
      if (next.added || next.updated || next.removed) {
        app.setProfile({ memories: next.memories })
        const before = new Set((app.profile.memories ?? []).map((item) => item.text))
        const learned = next.memories.filter((item) => !before.has(item.text)).map((item) => item.text)
        logActivity('memoria', learned.length ? `Aprendí: ${learned.join(' · ')}` : 'Corregí lo que sé de ti')
      }
    }
    // Lo que salió de la plática ya quedó resumido: se guarda (viaja con la cuenta) y se suelta.
    if (summary && app.profile.memoryEnabled !== false) {
      useAppStore.getState().setProfile({ conversationSummary: { text: summary, updatedAt: new Date().toISOString() } })
      clearExpired()
    }
    if (kind === 'tarea' && text) {
      playCue('oido')
      // En el chat contesta cuando ya quedó, con su tarjeta.
      if (!onChat()) say(reply, { fallbackLine: 'respuesta-en-pantalla' })
      capture(text)
      return
    }
    if (kind === 'comando' && text) {
      // Haiku traduce el pedido a órdenes que la app sabe hacer (orders.ts).
      const intents = ordersToIntents(text)
      if (intents.length) {
        // Los cambios grandes se confirman antes (docs/04 §2d): Haiku pudo entender mal.
        if (needsConfirmation(intents)) {
          askToConfirm(intents)
          return
        }
        actOn(intents)
        return
      }
    }
    // Haiku solo revisaba una orden de las reglas y no la tradujo a nada que la app sepa hacer:
    // se hace lo que entendieron las reglas.
    if (intent.fallbacks && kind === 'comando') {
      actOn(intent.fallbacks)
      return
    }
    // Una respuesta de Haiku sobre tu día, tus pendientes o tu semana también abre donde se ve.
    if (kind === 'respuesta') {
      const to = routeForQuestion(intent.text)
      if (to) go(to)
    }
    say(reply, { fallbackLine: 'respuesta-en-pantalla' })
  }

  // Lo que se oyó del pedido en curso (para pedirle ayuda a Haiku si no se encuentra la tarea).
  const heardRef = useRef<string | null>(null)
  // La versión más nueva de la acción, para no reiniciar el micrófono cuando cambian sus dependencias.
  // Cuándo empezó el pedido que se está oyendo (para mandar ese audio a Whisper).
  const requestStartRef = useRef<number | null>(null)
  /**
   * Lo que oyó el navegador, mejorado con Whisper en la nube (transcribe.ts, docs/15 §8) antes
   * de actuar. Callar, cancelar y deshacer no esperan. Si Whisper no está o tarda, va lo del
   * navegador.
   */
  const actHeardRef = useRef<(text: string) => void>(() => undefined)
  actHeardRef.current = (text: string) => {
    typedRef.current = false
    const start = requestStartRef.current
    requestStartRef.current = null
    const instant = parseVoiceCommands(text).every((intent) => intent.kind === 'stop' || intent.kind === 'cancel' || intent.kind === 'undo')
    if (start === null || instant || !cloudListening()) {
      actRef.current(text)
      return
    }
    voice().setThinking(true)
    void transcribe(start, Date.now()).then((cloud) => {
      voice().setThinking(false)
      const final = bestTranscript(text, cloud)
      if (final !== text) voice().setTranscript(final)
      actRef.current(final)
    })
  }
  const actRef = useRef<(text: string) => void>(() => undefined)
  actRef.current = (text: string) => {
    heardRef.current = text
    recordTurn('tu', text)
    useChatStore.getState().add({ who: 'tu', text })
    // ¿Contesta una pregunta de Aura? ("la primera", "tarea", "cambiar la app").
    const choice = pendingChoice.current
    if (choice && Date.now() - choice.at < choice.ms) {
      // Una pregunta de un preset acepta lo que digas además de las opciones ("a las 7").
      const free = choice.free?.(text)
      if (free) {
        actOn([free])
        return
      }
      // "¿En qué vas a ir?": "en camión", "en metro", "en Uber" también cuentan.
      const mode = choice.options.every((option) => option.intent.kind === 'trip-mode') ? transportIn(text)[0] : undefined
      const byMode = mode ? choice.options.findIndex((option) => option.intent.kind === 'trip-mode' && option.intent.mode === mode) : -1
      const index = byMode >= 0 ? byMode : matchChoice(text, choice.options.map((option) => option.label))
      if (index !== null) {
        actOn([choice.options[index].intent])
        return
      }
      // En un preset no se pierde el hilo: lo que no se entiende se vuelve a preguntar, en vez de
      // anotarlo como tarea. Solo "cancela" o una orden clara a otra cosa ("muéstrame mi semana")
      // salen de la conversación.
      if (choice.free && choice.prompt) {
        const elsewhere = parseVoiceCommands(text).some((intent) => !['capture', 'ai', 'unknown', 'empty', 'preset'].includes(intent.kind))
        if (!elsewhere) {
          holdChoice(choice.options, choice.free, choice.ms, choice.prompt)
          playCue('duda')
          say(`No te entendí. ${choice.prompt}`, { lines: ['preset-repite'], ms: choice.ms })
          return
        }
      }
    }
    // Lo que cambia tareas lo revisa Haiku antes de hacerlo (sin IA, las reglas).
    actOn(throughAura(parseVoiceCommands(text), text, CLOUD_ENABLED || Boolean(fakeStep())))
  }

  /** Hace los pedidos en orden; la captura (abre la hoja) va al final. Dice todo junto. */
  /** "Voy a borrar 5 tareas del martes y cambiar tus comidas. ¿Va?": espera tu sí. */
  const askToConfirm = (intents: VoiceIntent[]) => {
    const question = confirmationQuestion(intents, useAppStore.getState().tasks)
    askYesNo({ kind: 'batch', intents })
    playCue('oido')
    say(question, { lines: ['confirma-cambios'], ms: PRESET_CHOICE_MS })
  }

  /** Deja abierta la pregunta "¿Va?"; `yes` es lo que se hace si dice que sí. */
  const askYesNo = (yes: VoiceIntent) => {
    const no: VoiceIntent = { kind: 'say', text: 'Va, no cambié nada.' }
    holdChoice(
      [
        { label: 'Sí, hazlo', intent: yes },
        { label: 'No', intent: no },
      ],
      (text) => {
        const folded = foldSpeech(text)
        if (isConfirmation(folded) || /^(?:si|hazlo|dale|adelante|sale|va)\b/.test(folded)) return yes
        if (/^(?:no|cancela|mejor no|nel|espera|olvidalo)\b/.test(folded)) return no
        return null
      },
      PRESET_CHOICE_MS,
    )
  }

  const actOn = (input: VoiceIntent[]) => {
    // Lo que confirmaste con "sí" llega junto: se hace como si lo hubieras pedido así.
    const intents = input.flatMap((intent) => (intent.kind === 'batch' ? intent.intents : [intent]))
    const clarifying = intents.some((intent) => intent.kind === 'clarify')
    if (!clarifying) {
      pendingChoice.current = null
      window.clearTimeout(choiceTimer.current)
      voice().setChoices(null)
      sleep()
    }
    const ordered = [...intents.filter((intent) => intent.kind !== 'capture'), ...intents.filter((intent) => intent.kind === 'capture')]
    const before = takeSnapshot()
    const results = ordered.map((intent) => ({ intent, reply: run(intent) }))
    const after = takeSnapshot()
    // Al deshacer no hace falta tarjeta: ya dice qué regresó.
    const changes = intents.some((intent) => intent.kind === 'undo') ? [] : diffSnapshots(before, after)
    // Varios cambios juntos se deshacen juntos (uno solo conserva su propio mensaje).
    if (changes.length && results.filter((item) => item.reply?.undo).length > 1) {
      rememberUndo(() => {
        undoSnapshots(before, after)
        return 'Listo, lo dejé todo como estaba'
      })
    }
    // "Lo que hizo Aura" (docs/17 §3.4): cada cambio que hizo por voz, con lo que dijo.
    for (const { intent, reply } of results) {
      if (reply && CHANGES.has(intent.kind)) logActivity('voz', reply.text)
    }
    const replies = results.map((item) => item.reply).filter((reply): reply is NonNullable<ReturnType<typeof run>> => Boolean(reply))
    // Lo que va a Haiku se atiende después de lo demás (una sola pregunta a la vez).
    const ai = intents.find((intent): intent is Extract<VoiceIntent, { kind: 'ai' }> => intent.kind === 'ai')
    if (ai && !replies.length) {
      void askAI(ai)
      return
    }
    if (ai) void askAI(ai)
    if (!replies.length) {
      // Si le pasó el pedido a Haiku ("no encontré la tarea"), el "Déjame pensarlo…" se queda.
      if (!clarifying && !voice().thinking) say(null)
      return
    }
    say(replies.map((reply) => reply.text).join('. '), {
      undo: replies.some((reply) => reply.undo),
      changes,
      spoken: replies.map((reply) => reply.spoken ?? reply.text).join('. '),
      fallbackLine: replies.find((reply) => reply.fallbackLine)?.fallbackLine,
      ...(replies.every((reply) => reply.lines?.length)
        ? { lines: replies.flatMap((reply) => reply.lines ?? []) }
        : // Varios cambios a la vez: una sola frase grabada; el detalle queda en la pantalla.
          replies.length > 1 && replies.every((reply) => reply.undo)
          ? { lines: ['hecho-varias'] }
          : {}),
      ...(replies.some((reply) => reply.hold) ? { ms: PRESET_CHOICE_MS } : clarifying ? { ms: CHOICE_MS } : {}),
    })
  }

  // Un pedido que le pasa otra parte de la app ("no era eso, muéstrame mi semana" en la revisión).
  const handoff = useVoiceStore((state) => state.handoff)
  useEffect(() => {
    // Se atiende una sola vez, aunque la app se vuelva a montar.
    if (!handoff || useVoiceStore.getState().handoff !== handoff) return
    useVoiceStore.setState({ handoff: null })
    typedRef.current = handoff.typed
    actRef.current(handoff.text)
  }, [handoff])

  // Tocó una opción de la pregunta en la pastilla.
  const chosen = useVoiceStore((state) => state.chosen)
  useEffect(() => {
    if (!chosen) return
    const choice = pendingChoice.current
    if (!choice) return
    const option = choice.options[chosen.index]
    if (!option) return
    recordTurn('tu', option.label)
    useChatStore.getState().add({ who: 'tu', text: option.label })
    heardRef.current = null
    actOn([option.intent])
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
    let lastSpokeAt = 0
    // Cuándo actuar: órdenes al instante; tareas tras PATIENT_MS de silencio (src/lib/voice/wake.ts).
    const gate = new RequestGate({
      act: (text) => actHeardRef.current(text),
      isQuick: (text) => isQuickRequest(text, pendingChoice.current !== null),
      settleMs: SETTLE_MS,
      patientMs: PATIENT_MS,
    })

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
            // Lo que se oye mientras Aura habla (o justo después) es su propia voz por la bocina:
            // no cuenta como respuesta, salvo que la llamen ("Aura, …") para interrumpirla.
            if (isSpeaking()) lastSpokeAt = Date.now()
            if (!split.woke && Date.now() - lastSpokeAt < ECHO_TAIL_MS) {
              tramo.consumed = split.total
              return
            }
            // Su propia voz: al decir "si fue un error, di: Aura, deshaz" no se despierta sola.
            if (split.woke && isSpeaking() && /^(?:deshaz|deshacer)$/i.test(foldSpeech(split.tail ?? ''))) {
              tramo.consumed = split.total
              return
            }
            gate.feed(split, segment.final, {
              onTail: (request) => {
                tramo.consumed = split.consumed
                // Desde cuándo grabar para Whisper: un poco antes de lo primero que se oyó.
                if (requestStartRef.current === null || Date.now() - requestStartRef.current > 20_000) {
                  requestStartRef.current = Date.now() - 1800
                }
                if (split.woke) {
                  // Le hablan mientras contesta: se calla y escucha.
                  stopSpeaking()
                  if (!awakeRef.current) beAwake(null)
                }
                voice().setTranscript(request)
                window.clearTimeout(awakeTimer.current)
                awakeTimer.current = window.setTimeout(sleep, AWAKE_MS)
              },
              onRun: () => {
                tramo.consumed = Math.max(tramo.consumed, split.total)
              },
            })
            tramo.consumed = Math.max(tramo.consumed, split.consumed)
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
      // El reconocimiento "en el equipo" de Chrome entiende peor que el de sus servidores: solo
      // se usa sin internet (antes se prefería siempre que estuviera instalado).
      const local = navigator.onLine ? false : await canListenLocally()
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
      gate.cancel()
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
      window.clearTimeout(choiceTimer.current)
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
