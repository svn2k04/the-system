import { db } from './db'
import type {
  BodyRecord,
  DayLog,
  HealthRecord,
  HealthState,
  PlanRecord,
  Profile,
  QuestDay,
  SetRecord,
  XpAward,
} from './db'
import { checkValuesForKind, toLocalDate } from './logRules'
import type { SetValues } from './logRules'
import { DAY_GROUPS, MAX_EXERCISES_PER_DAY, dayLabel, isPlanDay } from './planRules'
import { EXERCISES_BY_ID } from '../data'
import { MUSCLE_GROUP_LABELS } from '../data/exerciseTypes'
import type { ExerciseKind, MuscleGroup } from '../data/exerciseTypes'
import { HIGHEST_DAILY_CAP_EVER } from '../engine/xp'
import {
  ALL_QUEST_IDS,
  DAILY_QUESTS,
  HIGHEST_QUEST_XP_PER_DAY_EVER,
  MAX_PROGRESS_VALUE,
  addDays,
  isMuscleDay,
  isScheduleDay,
  isTargetSets,
  isValidSchedule,
  normalizeSchedule,
  parseQuestKey,
  weekdayIndex,
} from '../engine/quests'
import type { DayProgress, MuscleDay, QuestId } from '../engine/quests'
import {
  MAX_HEIGHT_CM,
  MAX_WEIGHT_KG,
  MIN_HEIGHT_CM,
  MIN_WEIGHT_KG,
} from '../store/bodyStore'

export const BACKUP_FORMAT = 'the-system-backup'
// Version 6 (batch 3a): quest days, and quest payments in the XP award history.
// Version 7 (batch 3b-1): the week schedule (in the profile), target sets per
// plan exercise, walk and weekly quest payments, and schedule facts on quest days.
// Version 8 (batch 4a): day logs (weight, body measurements, sleep, mood,
// water, meditation) and the body goal fields (sex, target ranges, goal start).
export const BACKUP_VERSION = 8

// Largest backup file accepted, in characters. Shared with the import screen.
// About 200 characters per logged set plus about 225 per XP award, so
// roughly 47,000 sets with their awards fit.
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

// Day log and body goal limits (version 8). PROVISIONAL.
const MIN_BODY_FAT_PCT = 3
const MAX_BODY_FAT_PCT = 40
const MIN_GIRTH_CM = 20
const MAX_GIRTH_CM = 200
const MAX_SLEEP_MINUTES = 960 // 16 hours
const SLEEP_STEP_MINUTES = 15
const MAX_MOOD_NOTE = 140
const MAX_WATER_ML = 10_000
const WATER_STEP_ML = 250
const MAX_MEDITATION_MINUTES = 600
const KINDS: ExerciseKind[] = ['weighted', 'bodyweight', 'timed', 'cardio']
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MAX_AWARDS = 500_000
const GROUPS = Object.keys(MUSCLE_GROUP_LABELS) as MuscleGroup[]
const PART_KEYS = ['setXp', 'exerciseXp', 'workoutXp', 'cardioXp', 'prXp'] as const
const MAX_QUEST_DAYS = 100_000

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
    // undefined = not part of this backup (versions 1 to 4), so current awards are kept.
    // [] = the backup had none, so importing clears them.
    xpAwards?: XpAward[]
    // undefined = not part of this backup (versions 1 to 5), so current quest days are kept.
    // [] = the backup had none, so importing clears them.
    questDays?: QuestDay[]
    // undefined = not part of this backup (versions 1 to 7), so current day logs are kept.
    // [] = the backup had none, so importing clears them.
    dayLogs?: DayLog[]
  }
}

// warnings: things the user should know before importing a VALID file.
// They never block the import.
export type ParseResult =
  | { ok: true; backup: BackupFile; warnings: string[] }
  | { ok: false; error: string }

export async function buildBackup(): Promise<BackupFile> {
  // One read-only transaction: the profile totals and the award history come
  // from the same moment (a set logged mid-export cannot make them disagree).
  return db.transaction(
    'r',
    [db.profile, db.health, db.body, db.plans, db.sets, db.xpAwards, db.questDays, db.dayLogs],
    async () => {
      const profile = await db.profile.get(PROFILE_ID)
      const health = await db.health.get(HEALTH_ID)
      const body = await db.body.get(BODY_ID)
      const plans = await db.plans.toArray()
      const sets = (await db.sets.toArray()).map(cleanSet)
      const xpAwards = (await db.xpAwards.toArray()).map(cleanAward)
      const questDays = (await db.questDays.toArray()).map(cleanQuestDay)
      const dayLogs = (await db.dayLogs.toArray()).map(cleanDayLog)
      return {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        exportedAt: Date.now(),
        data: {
          // The schedule is always written (the default when none was saved).
          profile: profile ? { ...profile, weekSchedule: normalizeSchedule(profile.weekSchedule) } : null,
          health: health ?? null,
          body: body ?? null,
          plans,
          sets,
          xpAwards,
          questDays,
          dayLogs,
        },
      }
    },
  )
}

