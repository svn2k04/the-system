import { create } from 'zustand'
import { db } from '../storage/db'
import type { PlanDay, PlanRecord } from '../storage/db'
import {
  MAX_EXERCISES_PER_DAY,
  PLAN_DAYS,
  checkExerciseForDay,
  dayLabel,
  isPlanDay,
} from '../storage/planRules'

type Status = 'loading' | 'ready' | 'error'

// Ordered exercise ids for every plan day.
export type Plans = Record<PlanDay, string[]>

// NOTE: editing the plan is deliberately allowed in every health state.
// Pausing physical work is the quest engine's job, not the plan's.

interface PlanStoreState {
  status: Status
  // null until the plan is loaded, or if loading failed. Never shown as an empty plan.
  plans: Plans | null
  errorMessage: string | null // the database could not be read or written
  validationError: string | null // the last edit was refused (nothing was written)
  load: () => Promise<void>
  // Each edit returns true if saved, false if nothing was written.
  addExercise: (day: PlanDay, exerciseId: string) => Promise<boolean>
  removeExercise: (day: PlanDay, exerciseId: string) => Promise<boolean>
  swapExercise: (day: PlanDay, oldId: string, newId: string) => Promise<boolean>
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

// A change returns the new list of ids, or a message explaining why it is refused.
type Change = (current: readonly string[]) => string[] | string

export const usePlanStore = create<PlanStoreState>((set, get) => {
  function edit(day: PlanDay, change: Change): Promise<boolean> {
    return runInQueue(async () => {
      const { status, plans } = get()
      if (status !== 'ready' || plans === null) {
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

      // Write first. Only update the screen's data after the save succeeded.
      const record: PlanRecord = { day, exerciseIds: result, updatedAt: Date.now() }
      try {
        await db.plans.put(record)
        set({ plans: { ...plans, [day]: result }, validationError: null })
        return true
      } catch (error) {
        set({
          status: 'error',
          errorMessage: 'Could not save the plan: ' + String(error),
        })
        return false
      }
    })
  }

  return {
    status: 'loading',
    plans: null,
    errorMessage: null,
    validationError: null,

    load: () =>
      runInQueue(async () => {
        try {
          const records = await db.plans.toArray()
          const plans = Object.fromEntries(PLAN_DAYS.map((day) => [day, []])) as unknown as Plans
          for (const record of records) {
            if (!isPlanDay(record.day) || !isStringList(record.exerciseIds)) {
              set({
                status: 'error',
                plans: null,
                errorMessage: 'A saved plan day is damaged and could not be read.',
              })
              return
            }
            // Saved ids are kept as they are, even if the library no longer has them.
            plans[record.day] = [...record.exerciseIds]
          }
          set({ status: 'ready', plans, errorMessage: null, validationError: null })
        } catch (error) {
          set({
            status: 'error',
            plans: null,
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
  }
})
