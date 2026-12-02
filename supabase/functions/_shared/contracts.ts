/**
 * Contrato entre la app (navegador) y las Edge Functions de Supabase.
 *
 * Solo tipos y constantes, sin APIs de Deno ni del navegador: lo importan los dos lados.
 * La app lo importa con ruta relativa; las funciones, con `../_shared/contracts.ts`.
 * Fuente: docs/03-arquitectura.md §8 y docs/04-ia.md §4–§8. Si cambias algo aquí,
 * actualiza esos documentos.
 */

// ── IA ────────────────────────────────────────────────────────────────────────

export type AIAction =
  | 'interpret'
  | 'estimate'
  | 'analyze_day'
  | 'replan'
  | 'ask'
  | 'profile_update'
  | 'aura'

export type AIModel = 'claude-haiku-5-5' | 'claude-sonnet-5-5'

export const AI_MODELS = {
  default: 'claude-haiku-5-5',
  escalation: 'claude-sonnet-5-5',
} as const satisfies Record<string, AIModel>

/** Texto máximo que acepta la función, tras normalizar NFC y espacios. */
export const AI_MAX_TEXT_CHARS = 600

/** Confianza mínima del intérprete local para no llamar a la IA. */
export const AI_CONFIDENCE_THRESHOLD = 0.8

export interface AIContext {
  /** Agenda compacta (docs/04-ia.md §3). */
  agenda: string
  /** ISO del momento en que la persona habló. */
  now: string
  tz: string
  locale: 'es-MX'
}

/** Lo que entendió el intérprete local; ayuda a la IA y ahorra tokens. */
export interface AIParserHint {
  confidence: number
  reasons: string[]
  /** Resumen de una línea por tarea: `"Título" → 30m vence vie`. */
  summary?: string[]
}

export interface AIRequest {
  action: AIAction
  text?: string
  context: AIContext
  parser?: AIParserHint
  /** Datos por acción: números de analyze_day, movibles de replan, huecos de ask, título de estimate. */
  payload?: Record<string, unknown>
  options?: { allowEscalation?: boolean; wantSteps?: boolean }
}

export interface AIQuotaInfo {
  /** Bolsa a la que se cargó (plan_quotas.action): 'frase', 'replan', 'analyze_day', 'escalation'. */
  bucket: string
  remaining: number
  resets_at: string
}

export interface AIUsageInfo {
  input_tokens: number
  output_tokens: number
  cost_usd: number
}

export interface AISuccess<R = unknown> {
  ok: true
  action: AIAction
  model: AIModel
  cached: boolean
  escalated: boolean
  result: R
  usage: AIUsageInfo
  quota: AIQuotaInfo
}

export type AIErrorCode =
  | 'unauthenticated'
  | 'too_long'
  | 'off_topic'
  | 'blocked'
  | 'rate_limited'
  | 'quota_exceeded'
  | 'cost_cap'
  | 'ai_unavailable'
  | 'invalid_output'
  | 'refusal'
  | 'bad_request'

export interface AIFailure {
  ok: false
  error: AIErrorCode
  message_es: string
  retry_after_s?: number
  resets_at?: string
}

export type AIResponse<R = unknown> = AISuccess<R> | AIFailure

// ── Salidas por acción (docs/04-ia.md §5) ─────────────────────────────────────

export type Hhmm = string // 'HH:MM' 24 h
export type IsoDate = string // 'YYYY-MM-DD'

export interface InterpretTask {
  title: string
  category: 'escuela' | 'trabajo' | 'salud' | 'personal' | 'deporte'
  priority: 'alta' | 'media' | 'baja'
  duration_min: number | null
  duration_estimated: boolean
  day: IsoDate | null
  time: Hhmm | null
  /** 'YYYY-MM-DDTHH:MM' hora local. */
  deadline: string | null
  alt_days: IsoDate[]
  /** Código de la agenda compacta (c, e…) o nombre nuevo. */
  place: string | null
  attendance: 'presente' | 'desatendida'
  /** Código de recurso (r1…) o nombre nuevo ("Impresora 3D"). */
  resource: string | null
  setup_min: number | null
  teardown_min: number | null
  /** Va después de la tarea con este índice (secuencias). */
  after_index: number | null
  steps: Array<{ title: string; duration_min: number }>
  /** Pidió que se le recuerde: minutos antes de avisar (0 = a la hora). -1 o ausente: no. */
  reminder_min?: number
  recurrence: {
    freq: 'daily' | 'weekly' | 'monthly'
    interval: number
    by_day: number[]
    by_month_day: number | null
    until: IsoDate | null
  } | null
}

