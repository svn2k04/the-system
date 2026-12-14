import { create } from 'zustand'
import { isScheduleDay, isTargetSets, normalizeSchedule } from '../engine/quests'
import type { ScheduleDay } from '../engine/quests'
import { db } from '../storage/db'
import type { PlanDay, PlanRecord } from '../storage/db'
import {
  MAX_EXERCISES_PER_DAY,
  PLAN_DAYS,
  checkExerciseForDay,
  dayLabel,
  isPlanDay,
} from '../storage/planRules'
import { useQuestStore } from './questStore'

type Status = 'loading' | 'ready' | 'error'

const PROFILE_ID = 1

// Ordered exercise ids for every plan day.
export type Plans = Record<PlanDay, string[]>
// Target sets per exercise id, per plan day. A missing entry = the default (2).
export type PlanTargets = Record<PlanDay, Record<string, number>>

// NOTE: editing the plan is deliberately allowed in every health state.
// Pausing physical work is the quest engine's job, not the plan's.

interface PlanStoreState {
  status: Status
  // null until the plan is loaded, or if loading failed. Never shown as an empty plan.
  plans: Plans | null
  targets: PlanTargets | null
  // The weekday schedule, Monday first (stored in the profile; default if none).
  schedule: ScheduleDay[] | null
  errorMessage: string | null // the database could not be read or written
  validationError: string | null // the last edit was refused (nothing was written)
  load: () => Promise<void>
  // Each edit returns true if saved, false if nothing was written.
  addExercise: (day: PlanDay, exerciseId: string) => Promise<boolean>
  removeExercise: (day: PlanDay, exerciseId: string) => Promise<boolean>
  swapExercise: (day: PlanDay, oldId: string, newId: string) => Promise<boolean>
  setTargetSets: (day: PlanDay, exerciseId: string, sets: number) => Promise<boolean>
  setWeekday: (weekday: number, value: ScheduleDay) => Promise<boolean>
}

// Runs tasks one at a time, so two quick taps cannot overwrite each other.
let queue: Promise<unknown> = Promise.resolve()
function runInQueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task, task)
  queue = result.catch(() => undefined)
  return result
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

// Stored targets: undefined, or an object of whole numbers 1 to 10.
function isTargetMap(value: unknown): value is Record<string, number> | undefined {
  if (value === undefined) {
    return true
  }
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(isTargetSets)
  )
}

// Only targets of exercises still on the day are kept.
function keepTargets(targets: Record<string, number>, ids: readonly string[]): Record<string, number> {
  return Object.fromEntries(Object.entries(targets).filter(([id]) => ids.includes(id)))
}

// A change returns the new list of ids, or a message explaining why it is refused.
type Change = (current: readonly string[]) => string[] | string

