import type { AIAction } from '../../../supabase/functions/_shared/contracts.ts'
import type {
  Availability,
  Category,
  DayConstraint,
  Place,
  PlaceKind,
  Profile,
  Resource,
  SleepLog,
  Task,
  TransportMode,
  TransportModeId,
} from '../types'

/**
 * Agenda compacta (docs/04-ia.md §3): una línea por dato, sin JSON, con códigos para
 * lugares y recursos. La arma el cliente con lo mismo que ve la persona. Pura y sin
 * dependencias (solo tipos): el servidor la puede reutilizar.
 */

/** Máximo de caracteres de contexto por acción (§5). 0 = la acción no lleva agenda. */
export const AGENDA_MAX_CHARS: Record<AIAction, number> = {
  interpret: 4000,
  estimate: 0,
  analyze_day: 7000,
  replan: 12000,
  ask: 7000,
  profile_update: 0,
  aura: 6000,
}

export interface AgendaInput {
  now: Date
  tz?: string
  tasks: Task[]
  availability: Availability
  profile: Profile
  places: Place[]
  transport: TransportMode[]
  resources: Resource[]
  dayConstraints: DayConstraint[]
  sleepLogs?: SleepLog[]
  /** `${desde}|${hasta}|${modo}` → minutos (caché de traslados). */
  travelLookup?: Map<string, number>
}

export interface CompactAgenda {
  text: string
  /** Código → id de lugar ("c" → "place-casa"). */
  placeCodes: Record<string, string>
  /** Código → id de recurso ("r1" → "resource-…"). */
  resourceCodes: Record<string, string>
}

const WEEKDAY = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab']
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]
const CATEGORY_CODE: Record<Category, string> = {
  escuela: '#esc',
  trabajo: '#tra',
  salud: '#sal',
  personal: '#per',
  deporte: '#dep',
}
const MODE_CODE: Record<TransportModeId, string> = { coche: 'co', moto: 'mo', transporte: 'tp', bici: 'bi', pie: 'pi' }
const PLACE_CODE: Record<PlaceKind, string> = { casa: 'c', escuela: 'e', gimnasio: 'g', trabajo: 't', tienda: 's', otro: 'o' }
const PLACE_LABEL: Record<PlaceKind, string> = {
  casa: 'Casa',
  escuela: 'Escuela',
  gimnasio: 'Gimnasio',
  trabajo: 'Trabajo',
  tienda: 'Tienda',
  otro: 'Lugar',
}

const pad = (value: number) => String(value).padStart(2, '0')
const ymd = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const hhmm = (minutes: number) => {
  const value = ((Math.round(minutes) % 1440) + 1440) % 1440
  return `${pad(Math.floor(value / 60))}:${pad(value % 60)}`
}
const minutesOf = (date: Date) => date.getHours() * 60 + date.getMinutes()
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

/** "2h", "1h30", "15m". */
export function shortDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes))
  const hours = Math.floor(total / 60)
  const rest = total % 60
  if (hours === 0) return `${rest}m`
  return rest === 0 ? `${hours}h` : `${hours}h${pad(rest)}`
}

