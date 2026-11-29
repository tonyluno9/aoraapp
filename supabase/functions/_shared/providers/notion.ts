/**
 * Notion (docs/05 §4): una base elegida por la persona ↔ tareas AORAA, en dos sentidos.
 * Mapeadores puros + cliente REST.
 */
import { bytesToBase64 } from '../logic/crypto.ts'
import { type FetchLike, type OAuthTokens, requestJson } from '../logic/http.ts'
import { type Category, type ExternalItem, clampDuration, endOfLocalDay, minutesBetween, safeTitle } from '../logic/sync.ts'

export const NOTION_API = 'https://api.notion.com/v1'
/**
 * Versión fija de la API. 2022-06-28 consulta bases con /databases/{id}/query; las versiones
 * nuevas separan "data sources". Confirmar al conectar la primera base real.
 */
export const NOTION_VERSION = '2022-06-28'

/** Mapeo de propiedades guardado en integrations.settings.mapping. */
export interface NotionMapping {
  database_id: string
  title: string
  date: string
  status?: string
  /** 'status' | 'checkbox' | 'select' */
  status_type?: 'status' | 'checkbox' | 'select'
  /** Valor de la opción que significa "hecho" (status/select). */
  done_value?: string
  /** Valor para "pendiente" al reabrir. */
  todo_value?: string
  duration?: string
  category?: string
  aoraa_id?: string
}

export const DEFAULT_MAPPING: Omit<NotionMapping, 'database_id'> = {
  title: 'Nombre',
  date: 'Fecha',
  status: 'Estado',
  status_type: 'status',
  done_value: 'Listo',
  todo_value: 'Sin empezar',
  duration: 'Duración',
  category: 'Categoría',
  aoraa_id: 'AORAA ID',
}

type NotionProperty = Record<string, unknown> & { type?: string }

export interface NotionPage {
  id: string
  last_edited_time?: string
  archived?: boolean
  in_trash?: boolean
  url?: string
  properties?: Record<string, NotionProperty>
}

const CATEGORY_NAMES: Record<string, Category> = {
  escuela: 'escuela',
  school: 'escuela',
  trabajo: 'trabajo',
  work: 'trabajo',
  salud: 'salud',
  health: 'salud',
  personal: 'personal',
  deporte: 'deporte',
  sport: 'deporte',
}

function plainText(prop: NotionProperty | undefined): string {
  if (!prop) return ''
  const list = (prop.title ?? prop.rich_text) as Array<{ plain_text?: string }> | undefined
  return Array.isArray(list) ? list.map((item) => item.plain_text ?? '').join('') : ''
}

/** Fila de Notion → elemento externo (tareas de la persona: se pueden mover desde AORAA). */
export function notionPageToItem(page: NotionPage, mapping: NotionMapping, timeZone: string): ExternalItem {
  const props = page.properties ?? {}
  const base = {
    external_id: page.id,
    external_parent_id: mapping.database_id,
    etag: page.last_edited_time ?? null,
    updated_at: page.last_edited_time ?? null,
    aoraa_task_id: mapping.aoraa_id ? plainText(props[mapping.aoraa_id]) || null : null,
  }
  if (page.archived || page.in_trash) return { ...base, deleted: true }

  const dateProp = props[mapping.date]?.date as { start?: string; end?: string | null } | null | undefined
  const start = dateProp?.start ?? null
  const hasTime = Boolean(start && start.includes('T'))
  let scheduledAt: string | null = null
  let deadline: string | null = null
  let preferredDay: string | null = null
  let duration: number | null = null
  if (start && hasTime) {
    scheduledAt = new Date(start).toISOString()
    if (dateProp?.end && dateProp.end.includes('T')) duration = minutesBetween(start, dateProp.end)
  } else if (start) {
    preferredDay = start.slice(0, 10)
    deadline = endOfLocalDay(start.slice(0, 10), timeZone)
  }
  if (mapping.duration) {
    const value = props[mapping.duration]?.number
    if (typeof value === 'number') duration = value
  }

  let done = false
  if (mapping.status) {
    const prop = props[mapping.status]
    if (mapping.status_type === 'checkbox') done = prop?.checkbox === true
    else {
      const option = (prop?.status ?? prop?.select) as { name?: string } | null | undefined
      done = Boolean(option?.name && mapping.done_value && option.name === mapping.done_value)
    }
  }

  let category: Category | undefined
  if (mapping.category) {
    const option = props[mapping.category]?.select as { name?: string } | null | undefined
    const key = (option?.name ?? '').toLowerCase()
    category = CATEGORY_NAMES[key]
  }

  return {
    ...base,
    deleted: false,
    task: {
      title: safeTitle(plainText(props[mapping.title])),
      notes: page.url ?? null,
      category,
      duration_min: clampDuration(duration ?? 30),
      scheduled_at: scheduledAt,
      deadline,
      preferred_day: preferredDay,
      locked: false,
      source: 'integracion',
      completed_at: done ? page.last_edited_time ?? new Date().toISOString() : null,
    },
  }
}

export interface OutgoingTask {
  id: string
  title: string
  category: Category
  duration_min: number
  scheduled_at: string | null
  deadline: string | null
  completed_at: string | null
}

