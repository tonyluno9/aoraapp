import type { AuraMemory, Goal, LearnedDuration, NudgeLevel } from '../../types'
/**
 * Forma de las filas de Postgres que la app lee y escribe (docs/03-arquitectura.md §5.1).
 * Solo las columnas que el cliente usa; las de servicio (plan, facturación) no se tocan.
 */

export type TableName =
  | 'tasks'
  | 'places'
  | 'transport_modes'
  | 'resources'
  | 'constraints'
  | 'profiles'
  | 'preferences'
  | 'availability'
  | 'fixed_blocks'
  | 'sleep_logs'
  | 'location_reminders'

export interface TaskRow {
  id: string
  user_id: string
  /** Meta a la que pertenece la sesión (migración 4000). */
  goal_id?: string | null
  title: string
  notes: string | null
  category: string
  priority: string
  duration_min: number
  duration_estimated: boolean
  scheduled_at: string | null
  deadline: string | null
  preferred_day: string | null
  locked: boolean
  source: string
  place_id: string | null
  attendance: 'presente' | 'desatendida'
  resource_id: string | null
  setup_min: number | null
  teardown_min: number | null
  parent_id: string | null
  series_id: string | null
  recurrence: RecurrenceJson | null
  occurrence_date: string | null
  completion_rule: 'manual' | 'al_llegar'
  reminder_min: number | null
  completed_at: string | null
  deleted_at?: string | null
  updated_at?: string
}

export interface RecurrenceJson {
  freq: 'daily' | 'weekly' | 'monthly'
  interval: number
  by_day: number[]
  by_month_day: number | null
  time_min: number | null
  until: string | null
  count: number | null
  /** Días que se quitaron de la serie (YYYY-MM-DD). */
  skip?: string[]
}

export interface PlaceRow {
  id: string
  user_id: string
  name: string
  kind: string
  address: string | null
  lat: number | null
  lng: number | null
  radius_m: number
  google_place_id?: string | null
  aliases?: string[]
  travel_mode?: string | null
  travel_min?: number | null
}

export interface TransportRow {
  id: string
  user_id: string
  mode: 'coche' | 'moto' | 'transporte_publico' | 'bici' | 'a_pie'
  enabled: boolean
  available: boolean
  unavailable_until: string | null
  note: string | null
  rank: number
}

export interface ResourceRow {
  id: string
  user_id: string
  name: string
  kind: string
  place_id: string | null
  concurrency: number
  runs_overnight: boolean
  /** null = siempre. La app guarda aquí también los límites de un día. */
  available_windows: {
    windows?: Array<{ days: number[]; start_min: number; end_min: number }>
    limits?: Array<{ date: string; until_min: number }>
  } | null
}

export interface ConstraintRow {
  id: string
  user_id: string
  kind: 'no_antes_de' | 'no_despues_de' | 'bloqueo' | 'recurso_ventana' | 'ventana_categoria'
  resource_id: string | null
  category: string | null
  start_min: number | null
  end_min: number | null
  days: number[]
  valid_from: string | null
  valid_until: string | null
  source: 'regla' | 'ia' | 'manual'
  source_text: string | null
}

export interface ProfileRow {
  id: string
  display_name: string | null
  age: number | null
  timezone: string
  occupation: string | null
  sleep_target_min: number
  sleep_start_min: number
  wake_min: number
  auto_complete_on_arrival: 'preguntar' | 'automatico'
  location_enabled: boolean
  plan_id?: string
}

export interface PreferencesRow {
  user_id: string
  gap_min: number
  default_travel_min: number
  focus_block_min: number
  preferred_windows: Record<string, { start_min: number; end_min: number }>
  notification_settings: { enabled?: boolean; lead_min?: number; aura_nudges?: NudgeLevel } | null
  /** Lo que Aura sabe de la persona y si puede aprender (migración 2000). */
  aura_memory?: AuraMemory[]
  memory_enabled?: boolean
  /** Tiempo real ÷ planeado por tipo de tarea (src/lib/learning.ts). */
  learned_durations?: Record<string, LearnedDuration>
  /** Resumen de la plática con Aura y último repaso nocturno (migración 3000). */
  aura_summary?: { text: string; updatedAt: string } | null
  aura_reviewed_at?: string | null
  /** Metas que avanzan solas (migración 4000). */
  goals?: Goal[]
}

export interface AvailabilityRow {
  user_id: string
  days: number[]
  start_min: number
  end_min: number
}

export interface FixedBlockRow {
  id: string
  user_id: string
  label: string
  kind: 'fijo' | 'dormir' | 'turno'
  days: number[]
  start_min: number
  end_min: number
  place_id: string | null
  valid_from: string | null
  valid_until: string | null
}

export interface SleepLogRow {
  id: string
  user_id: string
  night_of: string
  duration_min: number
  source: 'manual' | 'pregunta' | 'frase'
}

export interface LocationReminderRow {
  id: string
  user_id: string
  task_id: string | null
  place_id: string
  trigger: 'cerca' | 'al_llegar' | 'al_salir' | 'en_ruta'
  radius_m: number
  message: string
  active: boolean
  cooldown_min: number
  last_fired_at: string | null
}