export const usePlanStore = create<PlanStoreState>((set, get) => {
  // Writes one plan day. Only updates the screen's data after the save succeeded.
  async function save(day: PlanDay, ids: string[], targets: Record<string, number>): Promise<boolean> {
    const { plans, targets: allTargets } = get()
    if (plans === null || allTargets === null) {
      return false
    }
    const kept = keepTargets(targets, ids)
    const record: PlanRecord = {
      day,
      exerciseIds: ids,
      updatedAt: Date.now(),
      ...(Object.keys(kept).length > 0 ? { targetSets: kept } : {}),
    }
    try {
      await db.plans.put(record)
      set({
        plans: { ...plans, [day]: ids },
        targets: { ...allTargets, [day]: kept },
        validationError: null,
      })
    } catch (error) {
      set({
        status: 'error',
        errorMessage: 'Could not save the plan: ' + String(error),
      })
      return false
    }
    // Today's quests follow the plan.
    void useQuestStore.getState().sync()
    return true
  }

  function edit(day: PlanDay, change: Change): Promise<boolean> {
    return runInQueue(async () => {
      const { status, plans, targets } = get()
      if (status !== 'ready' || plans === null || targets === null) {
        set({ validationError: 'Plan is not loaded.' })
        return false
      }
      if (!isPlanDay(day)) {
        set({ validationError: 'That is not a plan day.' })
        return false
      }

      const result = change(plans[day])
      if (typeof result === 'string') {
        set({ validationError: result })
        return false
      }
      // A removed or swapped-out exercise loses its target; a new one starts at the default.
      return save(day, result, targets[day])
    })
  }

  return {
    status: 'loading',
    plans: null,
    targets: null,
    schedule: null,
    errorMessage: null,
    validationError: null,

    load: () =>
      runInQueue(async () => {
        try {
          const records = await db.plans.toArray()
          const plans = Object.fromEntries(PLAN_DAYS.map((day) => [day, []])) as unknown as Plans
          const targets = Object.fromEntries(PLAN_DAYS.map((day) => [day, {}])) as unknown as PlanTargets
          for (const record of records) {
            if (
              !isPlanDay(record.day) ||
              !isStringList(record.exerciseIds) ||
              !isTargetMap(record.targetSets)
            ) {
              set({
                status: 'error',
                plans: null,
                targets: null,
                errorMessage: 'A saved plan day is damaged and could not be read.',
              })
              return
            }
            // Saved ids are kept as they are, even if the library no longer has them.
            plans[record.day] = [...record.exerciseIds]
            targets[record.day] = { ...(record.targetSets ?? {}) }
          }
          const profile = await db.profile.get(PROFILE_ID)
          set({
            status: 'ready',
            plans,
            targets,
            schedule: normalizeSchedule(profile?.weekSchedule),
            errorMessage: null,
            validationError: null,
          })
        } catch (error) {
          set({
            status: 'error',
            plans: null,
            targets: null,
            errorMessage: 'Could not read the plan: ' + String(error),
          })
        }
      }),

    addExercise: (day, exerciseId) =>
      edit(day, (current) => {
        if (current.length >= MAX_EXERCISES_PER_DAY) {
          return `A day can hold at most ${MAX_EXERCISES_PER_DAY} exercises.`
        }
        return checkExerciseForDay(day, exerciseId, current) ?? [...current, exerciseId]
      }),

    removeExercise: (day, exerciseId) =>
      edit(day, (current) => {
        if (!current.includes(exerciseId)) {
          return `That exercise is not on ${dayLabel(day)} day.`
        }
        return current.filter((id) => id !== exerciseId)
      }),

    swapExercise: (day, oldId, newId) =>
      edit(day, (current) => {
        const position = current.indexOf(oldId)
        if (position === -1) {
          return `That exercise is not on ${dayLabel(day)} day.`
        }
        const problem = checkExerciseForDay(day, newId, current)
        if (problem !== null) {
          return problem
        }
        const next = [...current]
        next[position] = newId
        return next
      }),

    setTargetSets: (day, exerciseId, sets) =>
      runInQueue(async () => {
        const { status, plans, targets } = get()
        if (status !== 'ready' || plans === null || targets === null || !isPlanDay(day)) {
          set({ validationError: 'Plan is not loaded.' })
          return false
        }
        if (!plans[day].includes(exerciseId)) {
          set({ validationError: `That exercise is not on ${dayLabel(day)} day.` })
          return false
        }
        if (!isTargetSets(sets)) {
          set({ validationError: 'Target sets must be a whole number from 1 to 10.' })
          return false
        }
        return save(day, plans[day], { ...targets[day], [exerciseId]: sets })
      }),

    // Puts a muscle day (or rest) on a weekday. A muscle day already on another
    // weekday swaps places with this one, so each muscle day stays once.
    setWeekday: (weekday, value) =>
      runInQueue(async () => {
        const { status, schedule } = get()
        if (status !== 'ready' || schedule === null) {
          set({ validationError: 'Plan is not loaded.' })
          return false
        }
        if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || !isScheduleDay(value)) {
          set({ validationError: 'That is not a valid day for the week.' })
          return false
        }
        const next = [...schedule]
        const other = value === 'rest' ? -1 : next.indexOf(value)
        if (other !== -1 && other !== weekday) {
          next[other] = next[weekday]
        }
        next[weekday] = value
        try {
          const updated = await db.profile.update(PROFILE_ID, { weekSchedule: next })
          if (updated === 0) {
            set({ validationError: 'No hunter profile yet, so the week could not be saved.' })
            return false
          }
          set({ schedule: next, validationError: null })
        } catch (error) {
          set({ status: 'error', errorMessage: 'Could not save the week: ' + String(error) })
          return false
        }
        void useQuestStore.getState().sync()
        return true
      }),
  }
})