export type ConstraintKind =
  | 'no_antes_de'
  | 'no_despues_de'
  | 'bloqueo'
  | 'recurso_ventana'
  | 'ventana_categoria'
  | 'transporte_no_disponible'
  | 'transporte_disponible'

export interface InterpretConstraint {
  kind: ConstraintKind
  /** Recurso, categoría o medio (coche, moto…). */
  subject: string | null
  start: Hhmm | null
  end: Hhmm | null
  /** 0 domingo a 6 sábado; vacío = todos. */
  days: number[]
  valid_from: IsoDate | null
  valid_until: IsoDate | null
}

export interface InterpretResult {
  tasks: InterpretTask[]
  constraints: InterpretConstraint[]
  clarification: string | null
  clarification_options: string[]
  needs_escalation: boolean
  off_topic: boolean
}

export interface EstimateResult {
  duration_min: number
  min_min: number
  max_min: number
  attendance: 'presente' | 'desatendida'
  machine_min: number | null
  steps: Array<{ title: string; duration_min: number }>
  off_topic: boolean
}

export interface AnalyzeDayResult {
  headline: string
  bullets: string[]
  tone: 'animo' | 'neutral' | 'alerta'
  suggestion_ids: string[]
  off_topic: boolean
}

export type ReplanRuleKind =
  | 'ventana_categoria'
  | 'no_antes_de'
  | 'no_despues_de'
  | 'liberar_dia'
  | 'agrupar_dia'
  | 'descansos'
  | 'bloque_concentracion'

export interface ReplanResult {
  rules: Array<{
    kind: ReplanRuleKind
    category: string | null
    days: number[]
    start: Hhmm | null
    end: Hhmm | null
    value_min: number | null
  }>
  moves: Array<{ id: string; day: IsoDate; time: Hhmm | null }>
  explanation: string
  clarification: string | null
  needs_escalation: boolean
  off_topic: boolean
}

export interface AskResult {
  answer: string
  fits: boolean | null
  proposal: {
    title: string
    day: IsoDate
    time: Hhmm | null
    duration_min: number
    place: string | null
  } | null
  needs_more_info: string | null
  off_topic: boolean
}

export type ProfileFactKey =
  | 'age'
  | 'display_name'
  | 'occupation'
  | 'sleep_target_min'
  | 'sleep_start'
  | 'wake'
  | 'shift'
  | 'transport'
  | 'place'
  | 'fixed_block'
  | 'preferred_window'

export interface ProfileUpdateResult {
  facts: Array<{
    key: ProfileFactKey
    value: string
    days: number[]
    valid_from: IsoDate | null
    valid_until: IsoDate | null
  }>
  off_topic: boolean
}

/**
 * Aura, la asistente de voz (docs/09 §4.4): lo que las reglas de la app no entendieron. Decide si
 * es una tarea que anotar, una orden de la app, una pregunta de productividad o algo que no le
 * toca, y contesta en una frase para decirse en voz alta.
 */
export type AuraKind = 'respuesta' | 'tarea' | 'comando' | 'fuera_de_tema'

export interface AuraResult {
  kind: AuraKind
  /** Lo que dice en voz alta (máx. 240). */
  reply: string
  /** Tarea: la frase para el intérprete. Comando: la orden en español simple. Si no, null. */
  text: string | null
  /** Lo que conviene recordar de la persona (docs/09 §4.4b); null si nada cambia. */
  memory: AuraMemoryChanges | null
  /** El resumen de la plática actualizado, solo si se mandó <por_resumir> (docs/17 §3.1). */
  summary: string | null
}

export type AuraMemoryKind = 'preferencia' | 'persona' | 'lugar' | 'proyecto' | 'rutina' | 'patron' | 'meta' | 'otro'

