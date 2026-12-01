import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Check, FileUp, Mic, Plus, Sparkles, Volume2, VolumeX, X } from 'lucide-react'
import { BrandIntro } from '@/components/onboarding/BrandIntro'
import { DayDial, DayDialLegend } from '@/components/onboarding/DayDial'
import { WeekReveal } from '@/components/onboarding/WeekReveal'
import { ListeningRing } from '@/components/brand/ListeningRing'
import { ModeIcon } from '@/components/travel/ModeIcon'
import { Button, Input, Textarea } from '@/components/ui'
import { Segmented } from '@/components/ui/Segmented'
import { useAppStore } from '@/store/useAppStore'
import { THEME_LABEL, type ThemePreference } from '@/lib/theme'
import {
  describeDays,
  describeRange,
  exampleFor,
  occupationById,
  placesFor,
  planPhrase,
  scheduleFor,
  sleepMinutes,
  type OccupationId,
  type ScheduleDraft,
} from '@/lib/onboarding'
import { planContextFrom } from '@/store/useAppStore'
import { computeDayCapacity, sleepStatus } from '@/lib/capacity'
import { unplacedTasks, weekSummary } from '@/lib/weekInsights'
import { addDays, DAY_INITIAL, formatDuration, minutesToClock, startOfDay, WEEK_DAY_ORDER } from '@/lib/dates'
import { MODE_LABEL } from '@/lib/travel'
import { speechSupported, startSpeech, type SpeechSession } from '@/lib/speech'
import { startMicLevel } from '@/lib/voice/level'
import { preloadLines, speakLine, stopSpeaking } from '@/lib/voice/speak'
import { useSpeaking } from '@/lib/voice/useSpeaking'
import { nearestGoal, parseNameAnswer, parseSleepHours } from '@/lib/onboardingVoice'
import { PROFESSIONS, kindsOf, matchProfessions, searchProfessions } from '@/lib/professions'
import { parsePlacesAnswer } from '@/lib/placesVoice'
import { HORARIO_ACCEPT, canImportSchedule, importSchedule, scheduleFromImport } from '@/lib/horarioImport'
import type { PlaceKind, TransportModeId } from '@/lib/types'
import { MealsEditor } from '@/components/schedule/MealsEditor'
import { isMealBlock, mealBlocks, mealTemplate, type Meal } from '@/lib/meals'
import { cn } from '@/lib/cn'

/**
 * La bienvenida personalizada (docs/investigacion-bienvenida-precios-diseno.md §1.4): pocas
 * preguntas con valores ya puestos y, al final, tu semana armada. Todo se puede saltar, y si
 * cierras a medias regresas donde te quedaste.
 */

type Step = 'inicio' | 'nombre' | 'ocupacion' | 'horario' | 'sueno' | 'comidas' | 'lugares' | 'frase' | 'armando'
const QUESTIONS: Step[] = ['nombre', 'ocupacion', 'horario', 'sueno', 'comidas', 'lugares', 'frase']
const ORDER: Step[] = ['inicio', ...QUESTIONS, 'armando']
const DRAFT_KEY = 'aoraa-onboarding'
const EASE = [0.16, 1, 0.3, 1] as const
const TRANSPORTS: TransportModeId[] = ['coche', 'transporte', 'moto', 'bici', 'pie']
const SLEEP_GOALS = [360, 420, 450, 480, 540]

/** Lo que dice AORA al llegar a cada paso, con su voz grabada (src/lib/voice/frases.json). */
const NARRATION: Record<Step, string> = {
  inicio: 'bienvenida-hola',
  nombre: 'bienvenida-nombre',
  ocupacion: 'bienvenida-ocupacion',
  horario: 'bienvenida-horario',
  sueno: 'bienvenida-sueno',
  comidas: 'bienvenida-comidas',
  lugares: 'bienvenida-lugares',
  frase: 'bienvenida-frase',
  armando: 'bienvenida-armando',
}

interface Draft {
  step: Step
  terms: boolean
  name: string
  occupations: OccupationId[]
  /** Lo que escribió o dijo cuando no es ninguna de las opciones ("otro"). */
  occupationOther: string
  /** Lo que eligió en el buscador o dijo, como se ve ("Enfermero", "Veterinaria"). Hasta tres. */
  professions: string[]
  /** Sin la voz de AORA. */
  muted: boolean
  schedule: ScheduleDraft | null
  bedtimeMin: number
  wakeMin: number
  sleepTargetMin: number
  /** Tus comidas (null: las sugeridas según tu sueño). */
  meals: Meal[] | null
  places: Array<{ name: string; kind: PlaceKind }> | null
  transport: TransportModeId[] | null
  phrase: string
}

const EMPTY: Draft = {
  step: 'inicio',
  terms: false,
  name: '',
  occupations: [],
  occupationOther: '',
  professions: [],
  muted: false,
  schedule: null,
  bedtimeMin: 23 * 60,
  wakeMin: 7 * 60,
  sleepTargetMin: 480,
  meals: null,
  places: null,
  transport: null,
  phrase: '',
}

function loadDraft(): Draft {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY)
    if (!raw) return EMPTY
    const saved = { ...EMPTY, ...(JSON.parse(raw) as Partial<Draft>) }
    // "quien" era un solo paso para nombre y ocupación: ahora son dos.
    if ((saved.step as string) === 'quien') saved.step = 'nombre'
    // La pantalla de "armando" no se retoma a medias: se vuelve a la frase.
    return saved.step === 'armando' ? { ...saved, step: 'frase' } : saved
  } catch {
    return EMPTY
  }
}

function clock(value: number): string {
  return minutesToClock(Math.min(value, 23 * 60 + 59))
}

function fromClock(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value)
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