/** Tarea → propiedades de página de Notion según el mapeo. */
export function taskToNotionProperties(task: OutgoingTask, mapping: NotionMapping): Record<string, unknown> {
  const props: Record<string, unknown> = {
    [mapping.title]: { title: [{ type: 'text', text: { content: task.title.slice(0, 2000) } }] },
  }
  if (task.scheduled_at) {
    const start = new Date(task.scheduled_at)
    const end = new Date(start.getTime() + task.duration_min * 60_000)
    props[mapping.date] = { date: { start: start.toISOString(), end: end.toISOString() } }
  } else if (task.deadline) {
    props[mapping.date] = { date: { start: new Date(task.deadline).toISOString(), end: null } }
  } else {
    props[mapping.date] = { date: null }
  }
  if (mapping.duration) props[mapping.duration] = { number: task.duration_min }
  if (mapping.status) {
    const done = task.completed_at !== null
    if (mapping.status_type === 'checkbox') props[mapping.status] = { checkbox: done }
    else {
      const name = done ? mapping.done_value : mapping.todo_value
      if (name) props[mapping.status] = mapping.status_type === 'select' ? { select: { name } } : { status: { name } }
    }
  }
  if (mapping.category) {
    props[mapping.category] = { select: { name: task.category.charAt(0).toUpperCase() + task.category.slice(1) } }
  }
  if (mapping.aoraa_id) props[mapping.aoraa_id] = { rich_text: [{ type: 'text', text: { content: task.id } }] }
  return props
}

// ── Cliente ─────────────────────────────────────────────────────────────────

export interface NotionClientConfig {
  clientId: string
  clientSecret: string
  redirectUri: string
}

export function notionAuthUrl(config: NotionClientConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    owner: 'user',
    redirect_uri: config.redirectUri,
    state,
  })
  return `${NOTION_API}/oauth/authorize?${params.toString()}`
}

function basic(config: NotionClientConfig): string {
  return `Basic ${bytesToBase64(new TextEncoder().encode(`${config.clientId}:${config.clientSecret}`))}`
}

export function notionExchangeCode(fetchImpl: FetchLike, config: NotionClientConfig, code: string) {
  return requestJson<OAuthTokens & { workspace_name?: string; workspace_id?: string; bot_id?: string }>(
    fetchImpl,
    `${NOTION_API}/oauth/token`,
    {
      method: 'POST',
      headers: { Authorization: basic(config), 'Content-Type': 'application/json', 'Notion-Version': NOTION_VERSION },
      body: JSON.stringify({ grant_type: 'authorization_code', code, redirect_uri: config.redirectUri }),
    },
  )
}

export function notionRefresh(fetchImpl: FetchLike, config: NotionClientConfig, refreshToken: string) {
  return requestJson<OAuthTokens>(fetchImpl, `${NOTION_API}/oauth/token`, {
    method: 'POST',
    headers: { Authorization: basic(config), 'Content-Type': 'application/json', 'Notion-Version': NOTION_VERSION },
    body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: refreshToken }),
  })
}

function headers(token: string): HeadersInit {
  return { Authorization: `Bearer ${token}`, 'Notion-Version': NOTION_VERSION, 'Content-Type': 'application/json' }
}

/** Filas editadas desde `since` (o todas), en páginas de 100. */
export async function queryDatabase(fetchImpl: FetchLike, token: string, databaseId: string, since: string | null) {
  const pages: NotionPage[] = []
  let cursor: string | undefined
  for (let page = 0; page < 50; page++) {
    const body: Record<string, unknown> = { page_size: 100 }
    if (since) body.filter = { timestamp: 'last_edited_time', last_edited_time: { on_or_after: since } }
    if (cursor) body.start_cursor = cursor
    const result = await requestJson<{ results?: NotionPage[]; has_more?: boolean; next_cursor?: string | null }>(
      fetchImpl,
      `${NOTION_API}/databases/${encodeURIComponent(databaseId)}/query`,
      { method: 'POST', headers: headers(token), body: JSON.stringify(body) },
    )
    pages.push(...(result.results ?? []))
    if (!result.has_more || !result.next_cursor) break
    cursor = result.next_cursor
  }
  return pages
}

export function getPage(fetchImpl: FetchLike, token: string, pageId: string) {
  return requestJson<NotionPage>(fetchImpl, `${NOTION_API}/pages/${encodeURIComponent(pageId)}`, { headers: headers(token) })
}

export function createPage(fetchImpl: FetchLike, token: string, databaseId: string, properties: Record<string, unknown>) {
  return requestJson<NotionPage>(fetchImpl, `${NOTION_API}/pages`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ parent: { database_id: databaseId }, properties }),
  })
}

export function updatePage(fetchImpl: FetchLike, token: string, pageId: string, body: { properties?: Record<string, unknown>; archived?: boolean }) {
  return requestJson<NotionPage>(fetchImpl, `${NOTION_API}/pages/${encodeURIComponent(pageId)}`, {
    method: 'PATCH',
    headers: headers(token),
    body: JSON.stringify(body),
  })
}

/** Bases que la persona compartió con AORAA (para elegir una al conectar). */
export async function searchDatabases(fetchImpl: FetchLike, token: string) {
  const result = await requestJson<{ results?: Array<{ id: string; title?: Array<{ plain_text?: string }> }> }>(
    fetchImpl,
    `${NOTION_API}/search`,
    {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify({ filter: { property: 'object', value: 'database' }, page_size: 50 }),
    },
  )
  return (result.results ?? []).map((db) => ({ id: db.id, title: (db.title ?? []).map((t) => t.plain_text ?? '').join('') }))
}
