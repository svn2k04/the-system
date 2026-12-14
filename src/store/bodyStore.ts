import { create } from 'zustand'
import { db } from '../storage/db'
import type { BodyRecord } from '../storage/db'
import { toLocalDate } from '../storage/logRules'

type Status = 'loading' | 'ready' | 'error'

const BODY_ID = 1

// Sanity limits to catch typos. These are not medical judgements.
export const MIN_HEIGHT_CM = 100
export const MAX_HEIGHT_CM = 250
export const MIN_WEIGHT_KG = 30
export const MAX_WEIGHT_KG = 300

interface BodyStoreState {
  status: Status
  body: BodyRecord | null // null means the user has not entered anything
  errorMessage: string | null
  load: () => Promise<void>
  save: (heightCm: number, weightKg: number) => Promise<boolean>
}

export const useBodyStore = create<BodyStoreState>((set) => ({
  status: 'loading',
  body: null,
  errorMessage: null,

  load: async () => {
    try {
      const saved = await db.body.get(BODY_ID)
      set({ status: 'ready', body: saved ?? null, errorMessage: null })
    } catch (error) {
      set({
        status: 'error',
        body: null,
        errorMessage: 'Could not read body data: ' + String(error),
      })
    }
  },

  // Returns true if saved. Returns false (and writes nothing) if invalid.
  save: async (heightCm: number, weightKg: number) => {
    const height = Math.round(heightCm)
    const weight = Math.round(weightKg * 10) / 10

    if (!Number.isFinite(height) || height < MIN_HEIGHT_CM || height > MAX_HEIGHT_CM) {
      set({
        errorMessage: `Height must be between ${MIN_HEIGHT_CM} and ${MAX_HEIGHT_CM} cm.`,
      })
      return false
    }
    if (!Number.isFinite(weight) || weight < MIN_WEIGHT_KG || weight > MAX_WEIGHT_KG) {
      set({
        errorMessage: `Weight must be between ${MIN_WEIGHT_KG} and ${MAX_WEIGHT_KG} kg.`,
      })
      return false
    }

    try {
      // One transaction: the body record and today's weigh-in are saved together, or not at all.
      // This store writes the day log row directly (no import of dayLogStore, which imports this
      // store); the BODY panel reloads the day log store after saving.
      const record = await db.transaction('rw', db.body, db.dayLogs, async () => {
        const now = Date.now()
        const current = await db.body.get(BODY_ID)
        // MERGE: sex, target ranges and the goal start are kept. Changing the height never
        // restarts the goal and never removes a weigh-in.
        const next: BodyRecord = { ...current, id: BODY_ID, heightCm: height, weightKg: weight, updatedAt: now }
        await db.body.put(next)
        // A changed weight (or the first one) also becomes today's weigh-in. Other fields of
        // today's row are kept. A height-only change adds no weigh-in.
        if (current === undefined || current.weightKg !== weight) {
          const localDate = toLocalDate(now)
          const today = await db.dayLogs.get(localDate)
          await db.dayLogs.put({ ...today, localDate, weightKg: weight, updatedAt: now })
        }
        return next
      })
      set({ status: 'ready', body: record, errorMessage: null })
      return true
    } catch (error) {
      set({
        status: 'error',
        errorMessage: 'Could not save body data: ' + String(error),
      })
      return false
    }
  },
}))