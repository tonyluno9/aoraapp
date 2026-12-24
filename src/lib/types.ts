export type Category = 'escuela' | 'trabajo' | 'salud' | 'personal' | 'deporte'
export type Priority = 'alta' | 'media' | 'baja'
export type TaskStatus = 'programada' | 'completada' | 'pendiente' | 'vencida'
export type TaskSource = 'voz' | 'texto' | 'manual' | 'calendario'
export type ExternalOrigin = 'google' | 'apple'
export type Recurrence = 'diaria' | 'semanal' | null

export interface Task {
  id: string
  title: string
  notes?: string
  category: Category
  priority: Priority
  status: TaskStatus
  /** Duración estimada en minutos. */
  durationMin: number
  /** ISO; null si está sin agendar. */
  scheduledAt: string | null
  deadline: string | null
  /** true = bloque fijo, no se puede mover. */
  locked: boolean
  source: TaskSource
  externalOrigin?: ExternalOrigin
  reminderMin?: number
  /** Repetición antigua (v2). Se sigue leyendo; las nuevas usan `recurrenceRule`. */
  recurrence?: Recurrence

  /** Lugar donde ocurre la tarea. Sin lugar = no se calcula traslado. */
  placeId?: string
  /**
   * 'presente' (por defecto): la persona está ocupada toda la duración.
   * 'desatendida': una máquina trabaja sola (impresora 3D, lavadora, render); la persona
   * solo está ocupada `setupMin` al arrancar y `teardownMin` al retirar.
   */
  attendance?: Attendance
  /** Minutos para arrancar una tarea desatendida. */
  setupMin?: number
  /** Minutos para retirar o cerrar una tarea desatendida. */
  teardownMin?: number
  /** Recurso que usa (impresora, cuota de una herramienta…). */
  resourceId?: string
  /** Tarea madre cuando una tarea grande se parte en pasos. */
  parentId?: string
  /** Personas con las que se comparte (correos o identificadores). */
  sharedWith?: string[]
  recurrenceRule?: RecurrenceRule
  /** Serie a la que pertenece una repetición; la plantilla usa su propio id. */
  seriesId?: string
  /** Meta a la que pertenece esta sesión (src/lib/goals.ts). */
  goalId?: string
}

/**
 * Una meta que avanza sola (docs/17 §3.3): un hábito ("gimnasio 3 veces por semana") o un
 * proyecto con fecha ("aprobar cálculo para el 12 de diciembre"). AORA agenda sus sesiones cada
 * semana y, si una no se hizo, la vuelve a acomodar.
 */
export interface Goal {
  id: string
  title: string
  /** El nombre de cada sesión en el calendario ("Gimnasio", "Estudiar cálculo"). */
  sessionTitle: string
  category: Category
  kind: 'habito' | 'proyecto'
  /** Sesiones por semana (en un proyecto, el ritmo mínimo). */
  perWeek: number
  sessionMin: number
  /** Proyecto: tiempo total que pide (si se dijo). */
  totalMin?: number
  /** Proyecto: fecha límite (YYYY-MM-DD). */
  deadline?: string
  /** Días de la semana que prefiere (0 = domingo). Vacío = cualquiera. */
  days?: number[]
  /** Hora que prefiere (minutos del día), la del recomendador: se usa si cabe ese día. */
  preferredMin?: number
  /** La hora la dijo la persona ("a las 6"): se respeta aunque caiga fuera de su horario libre. */
  fixedTime?: boolean
  /** Dónde se hace ("tu Gimnasio"): sus sesiones llevan el viaje desde casa. */
  placeId?: string
  /** Armada por un preset (docs/19): sus sesiones alternan nombre y detalle (Torso / Pierna…). */
  preset?: { id: 'gimnasio'; training: 'normal' | 'hipertrofia' | 'fuerza' | 'cardio' } | { id: 'correr' | 'futbol' | 'idioma' | 'escuela'; training: string }
  status: 'activa' | 'pausada' | 'cumplida'
  createdAt: string
}

export type Attendance = 'presente' | 'desatendida'

export interface RecurrenceRule {
  freq: 'diaria' | 'semanal' | 'mensual'
  /** 0 domingo a 6 sábado. En 'semanal' son los días; en 'diaria' limita a esos días. */
  days?: number[]
  /** Día del mes para 'mensual'; si el mes no lo tiene, ese mes se salta. */
  dayOfMonth?: number
  /** ISO; última fecha en la que puede haber repetición. */
  until?: string
  /** Días (YYYY-MM-DD) que se quitaron o se movieron: esa repetición no se vuelve a crear. */
  skip?: string[]
}

export type PlaceKind = 'casa' | 'escuela' | 'trabajo' | 'gimnasio' | 'tienda' | 'otro'

