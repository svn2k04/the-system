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

// Version 1 of the database. When the structure changes later,
// add a version(2) block with an upgrade step. Never edit version 1.
export const db = new Dexie('the-system') as Dexie & {
  profile: EntityTable<Profile, 'id'>
}

db.version(1).stores({
  profile: 'id',
})