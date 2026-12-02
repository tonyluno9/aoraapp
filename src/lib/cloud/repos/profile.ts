import type { Availability, Category, FixedBlock, Profile, SleepLog, TimeWindow } from '../../types'
import { CATEGORIES } from '../../types'
import { addDays, dayKey } from '../../dates'
import { DEFAULT_PROFILE } from '../../profile'
import { refId, rowId } from '../ids'
import type { AvailabilityRow, FixedBlockRow, PreferencesRow, ProfileRow, SleepLogRow } from './rows'

/** Columnas de `profiles` que la persona puede cambiar (las de plan las escribe el servidor). */
export function profileToRow(profile: Profile, name: string, userId: string): ProfileRow {
  return {
    id: userId,
    display_name: name.slice(0, 80) || null,
    age: profile.age ?? null,
    timezone: profile.timezone,
    occupation: profile.occupation ?? null,
    sleep_target_min: profile.sleepTargetMin,
    sleep_start_min: profile.bedtimeMin,
    wake_min: profile.wakeMin,
    auto_complete_on_arrival: profile.autoCompleteOnArrival,
    location_enabled: Boolean(profile.locationEnabled),
  }
}

export function preferencesToRow(profile: Profile, userId: string): PreferencesRow {
  const windows: PreferencesRow['preferred_windows'] = {}
  for (const [category, window] of Object.entries(profile.preferredWindows)) {
    if (window) windows[category] = { start_min: window.startMin, end_min: window.endMin }
  }
  return {
    user_id: userId,
    gap_min: profile.breakMin,
    default_travel_min: profile.travelBufferMin,
    focus_block_min: profile.focusBlockMin ?? 90,
    preferred_windows: windows,
    notification_settings: {
      enabled: Boolean(profile.notificationsEnabled),
      lead_min: profile.reminderLeadMin ?? 10,
      aura_nudges: profile.auraNudges ?? 'normal',
    },
    aura_memory: profile.memories ?? [],
    memory_enabled: profile.memoryEnabled !== false,
    learned_durations: profile.learnedDurations ?? {},
    aura_summary: profile.conversationSummary ?? null,
    goals: profile.goals ?? [],
  }
}

export function profileFromRows(
  profileRow: ProfileRow | null,
  preferences: PreferencesRow | null,
): { profile: Profile; name: string | null; plan: 'gratis' | 'pro' } {
  const profile: Profile = { ...DEFAULT_PROFILE, preferredWindows: {} }
  if (profileRow) {
    profile.timezone = profileRow.timezone || DEFAULT_PROFILE.timezone
    profile.sleepTargetMin = profileRow.sleep_target_min
    profile.bedtimeMin = profileRow.sleep_start_min
    profile.wakeMin = profileRow.wake_min
    profile.autoCompleteOnArrival = profileRow.auto_complete_on_arrival
    profile.locationEnabled = profileRow.location_enabled
    if (profileRow.age !== null) profile.age = profileRow.age
    if (profileRow.occupation) profile.occupation = profileRow.occupation
  }
  if (preferences) {
    profile.breakMin = preferences.gap_min
    profile.travelBufferMin = preferences.default_travel_min
    if (preferences.focus_block_min !== null) profile.focusBlockMin = preferences.focus_block_min
    const windows: Partial<Record<Category, TimeWindow>> = {}
    for (const [category, window] of Object.entries(preferences.preferred_windows ?? {})) {
      if ((CATEGORIES as string[]).includes(category)) {
        windows[category as Category] = { startMin: window.start_min, endMin: window.end_min }
      }
    }
    profile.preferredWindows = windows
    profile.notificationsEnabled = Boolean(preferences.notification_settings?.enabled)
    if (preferences.notification_settings?.lead_min !== undefined) {
      profile.reminderLeadMin = preferences.notification_settings.lead_min
    }
    const nudges = preferences.notification_settings?.aura_nudges
    if (nudges === 'apagado' || nudges === 'poco' || nudges === 'normal' || nudges === 'mucho') profile.auraNudges = nudges
    if (Array.isArray(preferences.aura_memory)) profile.memories = preferences.aura_memory
    if (preferences.memory_enabled === false) profile.memoryEnabled = false
    if (preferences.learned_durations && typeof preferences.learned_durations === 'object') {
      profile.learnedDurations = preferences.learned_durations
    }
    if (preferences.aura_summary?.text) profile.conversationSummary = preferences.aura_summary
    if (preferences.aura_reviewed_at) profile.memoryReviewedAt = preferences.aura_reviewed_at
    if (Array.isArray(preferences.goals)) profile.goals = preferences.goals
  }
  return {
    profile,
    name: profileRow?.display_name ?? null,
    plan: profileRow?.plan_id === 'pro' ? 'pro' : 'gratis',
  }
}

export function availabilityToRow(availability: Availability, userId: string): AvailabilityRow {
  return {
    user_id: userId,
    days: availability.days,
    start_min: availability.startMin,
    end_min: availability.endMin,
  }
}

/** Ids de los bloques de la demostración (src/lib/seed.ts: Clases, Turno en la cafetería…). */
export const DEMO_BLOCK_IDS = ['block-clases', 'block-cafeteria', 'block-sabado-am', 'block-sabado-pm']

/**
 * ¿El bloque es de la demostración? Nunca se sube a una cuenta real: antes se colaban "Clases"
 * y "Turno en la cafetería" a quien nunca los dijo. Ya en la nube, su id es el UUID del id local.
 */
export function isDemoBlock(block: Pick<FixedBlock, 'id'>, userId: string): boolean {
  return DEMO_BLOCK_IDS.some((id) => block.id === id || block.id === rowId(userId, id))
}

export function fixedBlockToRow(block: FixedBlock, userId: string): FixedBlockRow {
  return {
    id: rowId(userId, block.id),
    user_id: userId,
    label: block.label.slice(0, 80),
    kind: 'fijo',
    days: block.days,
    start_min: block.startMin,
    end_min: block.endMin,
    place_id: refId(userId, block.placeId),
    valid_from: null,
    valid_until: null,
  }
}

export function availabilityFromRows(
  row: AvailabilityRow | null,
  blocks: FixedBlockRow[],
  fallback: Availability,
): Availability {
  const today = dayKey(new Date())
  const fixedBlocks: FixedBlock[] = blocks
    .filter((block) => block.kind !== 'dormir' && (!block.valid_until || block.valid_until >= today))
    .map((block) => {
      const item: FixedBlock = {
        id: block.id,
        label: block.label,
        days: block.days,
        startMin: block.start_min,
        endMin: block.end_min,
      }
      if (block.place_id) item.placeId = block.place_id
      return item
    })
  return row
    ? { days: row.days, startMin: row.start_min, endMin: row.end_min, fixedBlocks }
    : { ...fallback, fixedBlocks: blocks.length > 0 ? fixedBlocks : fallback.fixedBlocks }
}

/** El registro del store es el día en que se despertó; la fila es la noche anterior. */
export function sleepLogToRow(log: SleepLog, userId: string): SleepLogRow {
  return {
    id: rowId(userId, `sleep:${log.date}`),
    user_id: userId,
    night_of: dayKey(addDays(new Date(`${log.date}T12:00:00`), -1)),
    duration_min: Math.max(0, Math.min(1440, Math.round(log.minutes))),
    source: 'manual',
  }
}

export function sleepLogFromRow(row: SleepLogRow): SleepLog {
  return { date: dayKey(addDays(new Date(`${row.night_of}T12:00:00`), 1)), minutes: row.duration_min }
}