export function WelcomeScreen() {
  const navigate = useNavigate()
  const reduceMotion = useReducedMotion()
  const theme = useAppStore((state) => state.theme)
  const setTheme = useAppStore((state) => state.setTheme)
  const finishOnboarding = useAppStore((state) => state.finishOnboarding)
  const applyOnboarding = useAppStore((state) => state.applyOnboarding)
  const addTask = useAppStore((state) => state.addTask)
  const removeTasks = useAppStore((state) => state.removeTasks)

  const [draft, setDraft] = useState<Draft>(loadDraft)
  const [direction, setDirection] = useState(1)
  const [reveal, setReveal] = useState<null | {
    lines: string[]
    days: ReturnType<typeof computeDayCapacity>[]
    percent: number
    overloaded: boolean
    summary: string
  }>(null)
  const created = useRef<string[]>([])
  const speaking = useSpeaking()
  /** El micrófono está oyendo una respuesta (el aro sigue tu voz en lugar de la de AORA). */
  const [answering, setAnswering] = useState(false)
  /** El navegador no dejó sonar la voz sin un toque: se reintenta con el primer toque. */
  const [needsTap, setNeedsTap] = useState(false)

  // AORA dice cada paso al llegar, con su voz grabada. Callada si la persona la silenció.
  useEffect(() => {
    if (draft.muted) {
      stopSpeaking()
      return
    }
    const line = NARRATION[draft.step]
    const narrate = () =>
      speakLine(
        line,
        (ok) => {
          if (!ok && draft.step === 'inicio') setNeedsTap(true)
          if (ok && draft.step === 'armando') speakLine('bienvenida-lista', undefined, { deviceFallback: false })
        },
        { deviceFallback: false },
      )
    const timer = window.setTimeout(
      () => {
        // Tras decir su nombre: "¡Mucho gusto!" (grabado, sin pronunciar el nombre) y la pregunta de la ocupación.
        if (draft.step === 'ocupacion') speakLine('bienvenida-mucho-gusto', narrate, { deviceFallback: false })
        else narrate()
      },
      draft.step === 'inicio' ? 900 : 350,
    )
    return () => window.clearTimeout(timer)
  }, [draft.step, draft.muted])

  // Las grabaciones de la bienvenida se bajan desde el principio para que suenen sin espera.
  useEffect(() => {
    preloadLines([...Object.values(NARRATION), 'bienvenida-mucho-gusto', 'bienvenida-lista', 'bienvenida-no-entendi', 'bienvenida-horario-leido', 'bienvenida-horario-error'])
    return () => stopSpeaking()
  }, [])

  // Sin un toque previo el navegador calla el audio: con el primer toque, AORA saluda.
  useEffect(() => {
    if (!needsTap) return
    const retry = () => {
      setNeedsTap(false)
      if (!draft.muted && draft.step === 'inicio') speakLine('bienvenida-hola', undefined, { deviceFallback: false })
    }
    window.addEventListener('pointerdown', retry, { once: true })
    return () => window.removeEventListener('pointerdown', retry)
  }, [needsTap, draft.muted, draft.step])

  const say = (line: string) => {
    if (!draft.muted) speakLine(line, undefined, { deviceFallback: false })
  }

  useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    } catch {
      // Sin almacenamiento: la bienvenida empieza de nuevo si se cierra.
    }
  }, [draft])

  const update = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }))
  const schedule = draft.schedule ?? scheduleFor(draft.occupations)
  const meals = draft.meals ?? mealTemplate(3, draft.wakeMin, draft.bedtimeMin)

  const go = (step: Step) => {
    setDirection(ORDER.indexOf(step) >= ORDER.indexOf(draft.step) ? 1 : -1)
    update({ step })
    window.scrollTo({ top: 0 })
  }
  const next = () => go(ORDER[ORDER.indexOf(draft.step) + 1])
  const back = () => go(ORDER[Math.max(0, ORDER.indexOf(draft.step) - 1)])

  /** Guarda las respuestas, arma la semana con la frase y prepara la revelación. */
  const build = () => {
    // Si vuelve de "Ajustar", lo que se creó antes no se duplica.
    if (created.current.length) removeTasks(created.current)
    // Si recargó la página después de armar, lo de antes sigue guardado: no se duplica.
    else {
      const previous = useAppStore.getState().pendingPhrase?.taskIds ?? []
      if (previous.length) removeTasks(previous)
    }
    created.current = []
    const occupation = draft.professions.length
      ? draft.professions.join(' y ')
      : draft.occupations.length
      ? draft.occupations
          .map((id) => (id === 'otro' && draft.occupationOther.trim() ? draft.occupationOther.trim() : occupationById(id).label))
          .join(' y ')
      : undefined
    applyOnboarding({
      name: draft.name,
      occupation,
      // Las comidas van como bloques fijos de todos los días (docs/19 §Comidas).
      schedule: { ...schedule, blocks: [...schedule.blocks.filter((block) => !isMealBlock(block)), ...mealBlocks(meals)] },
      bedtimeMin: draft.bedtimeMin,
      wakeMin: draft.wakeMin,
      sleepTargetMin: draft.sleepTargetMin,
      places: draft.places,
      transport: draft.transport,
    })
    const now = new Date()
    const state = useAppStore.getState()
    const planned = planPhrase(draft.phrase, state.tasks, planContextFrom(state, now), now)
    for (const task of planned) created.current.push(addTask(task).id)
    // Varias tareas: al crear la cuenta, Haiku vuelve a leer la frase (src/lib/onboardingReview.ts).
    useAppStore
      .getState()
      .setPendingPhrase(created.current.length >= 2 ? { text: draft.phrase, taskIds: [...created.current] } : null)

    const after = useAppStore.getState()
    const options = {
      places: after.places,
      transport: after.transport,
      resources: after.resources,
      bufferMin: after.profile.travelBufferMin,
    }
    const days = Array.from({ length: 7 }, (_, index) =>
      computeDayCapacity(addDays(startOfDay(now), index), after.tasks, after.availability, options),
    )
    const sleep = sleepStatus(after.sleepLogs, after.profile, now)
    const summary = weekSummary(days, sleep, unplacedTasks(after.tasks).length, now)

    const lines = [`Protegiendo tu sueño de ${clock(draft.bedtimeMin)} a ${clock(draft.wakeMin)}`]
    for (const block of schedule.blocks) {
      lines.push(`Apartando ${block.label.toLowerCase()} de ${describeDays(block.days)}, ${describeRange(block.startMin, block.endMin)}`)
    }
    const placeNames = (draft.places ?? []).map((place) => place.name)
    if (placeNames.length >= 2) {
      const mode = draft.transport?.[0]
      lines.push(
        `Dejando ${after.profile.travelBufferMin} min de traslado entre ${placeNames[0]} y ${placeNames[1]}${mode ? ` en ${MODE_LABEL[mode]}` : ''}`,
      )
    }
    lines.push(
      planned.length === 0
        ? 'Dejando tu semana lista para lo que me digas'
        : planned.length === 1
          ? 'Acomodando 1 tarea'
          : `Acomodando ${planned.length} tareas`,
    )
    setReveal({
      lines,
      days,
      percent: summary.percent,
      overloaded: summary.overloaded,
      summary: summary.lines[0]?.text ?? 'Lo que me digas lo acomodo aquí.',
    })
    go('armando')
  }

  const finish = () => {
    finishOnboarding()
    try {
      window.localStorage.removeItem(DRAFT_KEY)
    } catch {
      // Nada que limpiar.
    }
    navigate('/entrar')
  }

  const questionIndex = QUESTIONS.indexOf(draft.step)
  const variants = {
    enter: (dir: number) => (reduceMotion ? { opacity: 0 } : { opacity: 0, x: 28 * dir }),
    center: { opacity: 1, x: 0 },
    exit: (dir: number) => (reduceMotion ? { opacity: 0 } : { opacity: 0, x: -28 * dir }),
  }

  return (
    <div className="flex min-h-screen flex-col items-center px-5 pb-8 pt-6">
      <header className="flex w-full max-w-md items-center justify-between gap-4">
        {questionIndex >= 0 ? (
          <button
            type="button"
            onClick={back}
            className="min-h-[40px] rounded-button px-2 text-aux text-muted transition-colors duration-150 ease-out hover:text-text"
          >
            Atrás
          </button>
        ) : (
          <span className="w-12" aria-hidden="true" />
        )}
        {questionIndex >= 0 && (
          <div
            className="flex flex-1 gap-1.5"
            role="progressbar"
            aria-label="Avance de la bienvenida"
            aria-valuemin={1}
            aria-valuemax={QUESTIONS.length}
            aria-valuenow={questionIndex + 1}
          >
            {QUESTIONS.map((step, index) => (
              <span key={step} className="h-1 flex-1 overflow-hidden rounded-full bg-line">
                <motion.span
                  className="block h-full w-full origin-left rounded-full bg-accent"
                  initial={false}
                  animate={{ scaleX: index <= questionIndex ? 1 : 0 }}
                  transition={{ duration: reduceMotion ? 0 : 0.35, ease: EASE }}
                />
              </span>
            ))}
          </div>
        )}
        {questionIndex >= 0 && questionIndex < QUESTIONS.length - 1 ? (
          <button
            type="button"
            onClick={next}
            className="min-h-[40px] rounded-button px-2 text-aux text-muted transition-colors duration-150 ease-out hover:text-text"
          >
            Omitir
          </button>
        ) : (
          <span className="w-12" aria-hidden="true" />
        )}
      </header>

      {questionIndex >= 0 && (
        <div className="flex w-full max-w-md items-center justify-between pt-5">
          <ListeningRing size={56} live={answering || speaking} awake={answering} source={answering ? 'mic' : 'voz'} />
          <MuteButton muted={draft.muted} onToggle={() => update({ muted: !draft.muted })} />
        </div>
      )}

      <main className={cn('flex w-full max-w-md flex-1 flex-col', questionIndex >= 0 ? 'pt-4' : 'pt-8')}>
        <AnimatePresence mode="wait" custom={direction} initial={false}>
          <motion.section
            key={draft.step}
            custom={direction}
            variants={variants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.28, ease: EASE }}
            className="flex flex-1 flex-col"
          >
            {draft.step === 'inicio' && (
              <div className="relative flex flex-1 flex-col items-center justify-center gap-8 text-center">
                <div className="absolute right-0 top-0">
                  <MuteButton muted={draft.muted} onToggle={() => update({ muted: !draft.muted })} />
                </div>
                <BrandIntro talking={speaking} />
                {needsTap && !draft.muted && <p className="-mt-4 text-micro text-muted">Toca la pantalla para escucharme</p>}
                <motion.div
                  initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 1.2, duration: 0.5, ease: EASE }}
                  className="flex flex-col gap-3"
                >
                  <h1 className="text-title font-medium tracking-[-0.03em] text-text">Dime qué tienes y yo acomodo tu semana</h1>
                  <p className="text-body text-muted">Unas preguntas rápidas, con todo ya puesto. Contéstame hablando o tocando, o sáltalas.</p>
                </motion.div>
                <motion.div
                  initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 1.4, duration: 0.5, ease: EASE }}
                  className="flex w-full flex-col gap-5"
                >
                  <Segmented<ThemePreference>
                    label="Tema"
                    value={theme}
                    onChange={setTheme}
                    options={(['sistema', 'oscuro', 'claro'] as ThemePreference[]).map((value) => ({
                      value,
                      label: THEME_LABEL[value],
                    }))}
                  />
                  <label className="flex cursor-pointer items-start gap-3 text-left text-aux text-muted">
                    <input
                      type="checkbox"
                      checked={draft.terms}
                      onChange={(event) => update({ terms: event.target.checked })}
                      className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[rgb(var(--accent))]"
                    />
                    <span>Leí y acepto los Términos y el Aviso de privacidad. (Texto de ejemplo: todavía no tiene validez legal.)</span>
                  </label>
                  <div className="flex flex-col gap-2">
                    <Button variant="primary" size="lg" fullWidth disabled={!draft.terms} onClick={next}>
                      Empezar
                    </Button>
                    <Button variant="ghost" fullWidth disabled={!draft.terms} onClick={() => go('frase')}>
                      Personalizar más tarde
                    </Button>
                    <button
                      type="button"
                      onClick={finish}
                      className="min-h-[40px] text-aux text-muted underline decoration-lineStrong underline-offset-4 transition-colors duration-150 ease-out hover:text-text"
                    >
                      Ya tengo cuenta
                    </button>
                  </div>
                </motion.div>
              </div>
            )}

            {draft.step === 'nombre' && (
              <Question title="¿Cómo quieres que te llame?" why="Así te saludo. Dímelo o escríbelo.">
                <Input
                  aria-label="Tu nombre"
                  value={draft.name}
                  onChange={(event) => update({ name: event.target.value })}
                  placeholder="Tu nombre"
                  autoComplete="given-name"
                  maxLength={40}
                />
                <AnswerByVoice
                  label="Decir mi nombre"
                  onListening={setAnswering}
                  onAnswer={(text) => {
                    const name = parseNameAnswer(text)
                    if (!name) {
                      say('bienvenida-no-entendi')
                      return
                    }
                    update({ name })
                    // Un momento para que vea su nombre escrito antes de pasar a la siguiente.
                    window.setTimeout(next, 1600)
                  }}
                />
                <NextButton onClick={next} />
              </Question>
            )}

            {draft.step === 'ocupacion' && (
              <Question title="¿A qué te dedicas?" why="Hasta tres. Así arranco con un horario que se parezca al tuyo.">
                <ProfessionPicker
                  selected={draft.professions}
                  onChange={(labels) => {
                    const list = Array.from(new Set(labels)).slice(0, 3)
                    // Cambiar de ocupación vuelve a poner el horario y los lugares sugeridos.
                    update({
                      professions: list,
                      occupations: kindsOf(list),
                      occupationOther: list.filter((label) => !PROFESSIONS.some((item) => item.label === label)).join(', '),
                      schedule: null,
                      places: null,
                    })
                  }}
                />
                <AnswerByVoice
                  label="Decir a qué me dedico"
                  onListening={setAnswering}
                  onAnswer={(text) => {
                    // Las que conoce se eligen; la que no está se queda como la dijo.
                    const answer = matchProfessions(text)
                    const said = [...answer.found.map((item) => item.label), ...answer.custom]
                    if (!said.length) {
                      say('bienvenida-no-entendi')
                      return
                    }
                    const list = Array.from(new Set([...draft.professions, ...said])).slice(-3)
                    update({
                      professions: list,
                      occupations: kindsOf(list),
                      occupationOther: list.filter((label) => !PROFESSIONS.some((item) => item.label === label)).join(', '),
                      schedule: null,
                      places: null,
                    })
                  }}
                />
                <NextButton onClick={next} />
              </Question>
            )}

            {draft.step === 'horario' && (
              <Question
                title={draft.occupations.length ? occupationById(draft.occupations[0]).scheduleQuestion : '¿Cuándo acomodo tus pendientes?'}
                why="En el tiempo que elijas pongo tus tareas. Fuera de ese tiempo, nada de trabajo."
              >
                {canImportSchedule() && (
                  <ScheduleUpload
                    onRead={(blocks) => {
                      update({ schedule: scheduleFromImport(blocks, schedule) })
                      say('bienvenida-horario-leido')
                    }}
                    onFail={() => say('bienvenida-horario-error')}
                  />
                )}
                <div className="flex flex-col items-center gap-3">
                  <DayDial
                    free={schedule}
                    blocks={schedule.blocks}
                    sleep={{ bedtimeMin: draft.bedtimeMin, wakeMin: draft.wakeMin }}
                    focus="horario"
                  />
                  <DayDialLegend />
                </div>
                {schedule.blocks.map((block, index) => (
                  <div key={index} className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
                    <div className="flex items-center justify-between gap-3">
                      <Input
                        aria-label="Nombre del bloque"
                        value={block.label}
                        onChange={(event) => {
                          const blocks = schedule.blocks.map((item, i) => (i === index ? { ...item, label: event.target.value } : item))
                          update({ schedule: { ...schedule, blocks } })
                        }}
                        className="h-10 flex-1"
                      />
                      <button
                        type="button"
                        aria-label={`Quitar ${block.label}`}
                        onClick={() => update({ schedule: { ...schedule, blocks: schedule.blocks.filter((_, i) => i !== index) } })}
                        className="flex h-10 w-10 items-center justify-center rounded-button text-muted transition-colors duration-150 ease-out hover:bg-elevated hover:text-text"
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    </div>
                    <DayPicker
                      label={block.label}
                      days={block.days}
                      onChange={(days) => {
                        const blocks = schedule.blocks.map((item, i) => (i === index ? { ...item, days } : item))
                        update({ schedule: { ...schedule, blocks } })
                      }}
                    />
                    <TimeRange
                      label={block.label}
                      startMin={block.startMin}
                      endMin={block.endMin}
                      onChange={(startMin, endMin) => {
                        const blocks = schedule.blocks.map((item, i) => (i === index ? { ...item, startMin, endMin } : item))
                        update({ schedule: { ...schedule, blocks } })
                      }}
                    />
                  </div>
                ))}
                <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
                  <span className="text-aux text-text">¿Cuándo acomodo tus pendientes?</span>
                  <DayPicker label="Días para acomodar" days={schedule.days} onChange={(days) => update({ schedule: { ...schedule, days } })} />
                  <TimeRange
                    label="Horas para acomodar"
                    startMin={schedule.startMin}
                    endMin={schedule.endMin}
                    onChange={(startMin, endMin) => update({ schedule: { ...schedule, startMin, endMin } })}
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    update({
                      schedule: {
                        ...schedule,
                        blocks: [...schedule.blocks, { label: 'Compromiso fijo', days: [1, 2, 3, 4, 5], startMin: 9 * 60, endMin: 10 * 60 }],
                      },
                    })
                  }
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-card border border-dashed border-lineStrong text-aux text-muted transition-colors duration-150 ease-out hover:text-text"
                >
                  <Plus size={16} aria-hidden="true" />
                  Agregar algo fijo
                </button>
                <NextButton onClick={next} />
              </Question>
            )}

            {draft.step === 'sueno' && (
              <Question title="¿A qué hora te duermes y a qué hora te levantas?" why="Para no ponerte nada a la hora de dormir.">
                <p className="-mt-3 text-aux text-muted">
                  En la noche no te pongo tareas pesadas, para que bajes el ritmo y duermas bien. Te recomiendo dormir entre 7 y 8 horas.
                </p>
                <div className="flex flex-col items-center gap-3">
                  <DayDial
                    free={schedule}
                    blocks={schedule.blocks}
                    sleep={{ bedtimeMin: draft.bedtimeMin, wakeMin: draft.wakeMin }}
                    focus="sueno"
                  />
                  <p className="text-center text-aux text-text">
                    Protejo de <span className="measured">{clock(draft.bedtimeMin)}</span> a{' '}
                    <span className="measured">{clock(draft.wakeMin)}</span> todas las noches
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <TimeField label="Me duermo" value={draft.bedtimeMin} onChange={(bedtimeMin) => update({ bedtimeMin })} />
                  <TimeField label="Me levanto" value={draft.wakeMin} onChange={(wakeMin) => update({ wakeMin })} />
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-aux text-text">¿Cuántas horas quieres dormir?</span>
                  <div className="grid grid-cols-5 gap-2">
                    {SLEEP_GOALS.map((goal) => (
                      <ChoiceChip
                        key={goal}
                        selected={draft.sleepTargetMin === goal}
                        onClick={() => update({ sleepTargetMin: goal })}
                        compact
                      >
                        <span className="measured">{goal % 60 ? `${Math.floor(goal / 60)}.5` : goal / 60}</span> h
                      </ChoiceChip>
                    ))}
                  </div>
                  <AnswerByVoice
                    label="Decir cuántas horas"
                    onListening={setAnswering}
                    onAnswer={(text) => {
                      const minutes = parseSleepHours(text)
                      if (minutes === null) {
                        say('bienvenida-no-entendi')
                        return
                      }
                      update({ sleepTargetMin: nearestGoal(minutes, SLEEP_GOALS) })
                    }}
                  />
                  {sleepMinutes(draft.bedtimeMin, draft.wakeMin) < draft.sleepTargetMin && (
                    <p className="text-aux text-warn">
                      Entre esas horas duermes {formatDuration(sleepMinutes(draft.bedtimeMin, draft.wakeMin))}: menos de lo que quieres.
                    </p>
                  )}
                </div>
                <NextButton onClick={next} />
              </Question>
            )}

            {draft.step === 'comidas' && (
              <Question title="¿A qué hora comes?" why="Para no ponerte nada encima de tus comidas y recomendarte cuándo hacer ejercicio.">
                <MealsEditor meals={meals} wakeMin={draft.wakeMin} bedtimeMin={draft.bedtimeMin} onChange={(next) => update({ meals: next })} />
                <p className="text-aux text-muted">La cena la sugiero 3 horas antes de dormir, para que duermas mejor.</p>
                <NextButton onClick={next} />
              </Question>
            )}

            {draft.step === 'lugares' && (
              <PlacesStep
                places={draft.places ?? placesFor(draft.occupations)}
                transport={draft.transport ?? ['transporte']}
                onChange={(patch) => update(patch)}
                onNext={next}
                onListening={setAnswering}
                onUnknown={() => say('bienvenida-no-entendi')}
              />
            )}

            {draft.step === 'frase' && (
              <PhraseStep
                phrase={draft.phrase}
                example={exampleFor(draft.occupations)}
                onChange={(phrase) => update({ phrase })}
                onBuild={build}
              />
            )}

            {draft.step === 'armando' && reveal && (
              <div className="flex flex-1 flex-col justify-center">
                <WeekReveal {...reveal} onDone={finish} onAdjust={() => go('nombre')} />
              </div>
            )}
          </motion.section>
        </AnimatePresence>
      </main>
    </div>
  )
}