/** Repaso nocturno (función `aura-repaso`, docs/17 §3.2): ordena la memoria y anota lo que notó. */
export interface AuraNightlyResult {
  memory: AuraMemoryChanges
}

/** Notas nuevas, correcciones (por número: "n3") y las que ya no aplican. */
export interface AuraMemoryChanges {
  add: Array<{ text: string; kind: AuraMemoryKind }>
  update: Array<{ id: string; text: string }>
  remove: string[]
}

export interface AIResultByAction {
  interpret: InterpretResult
  estimate: EstimateResult
  analyze_day: AnalyzeDayResult
  replan: ReplanResult
  ask: AskResult
  profile_update: ProfileUpdateResult
  aura: AuraResult
}

// ── Otras funciones (docs/03-arquitectura.md §8) ─────────────────────────────

export type TravelModeId = 'coche' | 'moto' | 'transporte' | 'bici' | 'pie'

export interface TravelRequest {
  pairs: Array<{ from_place_id: string; to_place_id: string }>
  modes: TravelModeId[]
  departure_at?: string
}

export interface TravelResponse {
  ok: true
  times: Array<{
    from: string
    to: string
    mode: TravelModeId
    duration_min: number
    distance_m: number
    /** 'google' cuando viene de Routes API; 'reglas' si no hay llave o falló. */
    source: 'google' | 'reglas' | 'cache'
  }>
}

export interface PlacesRequest {
  op: 'autocomplete' | 'details' | 'geocode'
  input?: string
  place_id?: string
  session_token: string
  bias?: { lat: number; lng: number }
}

export interface PlacesResponse {
  ok: true
  suggestions?: Array<{ place_id: string; text: string }>
  place?: { name: string; address: string; lat: number; lng: number; google_place_id: string }
}

export type IntegrationProvider =
  | 'google_calendar'
  | 'google_classroom'
  | 'google_tasks'
  | 'microsoft'
  | 'notion'
  | 'todoist'
  | 'apple_caldav'
  | 'apple_ics'

export interface OAuthStartResponse {
  ok: true
  url: string
}

export interface SyncRequest {
  integration_id?: string
  mode: 'full' | 'incremental'
  action?: 'resolve'
  link_id?: string
  keep?: 'local' | 'remote'
}

export interface SyncResponse {
  ok: true
  changes: { in: number; out: number; conflicts: number }
}

export interface AccountRequest {
  op: 'export' | 'delete' | 'import_local'
  payload?: unknown
}

export type FunctionFailure = { ok: false; error: string; message_es: string; retry_after_s?: number }

// ── Agregados por el backend (no cambian lo anterior) ────────────────────────

/** Respuesta de `account` (export → data con una lista de filas por tabla, sin tokens). */
export interface AccountResponse {
  ok: true
  data?: unknown
}

/**
 * `POST /functions/v1/ics` con JWT: crea, rota o revoca el feed ICS de la persona.
 * El feed público es `GET /functions/v1/ics/<token>.ics` (sin JWT).
 */
export interface IcsFeedRequest {
  op: 'create' | 'rotate' | 'revoke'
}

export interface IcsFeedResponse {
  ok: true
  /** https://…/functions/v1/ics/<token>.ics (null al revocar). Solo se muestra una vez. */
  url: string | null
  /** El mismo enlace con webcal:// para suscribirse en Calendario de Apple. */
  webcal: string | null
}

/**
 * `POST /functions/v1/sync-apple` con JWT para conectar Apple Calendar:
 * CalDAV con contraseña específica para apps, o un calendario público de iCloud (webcal://…).
 */
export type AppleConnectRequest =
  | { op: 'connect'; username: string; password: string }
  | { op: 'connect_public'; url: string }

/** `POST /functions/v1/sync-notion` con `{ op: 'list_databases' }`: bases compartidas con AORA. */
export interface NotionDatabasesResponse {
  ok: true
  databases: Array<{ id: string; title: string }>
}

/** `oauth-start` cuando falta la configuración del proveedor (la app muestra "Próximamente"). */
export const OAUTH_NOT_CONFIGURED = 'not_configured'
