import Dexie from 'dexie'
import type { EntityTable } from 'dexie'
// The XP ledger row type lives with the XP rules (pure engine, no Dexie).
// Type-only import: the engine never imports the database.
import type { XpAward } from '../engine/xp'
// The quest day row type lives with the quest rules (pure engine, no Dexie).
import type { QuestDay, ScheduleDay } from '../engine/quests'

export type { XpAward, QuestDay, ScheduleDay }

// Raw facts only. Level and rank are calculated from XP, never stored.
export interface Profile {
  id: number
  hunterName: string
  createdAt: number
  hunterXp: number
  physicalXp: number
  // The weekday schedule, Monday first (7 entries: a muscle day or 'rest').
  // Not indexed: adding it needs no new database version. Missing = the default.
  weekSchedule?: ScheduleDay[]
}

// Health state is chosen ONLY by the user. It never changes by date.
export type HealthState = 'normal' | 'restricted' | 'recovery'

export interface HealthRecord {
  id: number
  state: HealthState
  changedAt: number
}

// Entered by the user in the app. Never hardcode real values in source code.
export interface BodyRecord {
  id: number
  heightCm: number
  weightKg: number // the CURRENT weight (used by LOG and strength)
  updatedAt: number
  // Batch 4a. Not indexed: adding them needs no new database version.
  sex?: 'male' | 'female' // only for the body fat formula; can be cleared
  goalMinKg?: number // the user's target weight range (30 to 300, min < max)
  goalMaxKg?: number
  bodyFatMinPct?: number // the user's target body fat range (3 to 40, min < max)
  bodyFatMaxPct?: number
  goalStartKg?: number // the 7-day average (or latest weigh-in) when the range was set
  goalSetDate?: string // 'YYYY-MM-DD' when the range was set
}

// One row per local date (batch 4). Every field is optional: only what the
// user logged that day. Entered by the user in the app; never hardcoded.
export interface DayLog {
  localDate: string // 'YYYY-MM-DD'
  weightKg?: number // weigh-in, 30 to 300 kg
  neckCm?: number // body fat measurements, cm
  waistCm?: number
  hipsCm?: number
  sleepMinutes?: number // the night that ENDS on this date, 0 to 960
  sleepQuality?: number // 1 to 5
  mood?: number // 1 to 5
  moodNote?: string // at most 140 characters
  waterMl?: number // 0 to 10000
  meditationMinutes?: number // 0 to 600
  updatedAt: number
}

// Six muscle days plus 'daily' (forearms, abs and cardio).
export type PlanDay = 'chest' | 'biceps' | 'triceps' | 'shoulders' | 'back' | 'legs' | 'daily'

// One record per plan day. Stores exercise ids only, never copies of exercise data.
// The order of exerciseIds is the order the user sees.
export interface PlanRecord {
  day: PlanDay
  exerciseIds: string[]
  updatedAt: number
  // Target sets per exercise id (1 to 10). Missing entry = the default (2).
  // Not indexed: adding it needs no new database version.
  targetSets?: Record<string, number>
}

// One logged set. Stores the exercise id only, never a copy of exercise data.
// Numbers that do not apply to the exercise's kind are null.
export interface SetRecord {
  id: number // auto-numbered by the database
  exerciseId: string
  loggedAt: number // epoch milliseconds
  localDate: string // 'YYYY-MM-DD' in the device's local time
  weightKg: number | null // weighted
  reps: number | null // weighted, bodyweight
  addedWeightKg: number | null // bodyweight or timed, optional
  seconds: number | null // timed
  minutes: number | null // cardio
  bodyweightKg: number | null // saved body weight at the moment of logging, or null
  // true = the user confirmed this very high set is genuine (typo guard).
  // Not indexed: adding it needs no new database version. No screen sets it yet.
  confirmedImplausible?: boolean
}

export const db = new Dexie('the-system') as Dexie & {
  profile: EntityTable<Profile, 'id'>
  health: EntityTable<HealthRecord, 'id'>
  body: EntityTable<BodyRecord, 'id'>
  plans: EntityTable<PlanRecord, 'day'>
  sets: EntityTable<SetRecord, 'id'>
  xpAwards: EntityTable<XpAward, 'id'>
  questDays: EntityTable<QuestDay, 'localDate'>
  dayLogs: EntityTable<DayLog, 'localDate'>
}