export interface Place {
  id: string
  name: string
  kind: PlaceKind
  address?: string
  lat?: number
  lng?: number
  /** Radio para "llegaste" y recordatorios por lugar, en metros. */
  radiusM: number
  /** Otros nombres con los que hablas de él ("la facu", "Facultad de Ingeniería", "CU"). */
  aliases?: string[]
  /** En qué vas a este lugar (lo preguntó Aura la primera vez). */
  mode?: TransportModeId
  /** Lo que te toma llegar desde casa con `mode`, en minutos (Maps lo calculó y tú lo confirmaste). */
  travelMin?: number
}

export type TransportModeId = 'coche' | 'moto' | 'transporte' | 'bici' | 'pie'

export interface TransportMode {
  mode: TransportModeId
  available: boolean
  /** ISO de la fecha en la que vuelve a estar disponible ("el coche sale del taller el viernes"). */
  until?: string
  note?: string
}

/** Tramo semanal de minutos desde medianoche. */
export interface ResourceWindow {
  /** 0 domingo a 6 sábado. */
  days: number[]
  startMin: number
  endMin: number
}

/**
 * Algo que hace trabajos o solo está disponible a ciertas horas: una impresora 3D, una
 * lavadora, o "mi límite de Claude se acaba a las 3" (disponible hasta las 15:00).
 * Un recurso corre un trabajo a la vez.
 */
export interface Resource {
  id: string
  name: string
  placeId?: string
  /** Horario semanal en que se puede usar. Sin ventanas = siempre. */
  windows?: ResourceWindow[]
  /** Límites de un solo día: ese día solo se puede usar hasta `untilMin`. */
  limits?: Array<{ date: string; untilMin: number }>
}

export interface TimeWindow {
  startMin: number
  endMin: number
}

export interface Profile {
  age?: number
  timezone: string
  /** Minutos de sueño que quiere la persona. */
  sleepTargetMin: number
  /** Hora de dormir, minutos desde medianoche. */
  bedtimeMin: number
  /** Hora de despertar, minutos desde medianoche. */
  wakeMin: number
  /** Horas favoritas por categoría. Son preferencia, no regla. */
  preferredWindows: Partial<Record<Category, TimeWindow>>
  /** Descanso mínimo entre tareas, en minutos. */
  breakMin: number
  /** Traslado por defecto entre lugares distintos cuando no hay mapa. */
  travelBufferMin: number
  autoCompleteOnArrival: 'preguntar' | 'automatico'
  /** Ubicación activada por la persona (opt-in explícito). */
  locationEnabled?: boolean
  /** Avisos locales (y push si hay llaves) activados por la persona. */
  notificationsEnabled?: boolean
  /** Minutos de aviso antes de cada tarea (por defecto 10). */
  reminderLeadMin?: number
  /** A qué se dedica ("estudiante", "impresión 3D"…). */
  occupation?: string
  /** Bloques de concentración preferidos, en minutos. */
  focusBlockMin?: number
  /** Lo que Aura sabe de la persona (docs/09 §4.4b): notas cortas que se pueden ver y borrar. */
  memories?: AuraMemory[]
  /** "Que Aura aprenda de lo que le digo" (por defecto, sí). */
  memoryEnabled?: boolean
  /** Cuánto tarda de verdad en cada tipo de tarea, comparado con lo planeado (src/lib/learning.ts). */
  learnedDurations?: Record<string, LearnedDuration>
  /** Lo importante de pláticas anteriores con Aura, para retomar donde se quedaron (docs/17 §3.1). */
  conversationSummary?: { text: string; updatedAt: string }
  /** Cuándo fue el último repaso nocturno que se trajo del servidor (docs/17 §3.2). */
  memoryReviewedAt?: string
  /** Metas que avanzan solas (docs/17 §3.3). */
  goals?: Goal[]
  /** Qué tanto avisa Aura por su cuenta (docs/17 §3.4). Por defecto, 'normal'. */
  auraNudges?: NudgeLevel
}

export type NudgeLevel = 'apagado' | 'poco' | 'normal' | 'mucho'

export type MemoryKind = 'preferencia' | 'persona' | 'lugar' | 'proyecto' | 'rutina' | 'patron' | 'meta' | 'otro'

export interface AuraMemory {
  id: string
  /** Una frase corta en segunda persona: "Estudias mejor de noche". */
  text: string
  kind: MemoryKind
  createdAt: string
  updatedAt: string
  /** 'dicho': lo dijo la persona; 'notado': Aura lo notó en el repaso nocturno. */
  source?: 'dicho' | 'notado'
}

