import { db } from './db'
import type {
  BodyRecord,
  HealthRecord,
  HealthState,
  PlanRecord,
  Profile,
  SetRecord,
} from './db'
import { checkValuesForKind, toLocalDate } from './logRules'
import type { SetValues } from './logRules'
import { DAY_GROUPS, MAX_EXERCISES_PER_DAY, dayLabel, isPlanDay } from './planRules'
import { EXERCISES_BY_ID } from '../data'
import type { ExerciseKind } from '../data/exerciseTypes'
import {
  MAX_HEIGHT_CM,
  MAX_WEIGHT_KG,
  MIN_HEIGHT_CM,
  MIN_WEIGHT_KG,
} from '../store/bodyStore'

export const BACKUP_FORMAT = 'the-system-backup'
export const BACKUP_VERSION = 4

// Largest backup file accepted, in characters. Shared with the import screen.
// About 190-200 characters per logged set, so roughly 100,000 sets fit.
export const MAX_BACKUP_SIZE = 20_000_000

const PROFILE_ID = 1
const HEALTH_ID = 1
const BODY_ID = 1
const MAX_NAME_LENGTH = 24
// Sanity caps, so a hostile file cannot freeze the app or use up the id counter.
const MAX_SETS = 500_000
const MAX_SET_ID = 1_000_000_000
const MAX_EXERCISE_ID_LENGTH = 100
const MAX_TIME = 8.64e15 // the largest date JavaScript can represent
const KINDS: ExerciseKind[] = ['weighted', 'bodyweight', 'timed', 'cardio']
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export interface BackupFile {
  format: string
  version: number
  exportedAt: number
  data: {
    profile: Profile | null
    // undefined = not part of this backup (version 1), so current health is kept.
    // null = the backup had no health record.
    health?: HealthRecord | null
    // undefined = not part of this backup (versions 1 and 2), so current data is kept.
    // null / [] = the backup had none, so importing clears it.
    body?: BodyRecord | null
    plans?: PlanRecord[]
    // undefined = not part of this backup (versions 1 to 3), so current sets are kept.
    // [] = the backup had none, so importing clears them.
    sets?: SetRecord[]
  }
}

export type ParseResult =
  | { ok: true; backup: BackupFile }
  | { ok: false; error: string }

export async function buildBackup(): Promise<BackupFile> {
  const profile = await db.profile.get(PROFILE_ID)
  const health = await db.health.get(HEALTH_ID)
  const body = await db.body.get(BODY_ID)
  const plans = await db.plans.toArray()
  const sets = (await db.sets.toArray()).map(cleanSet)
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    data: { profile: profile ?? null, health: health ?? null, body: body ?? null, plans, sets },
  }
}

// A set with exactly the known fields, in a fixed order.
function cleanSet(set: SetRecord): SetRecord {
  return {
    id: set.id,
    exerciseId: set.exerciseId,
    loggedAt: set.loggedAt,
    localDate: set.localDate,
    weightKg: set.weightKg,
    reps: set.reps,
    addedWeightKg: set.addedWeightKg,
    seconds: set.seconds,
    minutes: set.minutes,
    bodyweightKg: set.bodyweightKg,
  }
}

// What the device holds right now, so the import screen can warn before replacing it.
export async function readCurrentExtras(): Promise<{
  hasBody: boolean
  planExercises: number
  setCount: number
}> {
  const body = await db.body.get(BODY_ID)
  const plans = await db.plans.toArray()
  const planExercises = plans.reduce((total, plan) => total + plan.exerciseIds.length, 0)
  const setCount = await db.sets.count()
  return { hasBody: body !== undefined, planExercises, setCount }
}

