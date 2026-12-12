import Dexie from 'dexie'
import { create } from 'zustand'
import { db } from '../storage/db'
import type { SetRecord } from '../storage/db'
import { checkSetInput, toLocalDate } from '../storage/logRules'
import type { SetInput } from '../storage/logRules'

type Status = 'loading' | 'ready' | 'error'

const HEALTH_ID = 1
const BODY_ID = 1

// History shows only the newest sets of one exercise. All sets are never held in memory.
export const HISTORY_LIMIT = 50

const HEALTH_UNREADABLE = 'Could not read your health state, so logging is paused.'
const HEALTH_PAUSED = 'Logging is paused while you are Restricted or Recovery.'
const BODY_UNREADABLE = 'Could not read your body data, so the set was not saved.'

interface LogStoreState {
  status: Status
  errorMessage: string | null // the database could not be read or written
  validationError: string | null // the last log or delete was refused (nothing was written)
  // null = not loaded, or loading failed. Never shown as an empty history.
  history: { exerciseId: string; sets: SetRecord[] } | null // newest first, at most HISTORY_LIMIT
  today: { date: string; sets: SetRecord[] } | null // oldest first
  loadForExercise: (exerciseId: string) => Promise<void>
  loadToday: () => Promise<void>
  // Both return true if saved, false if nothing was written.
  logSet: (input: SetInput) => Promise<boolean>
  deleteSet: (id: number) => Promise<boolean>
}

// Runs tasks one at a time, so two quick taps are saved one after the other, each once.
let queue: Promise<unknown> = Promise.resolve()
function runInQueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task, task)
  queue = result.catch(() => undefined)
  return result
}

function readHistory(exerciseId: string): Promise<SetRecord[]> {
  return db.sets
    .where('[exerciseId+loggedAt]')
    .between([exerciseId, Dexie.minKey], [exerciseId, Dexie.maxKey])
    .reverse()
    .limit(HISTORY_LIMIT)
    .toArray()
}

function readDay(date: string): Promise<SetRecord[]> {
  return db.sets.where('localDate').equals(date).sortBy('loggedAt')
}

export const useLogStore = create<LogStoreState>((set, get) => {
  // After a save or delete: reload the lists that are open, straight from the database.
  async function refreshOpenLists(): Promise<void> {
    const { history, today } = get()
    try {
      if (history !== null) {
        set({ history: { exerciseId: history.exerciseId, sets: await readHistory(history.exerciseId) } })
      }
      if (today !== null) {
        const date = toLocalDate(Date.now())
        set({ today: { date, sets: await readDay(date) } })
      }
    } catch (error) {
      set({
        status: 'error',
        history: null,
        today: null,
        errorMessage: 'The change was saved, but the list could not be refreshed: ' + String(error),
      })
    }
  }

  return {
    status: 'loading',
    errorMessage: null,
    validationError: null,
    history: null,
    today: null,

    loadForExercise: (exerciseId) =>
      runInQueue(async () => {
        try {
          const sets = await readHistory(exerciseId)
          set({ status: 'ready', history: { exerciseId, sets }, errorMessage: null })
        } catch (error) {
          set({
            status: 'error',
            history: null,
            errorMessage: 'Could not read logged sets: ' + String(error),
          })
        }
      }),

    loadToday: () =>
      runInQueue(async () => {
        const date = toLocalDate(Date.now())
        try {
          const sets = await readDay(date)
          set({ status: 'ready', today: { date, sets }, errorMessage: null })
        } catch (error) {
          set({
            status: 'error',
            today: null,
            errorMessage: "Could not read today's sets: " + String(error),
          })
        }
      }),

    logSet: (input) =>
      runInQueue(async () => {
        const check = checkSetInput(input)
        if (!check.ok) {
          set({ validationError: check.error })
          return false
        }

        try {
          // One transaction: the health check, the body snapshot and the save happen together.
          // Returning a message refuses the set; nothing has been written at that point.
          const refusal = await db.transaction('rw', db.health, db.body, db.sets, async () => {
            // HEALTH SAFETY RULE: read the saved state now. Only 'normal' may log physical work.
            let health
            try {
              health = await db.health.get(HEALTH_ID)
            } catch {
              return HEALTH_UNREADABLE
            }
            // No record means no restriction was ever declared (same as healthStore).
            const state = health === undefined ? 'normal' : health.state
            if (state !== 'normal') {
              return HEALTH_PAUSED
            }

            let body
            try {
              body = await db.body.get(BODY_ID)
            } catch {
              return BODY_UNREADABLE
            }

            const loggedAt = Date.now()
            await db.sets.add({
              exerciseId: input.exerciseId,
              loggedAt,
              localDate: toLocalDate(loggedAt),
              ...check.values,
              bodyweightKg: body?.weightKg ?? null,
            })
            return null
          })

          if (refusal !== null) {
            set({ validationError: refusal })
            return false
          }
        } catch (error) {
          set({ status: 'error', errorMessage: 'Could not save the set: ' + String(error) })
          return false
        }

        set({ validationError: null })
        await refreshOpenLists()
        return true
      }),

    // Removing a mistaken entry is allowed in every health state.
    deleteSet: (id) =>
      runInQueue(async () => {
        if (!Number.isInteger(id) || id <= 0) {
          set({ validationError: 'That set no longer exists.' })
          return false
        }
        try {
          const existed = await db.transaction('rw', db.sets, async () => {
            const found = await db.sets.get(id)
            if (!found) {
              return false
            }
            await db.sets.delete(id)
            return true
          })
          if (!existed) {
            set({ validationError: 'That set no longer exists.' })
            return false
          }
        } catch (error) {
          set({ status: 'error', errorMessage: 'Could not delete the set: ' + String(error) })
          return false
        }

        set({ validationError: null })
        await refreshOpenLists()
        return true
      }),
  }
})