export interface LearnedDuration {
  /** Tiempo real ÷ tiempo planeado (1.5 = tarda 50 % más). */
  ratio: number
  samples: number
  /** La palabra que agrupa ("ensayo", "gimnasio"), para mostrarla. */
  label: string
  updatedAt: string
}

export type LocationTrigger = 'cerca' | 'en' | 'en_ruta'

/** "Recuérdame el pan cuando pase cerca de la panadería". */
export interface LocationReminder {
  id: string
  text: string
  placeId: string
  /** cerca: al pasar cerca · en: al llegar o estar ahí · en_ruta: al ir hacia ese lugar. */
  trigger: LocationTrigger
  active: boolean
  /** ISO de la última vez que se avisó (para no repetir). */
  lastFiredAt?: string
  /** Radio propio en metros (por defecto, 300 para "cerca" y el del lugar para "en"). */
  radiusM?: number
}

export interface SleepLog {
  /** yyyy-MM-dd del día en que se despertó. */
  date: string
  minutes: number
}

/** Restricción de un solo día: "hoy no puedo después de las 8". */
export interface DayConstraint {
  /** yyyy-MM-dd */
  date: string
  /** Desde qué hora sí puede (minutos desde medianoche). */
  startMin?: number
  /** Hasta qué hora puede (minutos desde medianoche). */
  endMin?: number
  /** true: ese día no se planea nada ("el sábado no puedo", vacaciones). */
  blocked?: boolean
  note?: string
}

/** Datos del perfil que el intérprete saca de una frase. */
export type ProfileUpdate =
  | { kind: 'transporte'; mode: TransportModeId; available: boolean; until?: string; note?: string }
  | { kind: 'disponibilidad-dia'; date: string; endMin?: number; startMin?: number }
  | { kind: 'sueno'; sleepTargetMin: number }
  | { kind: 'despertar'; wakeMin: number }
  | { kind: 'edad'; age: number }
  | { kind: 'limite-recurso'; resourceName: string; untilMin: number; date: string }
  | { kind: 'lugar'; name: string; placeKind: PlaceKind; known: boolean; placeId?: string }
  | { kind: 'bloqueo-dia'; date: string }
  | { kind: 'dormir'; bedtimeMin: number }
  | { kind: 'nombre'; name: string }
  | { kind: 'registro-sueno'; date: string; minutes: number }
  | { kind: 'ventana-categoria'; category: Category; startMin: number; endMin: number }
  | { kind: 'recurso'; resourceId: string; name: string; placeId?: string }
  | { kind: 'ventana-recurso'; resourceName: string; days: number[]; startMin: number; endMin: number }
  | { kind: 'bloque-ocupado'; date: string; startMin: number; endMin: number; label: string }
  | { kind: 'bloque-fijo'; label: string; days: number[]; startMin: number; endMin: number }
  | { kind: 'ocupacion'; occupation: string }
  | {
      kind: 'recordatorio-lugar'
      text: string
      placeName: string
      placeKind: PlaceKind
      trigger: LocationTrigger
      /** Lugar guardado que se reconoció (o el id con el que se creará). */
      placeId?: string
    }

export interface FixedBlock {
  id: string
  label: string
  /** 0 domingo a 6 sábado. */
  days: number[]
  startMin: number
  endMin: number
  /** Lugar donde ocurre el bloque (las clases en la escuela). */
  placeId?: string
}

export interface Availability {
  /** 0 domingo a 6 sábado. */
  days: number[]
  /** Minutos desde medianoche. */
  startMin: number
  endMin: number
  fixedBlocks: FixedBlock[]
}

export interface User {
  name: string
  email: string
  plan: 'gratis' | 'pro'
}

export type IntegrationId = 'google' | 'apple' | 'notion' | 'slack' | 'todoist' | 'teams'

export interface Integration {
  id: IntegrationId
  name: string
  description: string
  connected: boolean
  /** false = próximamente. */
  available: boolean
}

export type CapacityState = 'holgado' | 'equilibrado' | 'apretado' | 'sobrecargado'

export const CATEGORIES: Category[] = ['escuela', 'trabajo', 'salud', 'personal', 'deporte']
export const PRIORITIES: Priority[] = ['alta', 'media', 'baja']

export const CATEGORY_LABEL: Record<Category, string> = {
  escuela: 'escuela',
  trabajo: 'trabajo',
  salud: 'salud',
  personal: 'personal',
  deporte: 'deporte',
}

export const PRIORITY_LABEL: Record<Priority, string> = {
  alta: 'prioridad alta',
  media: 'prioridad media',
  baja: 'prioridad baja',
}

export const STATE_LABEL: Record<CapacityState, string> = {
  holgado: 'Día holgado',
  equilibrado: 'Día equilibrado',
  apretado: 'Día apretado',
  sobrecargado: 'Día sobrecargado',
}