function Question({ title, why, children }: { title: string; why: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-medium tracking-[-0.03em] text-text">{title}</h1>
        <p className="text-aux text-muted">{why}</p>
      </div>
      {children}
    </div>
  )
}

function NextButton({ onClick, label = 'Siguiente' }: { onClick: () => void; label?: string }) {
  return (
    <Button variant="primary" size="lg" fullWidth onClick={onClick} className="mt-2">
      {label}
    </Button>
  )
}

/** Las más comunes, para elegir con un toque sin buscar. */
const QUICK_PROFESSIONS = [
  'Estudiante universitario',
  'Trabajo de oficina',
  'Independiente',
  'Maestro',
  'Médico',
  'Casa y familia',
  'Programador',
  'Comerciante',
]

/**
 * ¿A qué te dedicas? Un buscador sobre el catálogo (src/lib/professions.ts), las más comunes a un
 * toque y, si no está, "Agregar «lo que escribiste»". Hasta tres.
 */
function ProfessionPicker({ selected, onChange }: { selected: string[]; onChange: (labels: string[]) => void }) {
  const [query, setQuery] = useState('')
  const reduceMotion = useReducedMotion()
  const results = searchProfessions(query, 6).filter((item) => !selected.includes(item.label))
  const typed = query.trim()
  const exact = PROFESSIONS.some((item) => item.label.toLowerCase() === typed.toLowerCase())
  const full = selected.length >= 3

  const pick = (label: string) => {
    if (full) return
    onChange([...selected, label])
    setQuery('')
  }

  return (
    <div className="flex flex-col gap-3">
      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Lo que elegiste">
          <AnimatePresence initial={false}>
            {selected.map((label) => (
              <motion.li
                key={label}
                layout={!reduceMotion}
                initial={reduceMotion ? false : { opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                transition={{ duration: 0.18 }}
              >
                <span className="flex min-h-[40px] items-center gap-1 rounded-full border border-accent bg-accentDim pl-3 pr-1 text-aux text-text">
                  {label}
                  <button
                    type="button"
                    aria-label={`Quitar ${label}`}
                    onClick={() => onChange(selected.filter((item) => item !== label))}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors duration-150 ease-out hover:text-text"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!typed) return
          pick(results[0] && !exact ? results[0].label : typed.charAt(0).toLocaleUpperCase('es-MX') + typed.slice(1))
        }}
      >
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={full ? 'Ya elegiste tres' : 'Busca: enfermera, abogado, mesero…'}
          aria-label="Buscar a qué te dedicas"
          disabled={full}
          autoComplete="off"
          maxLength={40}
        />
        {typed && !full && (
          <ul className="flex flex-col overflow-hidden rounded-card border border-line bg-surface" role="listbox" aria-label="Sugerencias">
            {results.map((item) => (
              <li key={item.label}>
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => pick(item.label)}
                  className="flex min-h-[44px] w-full items-center px-3 text-left text-aux text-text transition-colors duration-150 ease-out hover:bg-elevated"
                >
                  {item.label}
                </button>
              </li>
            ))}
            {!exact && (
              <li>
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => pick(typed.charAt(0).toLocaleUpperCase('es-MX') + typed.slice(1))}
                  className="flex min-h-[44px] w-full items-center gap-2 border-t border-line px-3 text-left text-aux text-muted transition-colors duration-150 ease-out hover:bg-elevated hover:text-text"
                >
                  <Plus size={14} aria-hidden="true" />
                  Agregar <span className="text-text">{typed}</span>
                </button>
              </li>
            )}
          </ul>
        )}
      </form>

      {!typed && (
        <div className="flex flex-wrap gap-2" aria-label="Las más comunes">
          {QUICK_PROFESSIONS.filter((label) => !selected.includes(label)).map((label) => (
            <button
              key={label}
              type="button"
              disabled={full}
              onClick={() => pick(label)}
              className="min-h-[40px] rounded-full border border-line bg-surface px-3 text-aux text-muted transition-colors duration-150 ease-out hover:border-lineStrong hover:text-text disabled:opacity-40"
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Una opción que se elige tocando: palomita que entra con resorte. */
function ChoiceChip({
  selected,
  onClick,
  children,
  compact = false,
}: {
  selected: boolean
  onClick: () => void
  children: React.ReactNode
  compact?: boolean
}) {
  const reduceMotion = useReducedMotion()
  return (
    <motion.button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      whileTap={reduceMotion ? undefined : { scale: 0.96 }}
      className={cn(
        'flex min-h-[48px] min-w-0 items-center gap-2 rounded-button border text-left text-aux transition-colors duration-150 ease-out',
        compact ? 'justify-center px-1' : 'px-3',
        selected ? 'border-accent bg-accentDim text-text' : 'border-line bg-surface text-muted hover:border-lineStrong hover:text-text',
      )}
    >
      {!compact && (
        <span
          className={cn(
            'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 ease-out',
            selected ? 'border-accent bg-accent text-ink' : 'border-lineStrong',
          )}
        >
          <AnimatePresence initial={false}>
            {selected && (
              <motion.span
                initial={reduceMotion ? false : { scale: 0 }}
                animate={{ scale: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { scale: 0 }}
                transition={{ type: 'spring', stiffness: 500, damping: 24 }}
              >
                <Check size={12} aria-hidden="true" />
              </motion.span>
            )}
          </AnimatePresence>
        </span>
      )}
      <span className="min-w-0">{children}</span>
    </motion.button>
  )
}

function DayPicker({ label, days, onChange }: { label: string; days: number[]; onChange: (days: number[]) => void }) {
  return (
    <div className="grid grid-cols-7 gap-1.5" role="group" aria-label={`Días: ${label}`}>
      {WEEK_DAY_ORDER.map((day) => {
        const on = days.includes(day)
        return (
          <button
            key={day}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? days.filter((item) => item !== day) : [...days, day].sort((a, b) => a - b))}
            className={cn(
              'flex h-10 min-w-0 items-center justify-center rounded-button border text-aux transition-colors duration-150 ease-out',
              on ? 'border-accent bg-accent text-ink' : 'border-line bg-elevated text-muted hover:text-text',
            )}
          >
            {DAY_INITIAL[day]}
          </button>
        )
      })}
    </div>
  )
}

function TimeField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-micro text-muted">{label}</span>
      <Input
        type="time"
        step={900}
        value={clock(value)}
        onChange={(event) => {
          const next = fromClock(event.target.value)
          if (next !== null) onChange(next)
        }}
        // Letra normal (no de ancho fijo): "11:00 p. m." cabe en media pantalla de teléfono.
        className="!px-2.5 tabular-nums"
      />
    </label>
  )
}

function TimeRange({
  label,
  startMin,
  endMin,
  onChange,
}: {
  label: string
  startMin: number
  endMin: number
  onChange: (startMin: number, endMin: number) => void
}) {
  return (
    <div className="grid grid-cols-2 gap-3" role="group" aria-label={`Horas: ${label}`}>
      <TimeField label="Desde" value={startMin} onChange={(value) => onChange(value, Math.max(endMin, value + 15))} />
      <TimeField label="Hasta" value={endMin} onChange={(value) => onChange(Math.min(startMin, value - 15), value)} />
    </div>
  )
}

function PlacesStep({
  places,
  transport,
  onChange,
  onNext,
  onListening,
  onUnknown,
}: {
  places: Array<{ name: string; kind: PlaceKind }>
  transport: TransportModeId[]
  onChange: (patch: Partial<Draft>) => void
  onNext: () => void
  onListening: (listening: boolean) => void
  onUnknown: () => void
}) {
  const [custom, setCustom] = useState('')
  const [reading, setReading] = useState(false)
  // "Me muevo de mi casa a la escuela, a veces en camión y a veces en moto": reglas y Haiku.
  const hear = async (text: string) => {
    setReading(true)
    const answer = await parsePlacesAnswer(text)
    setReading(false)
    if (!answer.places.length && !answer.transport.length) {
      onUnknown()
      return
    }
    const known = new Set(places.map((place) => place.name.toLowerCase()))
    onChange({
      places: [...places, ...answer.places.filter((place) => !known.has(place.name.toLowerCase()))],
      // Si dijo cómo se mueve, eso manda; si no, se queda lo que había.
      transport: answer.transport.length ? answer.transport : transport,
    })
  }
  const add = () => {
    const name = custom.trim()
    if (!name || places.some((place) => place.name.toLowerCase() === name.toLowerCase())) return
    onChange({ places: [...places, { name, kind: 'otro' }], transport })
    setCustom('')
  }
  return (
    <Question title="¿A qué lugares te mueves y cómo?" why="Para dejar tiempo de traslado entre lugares. No te pido tu ubicación.">
      <div className="flex flex-col gap-2">
        <span className="text-aux text-text">Tus lugares</span>
        <ul className="flex flex-wrap gap-2">
          <AnimatePresence initial={false}>
            {places.map((place) => (
              <motion.li
                key={place.name}
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ duration: 0.18 }}
              >
                <span className="flex min-h-[40px] items-center gap-1 rounded-full border border-accent bg-accentDim pl-3 pr-1 text-aux text-text">
                  {place.name}
                  <button
                    type="button"
                    aria-label={`Quitar ${place.name}`}
                    onClick={() => onChange({ places: places.filter((item) => item.name !== place.name), transport })}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors duration-150 ease-out hover:text-text"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            add()
          }}
        >
          <Input value={custom} onChange={(event) => setCustom(event.target.value)} placeholder="Otro lugar (Gym, casa de mi abuela…)" maxLength={40} />
          <Button type="submit" aria-label="Agregar lugar" className="shrink-0">
            <Plus size={16} aria-hidden="true" />
          </Button>
        </form>
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-aux text-text">¿Cómo te mueves?</span>
        <div className="grid grid-cols-2 gap-2">
          {TRANSPORTS.map((mode) => {
            const selected = transport.includes(mode)
            return (
              <ChoiceChip
                key={mode}
                selected={selected}
                onClick={() =>
                  onChange({
                    places,
                    transport: selected ? transport.filter((item) => item !== mode) : [...transport, mode],
                  })
                }
              >
                <span className="flex min-w-0 items-center gap-2">
                  <ModeIcon mode={mode} />
                  {MODE_LABEL[mode].charAt(0).toUpperCase() + MODE_LABEL[mode].slice(1)}
                </span>
              </ChoiceChip>
            )
          })}
        </div>
      </div>
      <AnswerByVoice
        label={reading ? 'Acomodando lo que dijiste…' : 'Decir a dónde me muevo y cómo'}
        onListening={onListening}
        onAnswer={(text) => void hear(text)}
      />
      <NextButton
        onClick={() => {
          // Lo que se ve es lo que se guarda, aunque no haya tocado nada.
          onChange({ places, transport })
          onNext()
        }}
      />
    </Question>
  )
}

function PhraseStep({
  phrase,
  example,
  onChange,
  onBuild,
}: {
  phrase: string
  example: string
  onChange: (phrase: string) => void
  onBuild: () => void
}) {
  const [listening, setListening] = useState(false)
  const session = useRef<SpeechSession | null>(null)
  const stopLevel = useRef<(() => void) | null>(null)
  const canDictate = speechSupported()

  const stop = () => {
    session.current?.abort()
    session.current = null
    stopLevel.current?.()
    stopLevel.current = null
    setListening(false)
  }

  useEffect(() => stop, [])

  const dictate = async () => {
    if (listening) {
      stop()
      return
    }
    const base = phrase.trim()
    session.current = startSpeech({
      onText: (text) => onChange(base ? `${base} ${text}` : text),
      onEnd: stop,
      onError: stop,
    })
    if (!session.current) return
    setListening(true)
    try {
      stopLevel.current = await startMicLevel()
    } catch {
      // Sin medidor: el dictado sigue igual.
    }
  }

  return (
    <Question title="Dime qué tienes esta semana" why="Cuéntamelo como se lo contarías a un amigo.">
      <div className="relative">
        <Textarea
          rows={5}
          value={phrase}
          onChange={(event) => onChange(event.target.value)}
          placeholder="El viernes entrego el reporte y el martes voy al dentista a las 4…"
          aria-label="Tu semana en una frase"
          className="pb-16"
        />
        {canDictate && (
          <button
            type="button"
            onClick={() => void dictate()}
            aria-label={listening ? 'Dejar de dictar' : 'Dictar'}
            aria-pressed={listening}
            className="absolute bottom-3 right-3 flex h-12 w-12 items-center justify-center rounded-full border border-line bg-elevated transition-colors duration-150 ease-out hover:border-lineStrong"
          >
            {listening ? <ListeningRing size={32} live awake /> : <Mic size={20} className="text-text" aria-hidden="true" />}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => onChange(example)}
        className="flex items-start gap-2 rounded-card border border-dashed border-lineStrong p-3 text-left text-aux text-muted transition-colors duration-150 ease-out hover:text-text"
      >
        <Sparkles size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
        <span className="flex flex-col gap-0.5">
          <span className="text-text">Probar con un ejemplo</span>
          <span>{example}</span>
        </span>
      </button>
      <NextButton
        onClick={() => {
          stop()
          onBuild()
        }}
        label={phrase.trim() ? 'Armar mi semana' : 'Empezar con la semana libre'}
      />
    </Question>
  )
}

/** Prender o apagar la voz de AORA en la bienvenida. */
function MuteButton({ muted, onToggle }: { muted: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={muted}
      aria-label={muted ? 'Activar la voz de AORA' : 'Silenciar la voz de AORA'}
      className="flex h-10 w-10 items-center justify-center rounded-full text-muted transition-colors duration-150 ease-out hover:bg-elevated hover:text-text"
    >
      {muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
    </button>
  )
}

/**
 * Contestar hablando: abre el micrófono, el aro de arriba sigue tu voz y, al callarte, entrega
 * lo que entendió. Sin reconocimiento de voz en el navegador, no aparece.
 */
function AnswerByVoice({
  label,
  onAnswer,
  onListening,
}: {
  label: string
  onAnswer: (text: string) => void
  onListening: (listening: boolean) => void
}) {
  const [listening, setListening] = useState(false)
  // Lo que va oyendo, a la vista: así se sabe que sí está grabando. Se queda al terminar.
  const [transcript, setTranscript] = useState('')
  const reduceMotion = useReducedMotion()
  const session = useRef<SpeechSession | null>(null)
  const stopLevel = useRef<(() => void) | null>(null)
  const heard = useRef('')
  const handlers = useRef({ onAnswer, onListening })
  handlers.current = { onAnswer, onListening }

  const stop = (deliver: boolean) => {
    session.current?.abort()
    session.current = null
    stopLevel.current?.()
    stopLevel.current = null
    setListening(false)
    handlers.current.onListening(false)
    const text = heard.current.trim()
    heard.current = ''
    if (deliver && text) handlers.current.onAnswer(text)
  }

  // Al salir del paso se cierra el micrófono.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => stop(false), [])

  if (!speechSupported()) return null

  const start = async () => {
    if (listening) {
      stop(true)
      return
    }
    stopSpeaking()
    heard.current = ''
    setTranscript('')
    session.current = startSpeech({
      onText: (text) => {
        heard.current = text
        setTranscript(text)
      },
      onEnd: () => stop(true),
      onError: () => stop(false),
    })
    if (!session.current) return
    setListening(true)
    handlers.current.onListening(true)
    try {
      stopLevel.current = await startMicLevel()
    } catch {
      // Sin medidor: se escucha igual.
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => void start()}
        aria-pressed={listening}
        className={cn(
          'flex min-h-[48px] items-center justify-center gap-2 rounded-button border text-aux transition-colors duration-150 ease-out',
          listening ? 'border-accent bg-accentDim text-text' : 'border-line bg-surface text-muted hover:border-lineStrong hover:text-text',
        )}
      >
        {listening ? <ListeningRing size={20} live awake /> : <Mic size={16} aria-hidden="true" />}
        {listening ? 'Te escucho… toca para terminar' : label}
      </button>
      <AnimatePresence initial={false}>
        {(listening || transcript) && (
          <motion.div
            key="transcripcion"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE }}
            aria-live="polite"
            className="flex min-h-[48px] items-start gap-2 rounded-button border border-line bg-elevated px-3 py-2.5"
          >
            <span className="shrink-0 pt-px text-micro text-muted">{listening ? 'Oigo' : 'Oí'}</span>
            <span className={cn('min-w-0 text-body', transcript ? 'text-text' : 'text-muted')}>
              {transcript || 'Habla cuando quieras…'}
              {listening && (
                <span aria-hidden="true" className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse bg-accent" />
              )}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Subir la foto o el PDF del horario: la IA lo lee y llena los bloques fijos. */
function ScheduleUpload({
  onRead,
  onFail,
}: {
  onRead: (blocks: Parameters<typeof scheduleFromImport>[0]) => void
  onFail: () => void
}) {
  const input = useRef<HTMLInputElement | null>(null)
  const [state, setState] = useState<{ busy: boolean; message: string | null; ok: boolean }>({ busy: false, message: null, ok: false })

  const pick = async (file: File | undefined) => {
    if (!file) return
    setState({ busy: true, message: null, ok: false })
    const result = await importSchedule(file)
    if (input.current) input.current.value = ''
    if (!result.ok) {
      setState({ busy: false, message: result.message, ok: false })
      onFail()
      return
    }
    if (!result.legible || !result.blocks.length) {
      setState({ busy: false, message: 'No alcancé a leer un horario ahí. Prueba con una foto más clara o ajústalo abajo.', ok: false })
      onFail()
      return
    }
    setState({ busy: false, message: `Leí ${result.blocks.length === 1 ? '1 bloque' : `${result.blocks.length} bloques`}. Revisa que estén bien.`, ok: true })
    onRead(result.blocks)
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={input}
        type="file"
        accept={HORARIO_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => void pick(event.target.files?.[0])}
      />
      <Button fullWidth loading={state.busy} onClick={() => input.current?.click()}>
        <FileUp size={16} aria-hidden="true" />
        {state.busy ? 'Leyendo tu horario…' : 'Subir foto o PDF de mi horario'}
      </Button>
      {state.message && (
        <p role="status" className={cn('text-aux', state.ok ? 'text-text' : 'text-warn')}>
          {state.message}
        </p>
      )}
    </div>
  )
}
