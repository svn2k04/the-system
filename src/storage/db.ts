import Dexie from 'dexie'
import type { EntityTable } from 'dexie'
// The XP ledger row type lives with the XP rules (pure engine, no Dexie).
// Type-only import: the engine never imports the database.
import type { XpAward } from '../engine/xp'

export type { XpAward }

// Raw facts only. Level and rank are calculated from XP, never stored.
export interface Profile {
  id: number
  hunterName: string
  createdAt: number
  hunterXp: number
  physicalXp: number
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
  weightKg: number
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