// Never edit an existing version. Add a new version with the full table list.
db.version(1).stores({
  profile: 'id',
})

// Version 2: adds the health table. Existing profile data is kept.
db.version(2).stores({
  profile: 'id',
  health: 'id',
})

// Version 3: adds the body table. Existing data is kept.
db.version(3).stores({
  profile: 'id',
  health: 'id',
  body: 'id',
})

// Version 4: adds the plans table (key: day). Existing data is kept.
// No upgrade function: the new table starts empty, so nothing needs converting.
db.version(4).stores({
  profile: 'id',
  health: 'id',
  body: 'id',
  plans: 'day',
})

// Version 5: adds the sets table. Existing data is kept.
// ++id = auto-numbered key. localDate = sets of one day.
// [exerciseId+loggedAt] = sets of one exercise in time order (also serves "by exerciseId").
// No upgrade function: the new table starts empty, so nothing needs converting.
db.version(5).stores({
  profile: 'id',
  health: 'id',
  body: 'id',
  plans: 'day',
  sets: '++id, localDate, [exerciseId+loggedAt]',
})

// Version 6: adds the xpAwards table (the XP ledger: one row per award,
// never deleted with its set, so XP is never taken away). Existing data is kept.
// ++id = auto-numbered key. localDate = today's awards (daily limits).
// No upgrade function: the new table starts empty. Sets logged before this
// version get no XP afterwards (no retroactive XP: they may be test entries).
db.version(6).stores({
  profile: 'id',
  health: 'id',
  body: 'id',
  plans: 'day',
  sets: '++id, localDate, [exerciseId+loggedAt]',
  xpAwards: '++id, localDate',
})

// Version 7 (batch 3a, daily quests): existing data is kept.
// xpAwards gains a UNIQUE index on questKey: one payment per quest key, ever,
// enforced by the database. Training rows have no questKey, so IndexedDB leaves
// them out of that index (nothing to convert, nothing can clash).
// questDays: one row per local date (the quests' progress and the paused flag;
// the streak is calculated from these rows, never stored).
// No upgrade function: the new table starts empty.
db.version(7).stores({
  profile: 'id',
  health: 'id',
  body: 'id',
  plans: 'day',
  sets: '++id, localDate, [exerciseId+loggedAt]',
  xpAwards: '++id, localDate, &questKey',
  questDays: 'localDate',
})

// The device's local date of a time, 'YYYY-MM-DD' (same as logRules'
// toLocalDate; repeated here so the database file imports no store code).
function localDateOf(time: number): string {
  const date = new Date(time)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

// Version 8 (batch 4a, body log): the seven version 7 tables unchanged, plus
// dayLogs (one row per local date). Existing data is kept.
// Upgrade: the current body weight (always entered by the user: the body
// record is only written by SAVE in BODY or by a backup import) becomes the
// first weigh-in, dated the local date of its last update. No valid weight:
// nothing is seeded. Nothing existing is changed or deleted.
db.version(8)
  .stores({
    profile: 'id',
    health: 'id',
    body: 'id',
    plans: 'day',
    sets: '++id, localDate, [exerciseId+loggedAt]',
    xpAwards: '++id, localDate, &questKey',
    questDays: 'localDate',
    dayLogs: 'localDate',
  })
  .upgrade(async (tx) => {
    const body: unknown = await tx.table('body').get(1)
    if (typeof body !== 'object' || body === null) {
      return
    }
    const { weightKg, updatedAt } = body as { weightKg?: unknown; updatedAt?: unknown }
    // Same limits as bodyStore (30 to 300 kg); a real time is needed for the date.
    if (
      typeof weightKg !== 'number' ||
      !Number.isFinite(weightKg) ||
      weightKg < 30 ||
      weightKg > 300 ||
      typeof updatedAt !== 'number' ||
      !Number.isFinite(updatedAt) ||
      updatedAt <= 0
    ) {
      return
    }
    const seed: DayLog = { localDate: localDateOf(updatedAt), weightKg, updatedAt }
    await tx.table('dayLogs').put(seed)
  })