// Readable at the top level, but one compact line per logged set to keep the file small.
export function backupToText(backup: BackupFile): string {
  const { sets, ...rest } = backup.data
  if (sets === undefined) {
    return JSON.stringify(backup, null, 2)
  }
  const outline = JSON.stringify({ ...backup, data: { ...rest, sets: [] } }, null, 2)
  // "sets" is the last key. A real key's quotes cannot appear unescaped inside a text value.
  const marker = '"sets": []'
  const at = outline.lastIndexOf(marker)
  const list =
    sets.length === 0
      ? '[]'
      : '[\n' + sets.map((set) => '      ' + JSON.stringify(set)).join(',\n') + '\n    ]'
  return outline.slice(0, at) + '"sets": ' + list + outline.slice(at + marker.length)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isHealthState(value: unknown): value is HealthState {
  return value === 'normal' || value === 'restricted' || value === 'recovery'
}

function validateProfile(value: unknown): Profile | string {
  if (!isRecord(value)) {
    return 'Profile data is not valid.'
  }
  const name = value.hunterName
  if (typeof name !== 'string') {
    return 'Hunter name is missing.'
  }
  const trimmed = name.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_NAME_LENGTH) {
    return 'Hunter name is empty or too long.'
  }
  if (!isCount(value.createdAt) || value.createdAt === 0) {
    return 'Creation date is not valid.'
  }
  if (!isCount(value.hunterXp) || !isCount(value.physicalXp)) {
    return 'XP values are not valid.'
  }
  // Build a clean object. Unknown fields in the file are ignored.
  return {
    id: PROFILE_ID,
    hunterName: trimmed,
    createdAt: value.createdAt,
    hunterXp: value.hunterXp,
    physicalXp: value.physicalXp,
  }
}

function validateHealth(value: unknown): HealthRecord | string {
  if (!isRecord(value)) {
    return 'Health data is not valid.'
  }
  if (!isHealthState(value.state)) {
    return 'Health state is not valid.'
  }
  if (!isCount(value.changedAt) || value.changedAt === 0) {
    return 'Health change date is not valid.'
  }
  return { id: HEALTH_ID, state: value.state, changedAt: value.changedAt }
}

function isNumberBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function validateBody(value: unknown): BodyRecord | string {
  if (!isRecord(value)) {
    return 'Body data is not valid.'
  }
  if (!isNumberBetween(value.heightCm, MIN_HEIGHT_CM, MAX_HEIGHT_CM)) {
    return 'Height in this backup is not valid.'
  }
  if (!isNumberBetween(value.weightKg, MIN_WEIGHT_KG, MAX_WEIGHT_KG)) {
    return 'Weight in this backup is not valid.'
  }
  if (!isCount(value.updatedAt) || value.updatedAt === 0) {
    return 'Body data date is not valid.'
  }
  return {
    id: BODY_ID,
    heightCm: value.heightCm,
    weightKg: value.weightKg,
    updatedAt: value.updatedAt,
  }
}

function validatePlans(value: unknown): PlanRecord[] | string {
  if (!Array.isArray(value)) {
    return 'Plans are missing from this backup.'
  }
  const seenDays = new Set<string>()
  const plans: PlanRecord[] = []
  for (const entry of value) {
    if (!isRecord(entry) || !isPlanDay(entry.day)) {
      return 'A plan day in this backup is not valid.'
    }
    const day = entry.day
    const label = dayLabel(day)
    if (seenDays.has(day)) {
      return `Plans in this backup list ${label} day twice.`
    }
    seenDays.add(day)

    const ids = entry.exerciseIds
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
      return `Plan for ${label} day is not valid.`
    }
    if (new Set(ids).size !== ids.length) {
      return `Plan for ${label} day lists the same exercise twice.`
    }
    if (ids.length > MAX_EXERCISES_PER_DAY) {
      return `Plan for ${label} day has more than ${MAX_EXERCISES_PER_DAY} exercises.`
    }
    for (const id of ids) {
      // Ids unknown to this library are kept: the library may change between app versions.
      const exercise = EXERCISES_BY_ID.get(id)
      if (exercise && !DAY_GROUPS[day].includes(exercise.group)) {
        return `Plan for ${label} day contains ${exercise.name}, which is not allowed there.`
      }
    }
    if (!isCount(entry.updatedAt) || entry.updatedAt === 0) {
      return `Plan date for ${label} day is not valid.`
    }
    plans.push({ day, exerciseIds: [...ids], updatedAt: entry.updatedAt })
  }
  return plans
}