// The day log fields in a fixed order (only the ones the row has).
const DAY_LOG_FIELDS = [
  'weightKg',
  'neckCm',
  'waistCm',
  'hipsCm',
  'sleepMinutes',
  'sleepQuality',
  'mood',
  'moodNote',
  'waterMl',
  'meditationMinutes',
] as const

// A day log with exactly the known fields, in a fixed order.
function cleanDayLog(log: DayLog): DayLog {
  const clean: DayLog = { localDate: log.localDate, updatedAt: log.updatedAt }
  for (const key of DAY_LOG_FIELDS) {
    if (log[key] !== undefined) {
      Object.assign(clean, { [key]: log[key] })
    }
  }
  return clean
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
    ...(typeof set.confirmedImplausible === 'boolean'
      ? { confirmedImplausible: set.confirmedImplausible }
      : {}),
  }
}

// An XP award with exactly the known fields, in a fixed order. Training rows
// keep exactly their version-5 shape (no quest fields at all).
function cleanAward(award: XpAward): XpAward {
  return {
    id: award.id,
    loggedAt: award.loggedAt,
    localDate: award.localDate,
    source: award.source,
    ...(award.source === 'quest' ? { questKey: award.questKey, questXp: award.questXp } : {}),
    setId: award.setId,
    exerciseId: award.exerciseId,
    group: award.group,
    setXp: award.setXp,
    exerciseXp: award.exerciseXp,
    workoutXp: award.workoutXp,
    cardioXp: award.cardioXp,
    prXp: award.prXp,
    hunter: award.hunter,
    physical: award.physical,
  }
}

// A quest day with exactly the known fields, in a fixed order.
// The schedule fields (version 7) only when present, so older rows keep their shape.
function cleanQuestDay(day: QuestDay): QuestDay {
  const progress: DayProgress = {}
  for (const id of ALL_QUEST_IDS) {
    const p = day.progress?.[id]
    if (p) {
      progress[id] = { done: p.done, target: p.target }
    }
  }
  return {
    localDate: day.localDate,
    progress,
    paused: day.paused,
    closedAt: day.closedAt,
    ...(day.scheduled !== undefined ? { scheduled: day.scheduled } : {}),
    ...(day.workoutDay !== undefined ? { workoutDay: day.workoutDay } : {}),
    ...(day.doneDays !== undefined ? { doneDays: [...day.doneDays] } : {}),
  }
}

// What the device holds right now, so the import screen can warn before replacing it.
export async function readCurrentExtras(): Promise<{
  hasBody: boolean
  planExercises: number
  setCount: number
  awardCount: number
}> {
  const body = await db.body.get(BODY_ID)
  const plans = await db.plans.toArray()
  const planExercises = plans.reduce((total, plan) => total + plan.exerciseIds.length, 0)
  const setCount = await db.sets.count()
  const awardCount = await db.xpAwards.count()
  return { hasBody: body !== undefined, planExercises, setCount, awardCount }
}

// Readable at the top level, but one compact line per logged set, per XP
// award and per quest day, to keep the file small.
const COMPACT_LISTS = ['sets', 'xpAwards', 'questDays', 'dayLogs'] as const