/** Sin `<` ni `>` (no se pueden cerrar etiquetas), sin separadores propios, corto. */
export function sanitizeTitle(title: string, max = 40): string {
  const clean = title
    .replace(/</g, '‹')
    .replace(/>/g, '›')
    .replace(/[·=@#\n\r\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

function sleepLine(profile: Profile, logs: SleepLog[] | undefined, today: string): string {
  const wake = ((profile.wakeMin % 1440) + 1440) % 1440
  const bed = ((profile.bedtimeMin % 1440) + 1440) % 1440
  const fromBed = (wake - bed + 1440) % 1440
  const duration = Math.min(1380, Math.max(profile.sleepTargetMin, fromBed))
  let line = `SUEÑO ${hhmm(wake - duration)}-${hhmm(wake)} meta ${shortDuration(profile.sleepTargetMin)}`
  const recent = (logs ?? []).filter((log) => log.date <= today).slice(-7)
  if (recent.length > 0) {
    const average = recent.reduce((sum, log) => sum + log.minutes, 0) / recent.length
    line += ` · prom${recent.length} ${shortDuration(average)}`
  }
  return line
}

function scheduleLine(availability: Availability): string {
  const value = (day: number) =>
    availability.days.includes(day) ? `${hhmm(availability.startMin)}-${hhmm(availability.endMin)}` : 'no'
  const groups: Array<{ from: number; to: number; value: string }> = []
  for (const day of WEEK_ORDER) {
    const last = groups[groups.length - 1]
    if (last && last.value === value(day)) last.to = day
    else groups.push({ from: day, to: day, value: value(day) })
  }
  return `HORARIO ${groups
    .map((group) => `${WEEKDAY[group.from]}${group.from !== group.to ? `-${WEEKDAY[group.to]}` : ''} ${group.value}`)
    .join(' · ')}`
}

function windowsText(windows: NonNullable<Resource['windows']>): string {
  return windows
    .map((window) => {
      const days = WEEK_ORDER.filter((day) => window.days.includes(day))
      const label =
        days.length === 7 ? '' : days.length > 0 ? `${WEEKDAY[days[0]]}-${WEEKDAY[days[days.length - 1]]} ` : ''
      return `${label}${hhmm(window.startMin)}-${hhmm(window.endMin)}`
    })
    .join(', ')
}

/** Arma la agenda compacta y los códigos para entender la respuesta de la IA. */
export function buildCompactAgenda(input: AgendaInput, action: AIAction = 'interpret'): CompactAgenda {
  const now = input.now
  const today = startOfDay(now)
  const todayKey = ymd(today)
  const tz = input.tz ?? input.profile.timezone ?? 'America/Mexico_City'

  // Códigos de lugares: inicial del tipo; si se repite, con número.
  const placeCodes: Record<string, string> = {}
  const codeOfPlace = new Map<string, string>()
  const used = new Map<string, number>()
  for (const place of input.places) {
    const base = PLACE_CODE[place.kind] ?? 'o'
    const count = (used.get(base) ?? 0) + 1
    used.set(base, count)
    const code = count === 1 ? base : `${base}${count}`
    placeCodes[code] = place.id
    codeOfPlace.set(place.id, code)
  }
  const resourceCodes: Record<string, string> = {}
  const codeOfResource = new Map<string, string>()
  input.resources.forEach((resource, index) => {
    const code = `r${index + 1}`
    resourceCodes[code] = resource.id
    codeOfResource.set(resource.id, code)
  })
  const at = (placeId: string | undefined) => (placeId && codeOfPlace.has(placeId) ? `@${codeOfPlace.get(placeId)}` : '')

  if (AGENDA_MAX_CHARS[action] === 0) return { text: '', placeCodes, resourceCodes }

  const head: string[] = []
  head.push(`HOY ${todayKey} ${WEEKDAY[today.getDay()]} TZ ${tz} HORA ${hhmm(minutesOf(now))}`)
  head.push(sleepLine(input.profile, input.sleepLogs, todayKey))
  head.push(scheduleLine(input.availability))

  if (input.places.length > 0) {
    head.push(
      `LUGARES ${input.places
        .map((place) => {
          const code = codeOfPlace.get(place.id)
          const name = sanitizeTitle(place.name, 30)
          // Apodos: "e=Escuela[la facu|Facultad de Ingeniería]" (para que use el código).
          const aliases = (place.aliases ?? []).slice(0, 4).map((alias) => sanitizeTitle(alias, 30)).filter(Boolean)
          const also = aliases.length ? `[${aliases.join('|')}]` : ''
          if (place.kind === 'otro') return `${code}=${name}${also}`
          const label = PLACE_LABEL[place.kind]
          return `${name.toLowerCase() === label.toLowerCase() ? `${code}=${label}` : `${code}=${label}(${name})`}${also}`
        })
        .join(' ')}`,
    )
  }

  const travel: string[] = []
  if (input.travelLookup && input.travelLookup.size > 0) {
    const pairs = new Map<string, string[]>()
    for (const [key, minutes] of input.travelLookup) {
      const [fromId, toId, mode] = key.split('|')
      const from = codeOfPlace.get(fromId)
      const to = codeOfPlace.get(toId)
      if (!from || !to) continue
      const pair = [from, to].sort().join('-')
      const list = pairs.get(pair) ?? []
      const code = MODE_CODE[mode as TransportModeId]
      if (code && !list.some((item) => item.endsWith(code))) list.push(`${minutes}${code}`)
      pairs.set(pair, list)
    }
    for (const [pair, list] of [...pairs.entries()].slice(0, 12)) travel.push(`${pair} ${list.join('/')}`)
  }
  if (travel.length > 0) head.push(`TRASLADOS ${travel.join(' · ')}`)

  if (input.transport.length > 0) {
    head.push(
      `TRANSPORTE ${input.transport
        .map((item) => {
          if (item.available) return `${item.mode} SI`
          if (item.until && ymd(new Date(item.until)) > todayKey) return `${item.mode} NO hasta ${ymd(new Date(item.until))}`
          return item.until ? `${item.mode} SI` : `${item.mode} NO`
        })
        .join(' · ')}`,
    )
  }

  if (input.resources.length > 0) {
    head.push(
      `RECURSOS ${input.resources
        .map((resource) => {
          const parts = [`${codeOfResource.get(resource.id)}=${sanitizeTitle(resource.name, 30)}${at(resource.placeId)}`]
          if (resource.windows && resource.windows.length > 0) parts.push(windowsText(resource.windows))
          const limits = (resource.limits ?? []).filter((limit) => limit.date >= todayKey)
          for (const limit of limits) {
            parts.push(`hasta ${hhmm(limit.untilMin)}${limit.date === todayKey ? '' : ` ${limit.date}`}`)
          }
          return parts.join(' ')
        })
        .join(' · ')}`,
    )
  }

  const rules: string[] = []
  for (const item of input.dayConstraints.filter((entry) => entry.date >= todayKey)) {
    const when = item.date === todayKey ? 'hoy' : item.date
    if (item.blocked) rules.push(`bloqueo ${when}`)
    if (item.startMin !== undefined) rules.push(`no_antes ${hhmm(item.startMin)} ${when}`)
    if (item.endMin !== undefined) rules.push(`no_despues ${hhmm(item.endMin)} ${when}`)
  }
  for (const [category, window] of Object.entries(input.profile.preferredWindows)) {
    if (window) rules.push(`${category} prefiere ${hhmm(window.startMin)}-${hhmm(window.endMin)}`)
  }
  if (rules.length > 0) head.push(`REGLAS ${rules.join(' · ')}`)

  // Lo ocupado de los próximos días (analyze_day: solo hoy).
  const dayCount = action === 'analyze_day' ? 1 : 7
  const dayLines: string[][] = []
  for (let offset = 0; offset < dayCount; offset += 1) {
    const day = addDays(today, offset)
    const key = ymd(day)
    const label = WEEKDAY[day.getDay()]
    const items: Array<{ start: number; line: string }> = []
    for (const block of input.availability.fixedBlocks) {
      if (!block.days.includes(day.getDay())) continue
      items.push({
        start: block.startMin,
        line: `${label} ${hhmm(block.startMin)}-${hhmm(block.endMin)} ${sanitizeTitle(block.label)}${at(block.placeId)} [fijo]`,
      })
    }
    for (const task of input.tasks) {
      if (task.status === 'completada') continue
      if (task.scheduledAt && ymd(new Date(task.scheduledAt)) === key) {
        const start = minutesOf(new Date(task.scheduledAt))
        const title = sanitizeTitle(task.title)
        const tag = CATEGORY_CODE[task.category]
        if (task.attendance === 'desatendida') {
          const setup = task.setupMin ?? 15
          const teardown = task.teardownMin ?? 15
          const end = start + task.durationMin
          const resource = task.resourceId ? `${codeOfResource.get(task.resourceId) ?? ''} ` : ''
          items.push({
            start,
            line: `${label} ${hhmm(start)}-${hhmm(end)} ${resource}${title} [máquina] · tú ${hhmm(start)}-${hhmm(start + setup)}, ${hhmm(end - teardown)}-${hhmm(end)}${at(task.placeId)}`,
          })
        } else {
          const external = task.locked && (task.externalOrigin || task.source === 'calendario') ? ' [cal]' : task.locked ? ' [fijo]' : ` ${tag}`
          items.push({
            start,
            line: `${label} ${hhmm(start)}-${hhmm(start + task.durationMin)} ${title}${at(task.placeId)}${external}`,
          })
        }
      } else if (!task.scheduledAt && task.deadline && ymd(new Date(task.deadline)) === key) {
        const deadline = new Date(task.deadline)
        items.push({
          start: 1440 + minutesOf(deadline),
          line: `${label} ${hhmm(minutesOf(deadline))} vence ${sanitizeTitle(task.title)} (${shortDuration(task.durationMin)}, sin hora) ${CATEGORY_CODE[task.category]}`,
        })
      }
    }
    items.sort((a, b) => a.start - b.start)
    dayLines.push(items.map((item) => item.line))
  }

  const pending = input.tasks.filter((task) => task.status !== 'completada' && !task.scheduledAt && !task.deadline)
  const pendingItems = pending.map((task) => `${sanitizeTitle(task.title, 30)} ${shortDuration(task.durationMin)}`)

  const max = AGENDA_MAX_CHARS[action]
  const compose = (days: string[][], pendingList: string[], withTravel: boolean) => {
    const lines = withTravel ? head : head.filter((line) => !line.startsWith('TRASLADOS'))
    const busy = days.flat()
    const out = [...lines, 'OCUPADO', ...(busy.length > 0 ? busy : ['(nada)'])]
    if (pendingList.length > 0) out.push(`PENDIENTES ${pending.length} sin fecha: ${pendingList.join(' · ')}`)
    return out.join('\n')
  }

  // Recorte: primero los días lejanos, luego pendientes, luego traslados.
  const days = dayLines.map((lines) => [...lines])
  let pendingList = pendingItems.slice(0, 10)
  let withTravel = true
  let text = compose(days, pendingList, withTravel)
  for (let index = days.length - 1; text.length > max && index > 0; ) {
    if (days[index].length === 0) {
      index -= 1
      continue
    }
    days[index].pop()
    text = compose(days, pendingList, withTravel)
  }
  while (text.length > max && pendingList.length > 0) {
    pendingList = pendingList.slice(0, -1)
    text = compose(days, pendingList, withTravel)
  }
  if (text.length > max) {
    withTravel = false
    text = compose(days, pendingList, withTravel)
  }
  while (text.length > max && days[0].length > 0) {
    days[0].pop()
    text = compose(days, pendingList, withTravel)
  }
  if (text.length > max) text = text.slice(0, max)

  return { text, placeCodes, resourceCodes }
}
