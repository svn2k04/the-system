import Dexie from 'dexie'
import { create } from 'zustand'
import { EXERCISES_BY_ID } from '../data'
import { awardForNewSet } from '../engine/award'
import { sumCardioMinutes } from '../engine/stats'
import type { XpBreakdown } from '../engine/xp'
import { db } from '../storage/db'
import type { SetRecord } from '../storage/db'
import { checkSetInput, toLocalDate } from '../storage/logRules'
import type { SetInput } from '../storage/logRules'
import { useProfileStore } from './profileStore'
import { useQuestStore } from './questStore'

type Status = 'loading' | 'ready' | 'error'

const HEALTH_ID = 1
const BODY_ID = 1
const PROFILE_ID = 1

// History shows only the newest sets of one exercise. All sets are never held in memory.
export const HISTORY_LIMIT = 50

const HEALTH_UNREADABLE = 'Could not read your health state, so logging is paused.'
const HEALTH_PAUSED = 'Logging is paused while you are Restricted or Recovery.'
const BODY_UNREADABLE = 'Could not read your body data, so the set was not saved.'
const PROFILE_UNREADABLE = 'Could not read your hunter profile, so the set was not saved.'

// The XP of the last successful log, for a "+N XP" line later.
export interface LoggedAward {
  setId: number
  breakdown: XpBreakdown
  unverified: boolean // the typo guard flagged the set (no record bonus)
}

