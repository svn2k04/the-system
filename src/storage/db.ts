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

export const db = new Dexie('the-system') as Dexie & {
  profile: EntityTable<Profile, 'id'>
  health: EntityTable<HealthRecord, 'id'>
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