// 'YYYY-MM-DD' that is also a real calendar date (so 2026-02-30 is refused).
function isRealLocalDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) {
    return false
  }
  const [year, month, day] = value.split('-').map(Number)
  return toLocalDate(new Date(year, month - 1, day).getTime()) === value
}

// The numbers of one set. A known exercise uses its own kind's rules.
// An exercise the library does not know is kept only if exactly one kind fits.
function checkSetNumbers(entry: Record<string, unknown>, exerciseId: string): SetValues | string {
  const exercise = EXERCISES_BY_ID.get(exerciseId)
  if (exercise) {
    return checkValuesForKind(exercise.kind, entry, exercise.name)
  }
  const fits = KINDS.map((kind) => checkValuesForKind(kind, entry)).filter(
    (result): result is SetValues => typeof result !== 'string',
  )
  return fits.length === 1 ? fits[0] : 'its numbers do not fit any exercise kind.'
}

function validateSets(value: unknown): SetRecord[] | string {
  if (!Array.isArray(value)) {
    return 'Logged sets are missing from this backup.'
  }
  if (value.length > MAX_SETS) {
    return 'This backup has too many logged sets.'
  }
  const seenIds = new Set<number>()
  const sets: SetRecord[] = []
  for (let index = 0; index < value.length; index++) {
    const problem = (reason: string) =>
      `Logged set ${index + 1} in this backup is not valid: ${reason}`
    const entry: unknown = value[index]
    if (!isRecord(entry)) {
      return problem('it is not a set.')
    }

    const id = entry.id
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > MAX_SET_ID) {
      return problem('its id is not valid.')
    }
    if (seenIds.has(id)) {
      return problem(`id ${id} is used twice.`)
    }
    seenIds.add(id)

    const exerciseId = entry.exerciseId
    if (
      typeof exerciseId !== 'string' ||
      exerciseId.length === 0 ||
      exerciseId.length > MAX_EXERCISE_ID_LENGTH
    ) {
      return problem('its exercise is missing.')
    }
    const loggedAt = entry.loggedAt
    if (!isCount(loggedAt) || loggedAt === 0 || loggedAt > MAX_TIME) {
      return problem('its time is not valid.')
    }
    const localDate = entry.localDate
    if (!isRealLocalDate(localDate)) {
      return problem('its date is not valid.')
    }
    const rawBodyweight = entry.bodyweightKg
    const bodyweightKg =
      rawBodyweight === null
        ? null
        : isNumberBetween(rawBodyweight, MIN_WEIGHT_KG, MAX_WEIGHT_KG)
          ? rawBodyweight
          : undefined
    if (bodyweightKg === undefined) {
      return problem('its body weight is not valid.')
    }

    const values = checkSetNumbers(entry, exerciseId)
    if (typeof values === 'string') {
      return problem(values)
    }
    // A clean object: unknown fields in the file are ignored.
    sets.push({ id, exerciseId, loggedAt, localDate, ...values, bodyweightKg })
  }
  return sets
}