export function backupToText(backup: BackupFile): string {
  const lists = COMPACT_LISTS.filter((key) => backup.data[key] !== undefined)
  const outlineData: Record<string, unknown> = { ...backup.data }
  for (const key of lists) {
    outlineData[key] = []
  }
  let text = JSON.stringify({ ...backup, data: outlineData }, null, 2)
  // A real key's quotes cannot appear unescaped inside a text value, so each
  // marker matches only its own key.
  for (const key of lists) {
    const marker = `"${key}": []`
    const at = text.lastIndexOf(marker)
    const rows = backup.data[key] as readonly object[]
    const list =
      rows.length === 0
        ? '[]'
        : '[\n' + rows.map((row) => '      ' + JSON.stringify(row)).join(',\n') + '\n    ]'
    text = text.slice(0, at) + `"${key}": ` + list + text.slice(at + marker.length)
  }
  return text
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

// allowSchedule: version 7 and above may carry the week schedule. Older files
// never do (the field is ignored), so the device's own schedule is kept.
function validateProfile(value: unknown, allowSchedule: boolean): Profile | string {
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
  const schedule = value.weekSchedule
  if (allowSchedule && schedule !== undefined && !isValidSchedule(schedule)) {
    if (Array.isArray(schedule) && schedule.length === 7 && schedule.every(isScheduleDay)) {
      const twice = schedule.find((day, i) => day !== 'rest' && schedule.indexOf(day) !== i)
      return `Week schedule in this backup lists ${String(twice).toUpperCase()} twice.`
    }
    return 'Week schedule in this backup is not valid.'
  }
  // Build a clean object. Unknown fields in the file are ignored.
  return {
    id: PROFILE_ID,
    hunterName: trimmed,
    createdAt: value.createdAt,
    hunterXp: value.hunterXp,
    physicalXp: value.physicalXp,
    ...(allowSchedule && isValidSchedule(schedule) ? { weekSchedule: [...schedule] } : {}),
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

// allowGoals: version 8 and above may carry sex, the target ranges and the
// goal start. Older files never do (the fields are ignored).
function validateBody(value: unknown, allowGoals: boolean): BodyRecord | string {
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
  const body: BodyRecord = {
    id: BODY_ID,
    heightCm: value.heightCm,
    weightKg: value.weightKg,
    updatedAt: value.updatedAt,
  }
  if (!allowGoals) {
    return body
  }

  if (value.sex !== undefined) {
    if (value.sex !== 'male' && value.sex !== 'female') {
      return 'Sex in this backup is not valid.'
    }
    body.sex = value.sex
  }
  // Each pair is both present or both absent; a range needs min < max.
  const pair = (a: unknown, b: unknown) => (a === undefined) === (b === undefined)
  const { goalMinKg, goalMaxKg, bodyFatMinPct, bodyFatMaxPct, goalStartKg, goalSetDate } = value
  if (!pair(goalMinKg, goalMaxKg)) {
    return 'Target weight range in this backup is not valid.'
  }
  if (goalMinKg !== undefined) {
    if (
      !isNumberBetween(goalMinKg, MIN_WEIGHT_KG, MAX_WEIGHT_KG) ||
      !isNumberBetween(goalMaxKg, MIN_WEIGHT_KG, MAX_WEIGHT_KG) ||
      goalMinKg >= goalMaxKg
    ) {
      return 'Target weight range in this backup is not valid.'
    }
    body.goalMinKg = goalMinKg
    body.goalMaxKg = goalMaxKg
  }
  if (!pair(bodyFatMinPct, bodyFatMaxPct)) {
    return 'Target body fat range in this backup is not valid.'
  }
  if (bodyFatMinPct !== undefined) {
    if (
      !isNumberBetween(bodyFatMinPct, MIN_BODY_FAT_PCT, MAX_BODY_FAT_PCT) ||
      !isNumberBetween(bodyFatMaxPct, MIN_BODY_FAT_PCT, MAX_BODY_FAT_PCT) ||
      bodyFatMinPct >= bodyFatMaxPct
    ) {
      return 'Target body fat range in this backup is not valid.'
    }
    body.bodyFatMinPct = bodyFatMinPct
    body.bodyFatMaxPct = bodyFatMaxPct
  }
  if (!pair(goalStartKg, goalSetDate)) {
    return 'Goal start in this backup is not valid.'
  }
  if (goalStartKg !== undefined) {
    if (!isNumberBetween(goalStartKg, MIN_WEIGHT_KG, MAX_WEIGHT_KG) || !isRealLocalDate(goalSetDate)) {
      return 'Goal start in this backup is not valid.'
    }
    body.goalStartKg = goalStartKg
    body.goalSetDate = goalSetDate
  }
  return body
}

// Day logs (version 8 and above). Every check runs before anything is
// written; unknown fields are rejected.
const MAX_DAY_LOGS = 20_000
const DAY_LOG_KEYS: ReadonlySet<string> = new Set(['localDate', 'updatedAt', ...DAY_LOG_FIELDS])

function isWholeBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function validateDayLogs(value: unknown): DayLog[] | string {
  if (!Array.isArray(value)) {
    return 'Day logs are missing from this backup.'
  }
  if (value.length > MAX_DAY_LOGS) {
    return 'This backup has too many day logs.'
  }
  const seenDates = new Set<string>()
  const logs: DayLog[] = []
  for (let index = 0; index < value.length; index++) {
    const problem = (reason: string) => `Day log ${index + 1} in this backup is not valid: ${reason}`
    const entry: unknown = value[index]
    if (!isRecord(entry)) {
      return problem('it is not a day log.')
    }
    const unknownKey = Object.keys(entry).find((key) => !DAY_LOG_KEYS.has(key))
    if (unknownKey !== undefined) {
      return problem(`its field ${unknownKey.slice(0, 40)} is not known.`)
    }
    const localDate = entry.localDate
    if (!isRealLocalDate(localDate)) {
      return problem('its date is not valid.')
    }
    if (seenDates.has(localDate)) {
      return problem(`${localDate} is listed twice.`)
    }
    seenDates.add(localDate)
    if (!isCount(entry.updatedAt) || entry.updatedAt === 0 || entry.updatedAt > MAX_TIME) {
      return problem('its time is not valid.')
    }
    const log: DayLog = { localDate, updatedAt: entry.updatedAt }
    const { weightKg, neckCm, waistCm, hipsCm, sleepMinutes, sleepQuality, mood, moodNote, waterMl, meditationMinutes } =
      entry
    if (weightKg !== undefined) {
      if (!isNumberBetween(weightKg, MIN_WEIGHT_KG, MAX_WEIGHT_KG)) {
        return problem('its weight is not valid.')
      }
      log.weightKg = weightKg
    }
    for (const [key, cm] of [
      ['neckCm', neckCm],
      ['waistCm', waistCm],
      ['hipsCm', hipsCm],
    ] as const) {
      if (cm !== undefined) {
        if (!isNumberBetween(cm, MIN_GIRTH_CM, MAX_GIRTH_CM)) {
          return problem(`its ${key} is not valid.`)
        }
        log[key] = cm
      }
    }
    if (sleepMinutes !== undefined) {
      if (!isWholeBetween(sleepMinutes, 0, MAX_SLEEP_MINUTES) || sleepMinutes % SLEEP_STEP_MINUTES !== 0) {
        return problem('its sleep is not valid.')
      }
      log.sleepMinutes = sleepMinutes
    }
    if (sleepQuality !== undefined) {
      if (!isWholeBetween(sleepQuality, 1, 5)) {
        return problem('its sleep quality is not valid.')
      }
      log.sleepQuality = sleepQuality
    }
    if (mood !== undefined) {
      if (!isWholeBetween(mood, 1, 5)) {
        return problem('its mood is not valid.')
      }
      log.mood = mood
    }
    if (moodNote !== undefined) {
      if (typeof moodNote !== 'string' || moodNote.length > MAX_MOOD_NOTE) {
        return problem('its mood note is not valid.')
      }
      log.moodNote = moodNote
    }
    if (waterMl !== undefined) {
      if (!isWholeBetween(waterMl, 0, MAX_WATER_ML) || waterMl % WATER_STEP_ML !== 0) {
        return problem('its water is not valid.')
      }
      log.waterMl = waterMl
    }
    if (meditationMinutes !== undefined) {
      if (!isWholeBetween(meditationMinutes, 0, MAX_MEDITATION_MINUTES)) {
        return problem('its meditation is not valid.')
      }
      log.meditationMinutes = meditationMinutes
    }
    logs.push(log)
  }
  return logs
}

// allowTargets: version 7 and above may carry target sets per exercise.
function validatePlans(value: unknown, allowTargets: boolean): PlanRecord[] | string {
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
    const targets = entry.targetSets
    let targetSets: Record<string, number> | undefined
    if (allowTargets && targets !== undefined) {
      if (
        !isRecord(targets) ||
        !Object.entries(targets).every(([id, sets]) => ids.includes(id) && isTargetSets(sets))
      ) {
        return `Plan for ${label} day has a set target that is not valid.`
      }
      targetSets = { ...(targets as Record<string, number>) }
    }
    plans.push({
      day,
      exerciseIds: [...ids],
      updatedAt: entry.updatedAt,
      ...(targetSets !== undefined ? { targetSets } : {}),
    })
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

// allowConfirmFlag: version 5 and above may carry confirmedImplausible (a
// boolean). In older versions the field is ignored, exactly as before.
function validateSets(value: unknown, allowConfirmFlag: boolean): SetRecord[] | string {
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
    let confirmed: boolean | undefined
    if (allowConfirmFlag && entry.confirmedImplausible !== undefined) {
      if (typeof entry.confirmedImplausible !== 'boolean') {
        return problem('its confirmation flag is not valid.')
      }
      confirmed = entry.confirmedImplausible
    }
    // A clean object: unknown fields in the file are ignored.
    sets.push({
      id,
      exerciseId,
      loggedAt,
      localDate,
      ...values,
      bodyweightKg,
      ...(confirmed === undefined ? {} : { confirmedImplausible: confirmed }),
    })
  }
  return sets
}

function isWholeId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_SET_ID
}

// The XP award history (version 5 and above). Rejects only what no genuine
// file can contain. Training rows: each part, each row and each day must stay
// within HIGHEST_DAILY_CAP_EVER. Quest rows (version 6 and above, allowQuest):
// a known, unique quest key; no training parts; each day's quest XP within
// HIGHEST_QUEST_XP_PER_DAY_EVER. Both ceilings are never lowered, so older
// files keep importing.
// version: the file's version. Quest rows from 6 on; walk and weekly keys from 7 on.
function validateXpAwards(value: unknown, version: number): XpAward[] | string {
  const allowQuest = version >= 6
  if (!Array.isArray(value)) {
    return 'XP awards are missing from this backup.'
  }
  if (value.length > MAX_AWARDS) {
    return 'This backup has too many XP awards.'
  }
  const seenIds = new Set<number>()
  const seenQuestKeys = new Set<string>()
  const perDay = new Map<string, number>()
  const questPerDay = new Map<string, number>()
  const awards: XpAward[] = []
  for (let index = 0; index < value.length; index++) {
    const problem = (reason: string) =>
      `XP award ${index + 1} in this backup is not valid: ${reason}`
    const entry: unknown = value[index]
    if (!isRecord(entry)) {
      return problem('it is not an award.')
    }

    const id = entry.id
    if (!isWholeId(id)) {
      return problem('its id is not valid.')
    }
    if (seenIds.has(id)) {
      return problem(`id ${id} is used twice.`)
    }
    seenIds.add(id)

    const loggedAt = entry.loggedAt
    if (!isCount(loggedAt) || loggedAt === 0 || loggedAt > MAX_TIME) {
      return problem('its time is not valid.')
    }
    const localDate = entry.localDate
    if (!isRealLocalDate(localDate)) {
      return problem('its date is not valid.')
    }
    if (entry.source === 'quest' && allowQuest) {
      const award = validateQuestAward(entry, id, loggedAt, localDate, seenQuestKeys, questPerDay, version)
      if (typeof award === 'string') {
        return problem(award)
      }
      awards.push(award)
      continue
    }
    if (entry.source !== 'training') {
      return problem('its source is not known.')
    }
    // May name a set that was deleted later: awards are never removed.
    const setId = entry.setId
    if (setId !== null && !isWholeId(setId)) {
      return problem('its set id is not valid.')
    }
    const exerciseId = entry.exerciseId
    if (
      exerciseId !== null &&
      (typeof exerciseId !== 'string' ||
        exerciseId.length === 0 ||
        exerciseId.length > MAX_EXERCISE_ID_LENGTH)
    ) {
      return problem('its exercise is not valid.')
    }
    const group = entry.group
    if (group !== null && !GROUPS.includes(group as MuscleGroup)) {
      return problem('its muscle group is not known.')
    }

    const parts = { setXp: 0, exerciseXp: 0, workoutXp: 0, cardioXp: 0, prXp: 0 }
    let sum = 0
    for (const key of PART_KEYS) {
      const part = entry[key]
      // isCount = a whole number >= 0, so -5, 2.5 and "10" are all refused.
      if (!isCount(part) || part > HIGHEST_DAILY_CAP_EVER) {
        return problem(`${key} must be a whole number from 0 to ${HIGHEST_DAILY_CAP_EVER}.`)
      }
      parts[key] = part
      sum += part
    }
    if (sum > HIGHEST_DAILY_CAP_EVER) {
      return problem('its total is above the daily limit.')
    }
    // Training XP adds the same amount to both totals.
    if (entry.hunter !== sum || entry.physical !== sum) {
      return problem('its totals do not match its parts.')
    }
    const dayTotal = (perDay.get(localDate) ?? 0) + sum
    if (dayTotal > HIGHEST_DAILY_CAP_EVER) {
      return problem(`the awards of ${localDate} add up to more than the daily limit.`)
    }
    perDay.set(localDate, dayTotal)

    // A clean object: unknown fields in the file are ignored.
    awards.push({
      id,
      loggedAt,
      localDate,
      source: 'training',
      setId,
      exerciseId,
      group: group as MuscleGroup | null,
      ...parts,
      hunter: sum,
      physical: sum,
    })
  }
  return awards
}

// One quest payment row (version 6 and above). Returns the clean row, or the
// reason it is not valid. Updates the seen keys and the per-day quest totals.
function validateQuestAward(
  entry: Record<string, unknown>,
  id: number,
  loggedAt: number,
  localDate: string,
  seenQuestKeys: Set<string>,
  questPerDay: Map<string, number>,
  version: number,
): XpAward | string {
  const questKey = entry.questKey
  const meaning = parseQuestKey(questKey)
  if (typeof questKey !== 'string' || meaning === null) {
    return 'its quest key is not known.'
  }
  // Walk and weekly payments exist from version 7 on.
  if (version < 7 && (meaning.kind === 'week' || meaning.id === 'walk')) {
    return 'its quest key is not known.'
  }
  if (meaning.kind === 'week' && meaning.date !== null) {
    // A weekly payment: the key names the week's Monday; the row's date is a day of that week.
    if (weekdayIndex(meaning.date) !== 0) {
      return 'its week key is not a Monday.'
    }
    if (localDate < meaning.date || localDate > addDays(meaning.date, 6)) {
      return 'its week key does not match its date.'
    }
  } else if (meaning.date !== null && meaning.date !== localDate) {
    // A quest row carries the quest's own day (a milestone: the day it was reached).
    return 'its quest key does not match its date.'
  }
  if (seenQuestKeys.has(questKey)) {
    return `quest key ${questKey} is used twice.`
  }
  seenQuestKeys.add(questKey)
  if (entry.setId !== null || entry.exerciseId !== null || entry.group !== null) {
    return 'a quest award cannot name a set, an exercise or a muscle group.'
  }
  for (const key of PART_KEYS) {
    if (entry[key] !== 0) {
      return 'a quest award cannot carry training XP.'
    }
  }
  const questXp = entry.questXp
  if (!isCount(questXp) || questXp === 0 || questXp > HIGHEST_QUEST_XP_PER_DAY_EVER) {
    return `questXp must be a whole number from 1 to ${HIGHEST_QUEST_XP_PER_DAY_EVER}.`
  }
  // Physical XP too for quests; Hunter XP only for streak milestones.
  if (entry.hunter !== questXp || entry.physical !== (meaning.physical ? questXp : 0)) {
    return 'its totals do not match its parts.'
  }
  const dayTotal = (questPerDay.get(localDate) ?? 0) + questXp
  if (dayTotal > HIGHEST_QUEST_XP_PER_DAY_EVER) {
    return `the quest awards of ${localDate} add up to more than the daily limit.`
  }
  questPerDay.set(localDate, dayTotal)
  // A clean object: unknown fields in the file are ignored.
  return {
    id,
    loggedAt,
    localDate,
    source: 'quest',
    questKey,
    questXp,
    setId: null,
    exerciseId: null,
    group: null,
    setXp: 0,
    exerciseXp: 0,
    workoutXp: 0,
    cardioXp: 0,
    prXp: 0,
    hunter: questXp,
    physical: meaning.physical ? questXp : 0,
  }
}

// Version 6 days know workout and cardio; version 7 adds the walk.
function isQuestId(value: string, version: number): value is QuestId {
  return ((version >= 7 ? ALL_QUEST_IDS : DAILY_QUESTS) as readonly string[]).includes(value)
}

// The quest days (version 6 and above): progress, paused flag, closing time.
// Version 7 adds the schedule facts (scheduled, workoutDay, doneDays); older
// files never carry them (the fields are ignored).
function validateQuestDays(value: unknown, version: number): QuestDay[] | string {
  if (!Array.isArray(value)) {
    return 'Quest days are missing from this backup.'
  }
  if (value.length > MAX_QUEST_DAYS) {
    return 'This backup has too many quest days.'
  }
  const seenDates = new Set<string>()
  const days: QuestDay[] = []
  for (let index = 0; index < value.length; index++) {
    const problem = (reason: string) =>
      `Quest day ${index + 1} in this backup is not valid: ${reason}`
    const entry: unknown = value[index]
    if (!isRecord(entry)) {
      return problem('it is not a quest day.')
    }
    const localDate = entry.localDate
    if (!isRealLocalDate(localDate)) {
      return problem('its date is not valid.')
    }
    if (seenDates.has(localDate)) {
      return problem(`${localDate} is listed twice.`)
    }
    seenDates.add(localDate)
    if (!isRecord(entry.progress)) {
      return problem('its progress is not valid.')
    }
    const progress: DayProgress = {}
    for (const [key, item] of Object.entries(entry.progress)) {
      if (!isQuestId(key, version)) {
        return problem('its progress names an unknown quest.')
      }
      if (
        !isRecord(item) ||
        !isCount(item.done) ||
        !isCount(item.target) ||
        item.done > MAX_PROGRESS_VALUE ||
        item.target > MAX_PROGRESS_VALUE
      ) {
        return problem(`its ${key} progress is not valid.`)
      }
      progress[key] = { done: item.done, target: item.target }
    }
    if (typeof entry.paused !== 'boolean') {
      return problem('its paused flag is not valid.')
    }
    const closedAt = entry.closedAt
    if (closedAt !== null && (!isCount(closedAt) || closedAt === 0 || closedAt > MAX_TIME)) {
      return problem('its closing time is not valid.')
    }
    const day: QuestDay = { localDate, progress, paused: entry.paused, closedAt }
    if (version >= 7) {
      if (entry.scheduled !== undefined) {
        if (!isScheduleDay(entry.scheduled)) {
          return problem('its scheduled day is not valid.')
        }
        day.scheduled = entry.scheduled
      }
      if (entry.workoutDay !== undefined) {
        if (!isMuscleDay(entry.workoutDay)) {
          return problem('its workout day is not valid.')
        }
        day.workoutDay = entry.workoutDay
      }
      if (entry.doneDays !== undefined) {
        const doneDays = entry.doneDays
        if (
          !Array.isArray(doneDays) ||
          !doneDays.every(isMuscleDay) ||
          new Set(doneDays).size !== doneDays.length
        ) {
          return problem('its done muscle days are not valid.')
        }
        day.doneDays = [...(doneDays as MuscleDay[])]
      }
    }
    days.push(cleanQuestDay(day))
  }
  return days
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
    const result = validateProfile(parsed.data.profile, parsed.version >= 7)
    if (typeof result === 'string') {
      return { ok: false, error: result }
    }
    profile = result
  }

  // Version 1 files have no health data: leave current health untouched.
  if (parsed.version === 1) {
    return {
      ok: true,
      warnings: [],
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
      warnings: [],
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
    const result = validateBody(parsed.data.body, parsed.version >= 8)
    if (typeof result === 'string') {
      return { ok: false, error: result }
    }
    body = result
  }

  const plans = validatePlans(parsed.data.plans, parsed.version >= 7)
  if (typeof plans === 'string') {
    return { ok: false, error: plans }
  }

  // Version 3 files have no logged sets: leave the current ones untouched,
  // even if the file happens to contain that field.
  if (parsed.version === 3) {
    return {
      ok: true,
      warnings: [],
      backup: {
        format: BACKUP_FORMAT,
        version: parsed.version,
        exportedAt: parsed.exportedAt,
        data: { profile, health, body, plans },
      },
    }
  }

  // Version 4 and above must state sets explicitly (a list, may be empty).
  // The confirmation flag on sets exists from version 5 on.
  const sets = validateSets(parsed.data.sets, parsed.version >= 5)
  if (typeof sets === 'string') {
    return { ok: false, error: sets }
  }

  // Version 4 files have no XP awards: leave the current ones untouched,
  // even if the file happens to contain that field.
  if (parsed.version === 4) {
    return {
      ok: true,
      warnings: [],
      backup: {
        format: BACKUP_FORMAT,
        version: parsed.version,
        exportedAt: parsed.exportedAt,
        data: { profile, health, body, plans, sets },
      },
    }
  }

  // Version 5 and above must state XP awards explicitly (a list, may be empty).
  // Quest payments exist from version 6 on.
  const xpAwards = validateXpAwards(parsed.data.xpAwards, parsed.version)
  if (typeof xpAwards === 'string') {
    return { ok: false, error: xpAwards }
  }

  // The profile totals may be HIGHER than the award history (later batches add
  // XP from other sources), never lower in a consistent file. Lower happens in
  // one genuine case: an older backup restored its profile and left the award
  // history as it was. So this is a calm warning, never a rejection.
  const warnings: string[] = []
  const historyHunter = xpAwards.reduce((total, award) => total + award.hunter, 0)
  const historyPhysical = xpAwards.reduce((total, award) => total + award.physical, 0)
  if ((profile?.hunterXp ?? 0) < historyHunter || (profile?.physicalXp ?? 0) < historyPhysical) {
    warnings.push(
      'NOTICE: The XP totals in this backup are lower than its XP award history. ' +
        'This occurs after an older backup was restored. ' +
        'The totals shown above will become your XP.',
    )
  }

  // Version 5 files have no quest days: leave the current ones untouched,
  // even if the file happens to contain that field.
  if (parsed.version === 5) {
    return {
      ok: true,
      warnings,
      backup: {
        format: BACKUP_FORMAT,
        version: parsed.version,
        exportedAt: parsed.exportedAt,
        data: { profile, health, body, plans, sets, xpAwards },
      },
    }
  }

  // Version 6 and above must state quest days explicitly (a list, may be empty).
  const questDays = validateQuestDays(parsed.data.questDays, parsed.version)
  if (typeof questDays === 'string') {
    return { ok: false, error: questDays }
  }

  // Versions 6 and 7 have no day logs: leave the current ones untouched,
  // even if the file happens to contain that field.
  if (parsed.version < 8) {
    return {
      ok: true,
      warnings,
      backup: {
        format: BACKUP_FORMAT,
        version: parsed.version,
        exportedAt: parsed.exportedAt,
        data: { profile, health, body, plans, sets, xpAwards, questDays },
      },
    }
  }

  // Version 8 and above must state day logs explicitly (a list, may be empty).
  const dayLogs = validateDayLogs(parsed.data.dayLogs)
  if (typeof dayLogs === 'string') {
    return { ok: false, error: dayLogs }
  }

  return {
    ok: true,
    warnings,
    backup: {
      format: BACKUP_FORMAT,
      version: parsed.version,
      exportedAt: parsed.exportedAt,
      data: { profile, health, body, plans, sets, xpAwards, questDays, dayLogs },
    },
  }
}

// Replaces local data with a backup that has already passed parseBackup.
// One transaction: if anything fails, nothing is written.
// No health check: restoring a backup is not new physical work.
export async function applyBackup(backup: BackupFile): Promise<void> {
  await db.transaction(
    'rw',
    [db.profile, db.health, db.body, db.plans, db.sets, db.xpAwards, db.questDays, db.dayLogs],
    async () => {
      // A backup without a week schedule (versions 1 to 6) keeps this device's
      // schedule, like every other kind of data an older file does not carry.
      const current = await db.profile.get(PROFILE_ID)
      await db.profile.clear()
      if (backup.data.profile) {
        const keepSchedule =
          backup.data.profile.weekSchedule === undefined && current?.weekSchedule !== undefined
        await db.profile.put(
          keepSchedule ? { ...backup.data.profile, weekSchedule: current?.weekSchedule } : backup.data.profile,
        )
      }
      // Only touch health when the backup actually includes it.
      if (backup.data.health !== undefined) {
        await db.health.clear()
        if (backup.data.health) {
          await db.health.put(backup.data.health)
        }
      }
      // Only touch body and plans when the backup includes them (version 3 and above).
      // A body record from a file older than version 8 carries no sex, target
      // ranges or goal start: this device's values are kept, like the schedule.
      if (backup.data.body !== undefined) {
        const currentBody = await db.body.get(BODY_ID)
        await db.body.clear()
        if (backup.data.body) {
          const keepGoals = backup.version < 8 && currentBody !== undefined
          await db.body.put(keepGoals ? { ...goalFieldsOf(currentBody), ...backup.data.body } : backup.data.body)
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
      // Only touch XP awards when the backup includes them (version 5 and above).
      // Older files leave the award history as it is. Ids are kept, as for sets.
      if (backup.data.xpAwards !== undefined) {
        await db.xpAwards.clear()
        await db.xpAwards.bulkPut(backup.data.xpAwards)
      }
      // Only touch quest days when the backup includes them (version 6 and above).
      // Older files leave them as they are: quest payments are keyed in the award
      // history, so a closed day is never paid twice.
      if (backup.data.questDays !== undefined) {
        await db.questDays.clear()
        await db.questDays.bulkPut(backup.data.questDays)
      }
      // Only touch day logs when the backup includes them (version 8 and above).
      if (backup.data.dayLogs !== undefined) {
        await db.dayLogs.clear()
        await db.dayLogs.bulkPut(backup.data.dayLogs)
      }
    },
  )
}

// Only the version 8 body fields (sex, target ranges, goal start) of a record.
function goalFieldsOf(body: BodyRecord): Partial<BodyRecord> {
  const keep: Partial<BodyRecord> = {}
  for (const key of ['sex', 'goalMinKg', 'goalMaxKg', 'bodyFatMinPct', 'bodyFatMaxPct', 'goalStartKg', 'goalSetDate'] as const) {
    if (body[key] !== undefined) {
      Object.assign(keep, { [key]: body[key] })
    }
  }
  return keep
}