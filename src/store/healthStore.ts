import { create } from 'zustand'
import { db } from '../storage/db'
import type { HealthState } from '../storage/db'

type Status = 'loading' | 'ready' | 'error'

const HEALTH_ID = 1

interface HealthStoreState {
  status: Status
  state: HealthState
  changedAt: number | null
  errorMessage: string | null
  load: () => Promise<void>
  setState: (next: HealthState) => Promise<void>
}

// IMPORTANT for future code: treat anything other than status === 'ready'
// as "do not generate physical quests". Never assume the user is cleared.
export const useHealthStore = create<HealthStoreState>((set) => ({
  status: 'loading',
  state: 'normal',
  changedAt: null,
  errorMessage: null,

  load: async () => {
    try {
      const saved = await db.health.get(HEALTH_ID)
      if (saved) {
        set({
          status: 'ready',
          state: saved.state,
          changedAt: saved.changedAt,
          errorMessage: null,
        })
      } else {
        // No record means the user has never declared a restriction.
        set({ status: 'ready', state: 'normal', changedAt: null, errorMessage: null })
      }
    } catch (error) {
      set({
        status: 'error',
        errorMessage: 'Could not read health state: ' + String(error),
      })
    }
  },

  setState: async (next: HealthState) => {
    const changedAt = Date.now()
    try {
      await db.health.put({ id: HEALTH_ID, state: next, changedAt })
      set({ status: 'ready', state: next, changedAt, errorMessage: null })
    } catch (error) {
      set({
        status: 'error',
        errorMessage: 'Could not save health state: ' + String(error),
      })
    }
  },
}))