// Checks a backup file's text. Never touches the database.
export function parseBackup(text: string): ParseResult {
  if (text.length > MAX_BACKUP_SIZE) {
    return { ok: false, error: 'File is too large to be a backup.' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: 'File is not a valid backup.' }
  }

  if (!isRecord(parsed) || parsed.format !== BACKUP_FORMAT) {
    return { ok: false, error: 'This is not a THE SYSTEM backup file.' }
  }
  if (!isCount(parsed.version) || parsed.version < 1) {
    return { ok: false, error: 'Backup version is missing.' }
  }
  if (parsed.version > BACKUP_VERSION) {
    return {
      ok: false,
      error: 'This backup was made by a newer version of the app.',
    }
  }
  if (!isCount(parsed.exportedAt)) {
    return { ok: false, error: 'Backup date is not valid.' }
  }
  if (!isRecord(parsed.data)) {
    return { ok: false, error: 'Backup contents are missing.' }
  }

  let profile: Profile | null = null
  if (parsed.data.profile !== null && parsed.data.profile !== undefined) {
    const result = validateProfile(parsed.data.profile)
    if (typeof result === 'string') {
      return { ok: false, error: result }
    }
    profile = result
  }

  // Version 1 files have no health data: leave current health untouched.
  if (parsed.version === 1) {
    return {
      ok: true,
      backup: {
        format: BACKUP_FORMAT,
        version: parsed.version,
        exportedAt: parsed.exportedAt,
        data: { profile },
      },
    }
  }

  // Version 2 and above must state health explicitly (a record, or null).
  if (parsed.data.health === undefined) {
    return { ok: false, error: 'Health data is missing from this backup.' }
  }
  let health: HealthRecord | null = null
  if (parsed.data.health !== null) {
    const result = validateHealth(parsed.data.health)
    if (typeof result === 'string') {
      return { ok: false, error: result }
    }
    health = result
  }

  // Version 2 files have no body or plans: leave the current ones untouched,
  // even if the file happens to contain those fields.
  if (parsed.version === 2) {
    return {
      ok: true,
      backup: {
        format: BACKUP_FORMAT,
        version: parsed.version,
        exportedAt: parsed.exportedAt,
        data: { profile, health },
      },
    }
  }

  // Version 3 and above must state body (a record, or null) and plans (a list, may be empty).
  if (parsed.data.body === undefined) {
    return { ok: false, error: 'Body data is missing from this backup.' }
  }
  let body: BodyRecord | null = null
  if (parsed.data.body !== null) {
    const result = validateBody(parsed.data.body)
    if (typeof result === 'string') {
      return { ok: false, error: result }
    }
    body = result
  }

  const plans = validatePlans(parsed.data.plans)
  if (typeof plans === 'string') {
    return { ok: false, error: plans }
  }

  // Version 3 files have no logged sets: leave the current ones untouched,
  // even if the file happens to contain that field.
  if (parsed.version === 3) {
    return {
      ok: true,
      backup: {
        format: BACKUP_FORMAT,
        version: parsed.version,
        exportedAt: parsed.exportedAt,
        data: { profile, health, body, plans },
      },
    }
  }

  // Version 4 and above must state sets explicitly (a list, may be empty).
  const sets = validateSets(parsed.data.sets)
  if (typeof sets === 'string') {
    return { ok: false, error: sets }
  }

  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      version: parsed.version,
      exportedAt: parsed.exportedAt,
      data: { profile, health, body, plans, sets },
    },
  }
}

// Replaces local data with a backup that has already passed parseBackup.
// One transaction: if anything fails, nothing is written.
// No health check: restoring a backup is not new physical work.
export async function applyBackup(backup: BackupFile): Promise<void> {
  await db.transaction('rw', [db.profile, db.health, db.body, db.plans, db.sets], async () => {
    await db.profile.clear()
    if (backup.data.profile) {
      await db.profile.put(backup.data.profile)
    }
    // Only touch health when the backup actually includes it.
    if (backup.data.health !== undefined) {
      await db.health.clear()
      if (backup.data.health) {
        await db.health.put(backup.data.health)
      }
    }
    // Only touch body and plans when the backup includes them (version 3 and above).
    if (backup.data.body !== undefined) {
      await db.body.clear()
      if (backup.data.body) {
        await db.body.put(backup.data.body)
      }
    }
    if (backup.data.plans !== undefined) {
      await db.plans.clear()
      await db.plans.bulkPut(backup.data.plans)
    }
    // Only touch sets when the backup includes them (version 4 and above).
    // bulkPut keeps the saved ids. The database's id counter then moves past the highest
    // restored id (clear() never resets it), so new sets always get higher ids.
    if (backup.data.sets !== undefined) {
      await db.sets.clear()
      await db.sets.bulkPut(backup.data.sets)
    }
  })
}