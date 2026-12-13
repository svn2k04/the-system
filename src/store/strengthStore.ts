import { create } from 'zustand'
import { summarizeStrength } from '../engine/strengthSummary'
import type { StrengthSummary } from '../engine/strengthSummary'
import { db } from '../storage/db'

type Status = 'idle' | 'loading' | 'ready' | 'error'

const BODY_ID = 1

// Strength standing for the STATUS screen. READ ONLY: this store never
// writes to the database. All maths lives in src/engine (strengthSummary.ts
// calls strength.ts); this file only reads the sets and runs it.
//
// Refreshed by STATUS itself when it opens (tabs remount on every visit), so
// logSet, deleteSet and their transactions need no changes.
interface StrengthStoreState {
  status: Status
  summary: StrengthSummary | null // kept while a reload runs, so nothing flickers
  bodyRecorded: boolean | null // false = no bodyweight saved in MORE -> BODY (none is invented)
  errorMessage: string | null
  load: () => Promise<void>
}

// Only the newest load may write its result (a slow older read never wins).
let loadCount = 0

export const useStrengthStore = create<StrengthStoreState>((set) => ({
  status: 'idle',
  summary: null,
  bodyRecorded: null,
  errorMessage: null,

  load: async () => {
    loadCount += 1
    const mine = loadCount
    set({ status: 'loading' })
    try {
      const { sets, body } = await db.transaction('r', [db.sets, db.body], async () => ({
        sets: await db.sets.toArray(),
        body: await db.body.get(BODY_ID),
      }))
      const summary = summarizeStrength(sets)
      if (mine === loadCount) {
        set({ status: 'ready', summary, bodyRecorded: body !== undefined, errorMessage: null })
      }
    } catch (error) {
      if (mine === loadCount) {
        // The last good summary (if any) stays; the screen says it could not be read.
        set({ status: 'error', errorMessage: 'Could not read strength data: ' + String(error) })
      }
    }
  },
}))