function isWholeXp(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

interface LogStoreState {
  status: Status
  errorMessage: string | null // the database could not be read or written
  validationError: string | null // the last log or delete was refused (nothing was written)
  // null = not loaded, or loading failed. Never shown as an empty history.
  history: { exerciseId: string; sets: SetRecord[] } | null // newest first, at most HISTORY_LIMIT
  today: { date: string; sets: SetRecord[] } | null // oldest first
  lastAward: LoggedAward | null // null after a refused or failed log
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

// Read only. The TRAINING XP of the day of this set (the sum of that date's
// training award rows; quest rows do not count towards the training limit), or
// null if it cannot be read. Writes nothing.
export async function readDayTrainingXp(setId: number): Promise<number | null> {
  try {
    return await db.transaction('r', [db.sets, db.xpAwards], async () => {
      const saved = await db.sets.get(setId)
      if (!saved) {
        return null
      }
      const awards = await db.xpAwards.where('localDate').equals(saved.localDate).toArray()
      return awards
        .filter((award) => award.source === 'training')
        .reduce((sum, award) => sum + award.hunter, 0)
    })
  } catch {
    return null
  }
}

// Read only. The Hunter XP awarded today (sum of today's award rows), or null
// if it cannot be read. Writes nothing.
export async function readTodayHunterXp(): Promise<number | null> {
  try {
    const awards = await db.xpAwards.where('localDate').equals(toLocalDate(Date.now())).toArray()
    return awards.reduce((sum, award) => sum + award.hunter, 0)
  } catch {
    return null
  }
}

// Read only. Lifetime totals for the stats hex: cardio minutes (all sets) and
// distinct days with a logged set (award ledger, from its localDate index).
// null if they cannot be read. Writes nothing.
export async function readStatsTotals(): Promise<{ cardioMinutes: number; trainingDays: number } | null> {
  try {
    return await db.transaction('r', [db.sets, db.xpAwards], async () => ({
      cardioMinutes: sumCardioMinutes(await db.sets.toArray()),
      trainingDays: (await db.xpAwards.orderBy('localDate').uniqueKeys()).length,
    }))
  } catch {
    return null
  }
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
    lastAward: null,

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
          set({ validationError: check.error, lastAward: null })
          return false
        }
        // checkSetInput already confirmed the exercise exists; this is a type guard only.
        const exercise = EXERCISES_BY_ID.get(input.exerciseId)
        if (!exercise) {
          set({ validationError: 'That exercise is not in the library.', lastAward: null })
          return false
        }

        let outcome: { refusal: string } | { award: LoggedAward }
        try {
          // ONE transaction: the health check, the body snapshot, the set, its XP award
          // and the profile totals happen together. If anything fails, all of it rolls
          // back: a set never exists without its award, or an award without its set.
          // Returning a refusal writes nothing. ONLY Dexie calls are awaited inside, so
          // the transaction cannot commit early.
          outcome = await db.transaction(
            'rw',
            [db.health, db.body, db.sets, db.profile, db.xpAwards],
            async (): Promise<{ refusal: string } | { award: LoggedAward }> => {
              // HEALTH SAFETY RULE: read the saved state now. Only 'normal' may log physical work.
              let health
              try {
                health = await db.health.get(HEALTH_ID)
              } catch {
                return { refusal: HEALTH_UNREADABLE }
              }
              // No record means no restriction was ever declared (same as healthStore).
              const state = health === undefined ? 'normal' : health.state
              if (state !== 'normal') {
                return { refusal: HEALTH_PAUSED }
              }

              let body
              try {
                body = await db.body.get(BODY_ID)
              } catch {
                return { refusal: BODY_UNREADABLE }
              }

              // The XP totals must be readable whole numbers. Never "repaired" to 0:
              // that would be a deduction. Refuse instead; nothing is written.
              let profile
              try {
                profile = await db.profile.get(PROFILE_ID)
              } catch {
                return { refusal: PROFILE_UNREADABLE }
              }
              if (!profile || !isWholeXp(profile.hunterXp) || !isWholeXp(profile.physicalXp)) {
                return { refusal: PROFILE_UNREADABLE }
              }

              const loggedAt = Date.now()
              const localDate = toLocalDate(loggedAt) // ONE date for the set AND its award
              const bodyweightKg = body?.weightKg ?? null

              // Small indexed reads, both BEFORE the new set is saved.
              const earlier = await db.sets
                .where('[exerciseId+loggedAt]')
                .between([exercise.id, Dexie.minKey], [exercise.id, Dexie.maxKey])
                .toArray()
              // Includes awards of sets deleted later: they still count today.
              const today = await db.xpAwards.where('localDate').equals(localDate).toArray()

              // Pure and synchronous: nothing else is awaited.
              const plan = awardForNewSet({
                exercise,
                values: check.values,
                bodyweightKg,
                earlier,
                today,
              })

              const setId = await db.sets.add({
                exerciseId: exercise.id,
                loggedAt,
                localDate,
                ...check.values,
                bodyweightKg,
              })
              const b = plan.breakdown
              // Always one row, even for 0 XP: the row is what counts this set
              // for today's diminishing returns.
              await db.xpAwards.add({
                loggedAt,
                localDate,
                source: 'training',
                setId,
                exerciseId: exercise.id,
                group: exercise.group,
                setXp: b.setXp,
                exerciseXp: b.exerciseXp,
                workoutXp: b.workoutXp,
                cardioXp: b.cardioXp,
                prXp: b.prXp,
                hunter: plan.hunter,
                physical: plan.physical,
              })
              if (plan.hunter > 0 || plan.physical > 0) {
                // Only ever ADDS whole numbers.
                await db.profile.update(PROFILE_ID, {
                  hunterXp: profile.hunterXp + plan.hunter,
                  physicalXp: profile.physicalXp + plan.physical,
                })
              }
              return { award: { setId, breakdown: b, unverified: plan.unverified } }
            },
          )
        } catch (error) {
          set({
            status: 'error',
            errorMessage: 'Could not save the set: ' + String(error),
            lastAward: null,
          })
          return false
        }

        if ('refusal' in outcome) {
          set({ validationError: outcome.refusal, lastAward: null })
          return false
        }

        set({ validationError: null, lastAward: outcome.award })
        await refreshOpenLists()
        // The header bar and STATUS read the profile store: reload it from the database.
        await useProfileStore.getState().load()
        // Quest progress follows the logged sets (it reports its own errors).
        await useQuestStore.getState().sync()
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
        // A deleted set no longer counts towards today's quests (XP already paid stays).
        await useQuestStore.getState().sync()
        return true
      }),
  }
})
