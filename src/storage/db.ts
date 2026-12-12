import Dexie from 'dexie'
import type { EntityTable } from 'dexie'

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

export const db = new Dexie('the-system') as Dexie & {
  profile: EntityTable<Profile, 'id'>
  health: EntityTable<HealthRecord, 'id'>
  body: EntityTable<BodyRecord, 'id'>
  plans: EntityTable<PlanRecord, 'day'>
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