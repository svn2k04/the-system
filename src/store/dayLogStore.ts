import { create } from 'zustand'
import { average7 } from '../engine/body'
import type { WeighIn } from '../engine/body'
import { addDays } from '../engine/quests'
import { db } from '../storage/db'
import type { BodyRecord, DayLog } from '../storage/db'
import { toLocalDate } from '../storage/logRules'
import { MAX_WEIGHT_KG, MIN_WEIGHT_KG, useBodyStore } from './bodyStore'

// Day logs: one row per local date. In this step only weigh-ins and body
// measurements (neck, waist, hips) are written, plus the body goal fields.
// No XP, no quests and no streaks here: body data is never rewarded.

type Status = 'loading' | 'ready' | 'error'

const BODY_ID = 1

// The same limits as backup version 8. PROVISIONAL.
export const MIN_GIRTH_CM = 20
export const MAX_GIRTH_CM = 200
export const GIRTH_STEP_CM = 0.5
export const MIN_BODY_FAT_PCT = 3
export const MAX_BODY_FAT_PCT = 40
export const BODY_FAT_STEP_PCT = 0.5
export const CHART_DAYS = 90

// Every field of a day log except its date and time.
const VALUE_FIELDS = [
  'weightKg',
  'neckCm',
  'waistCm',
  'hipsCm',
  'sleepMinutes',
  'sleepQuality',
  'mood',
  'moodNote',
  'waterMl',
  'meditationMinutes',
] as const

export interface Measurements {
  neckCm: number
  waistCm: number
  hipsCm?: number // only needed for the female formula; left as it is when not given
}

interface DayLogStoreState {
  status: Status
  weighIns: WeighIn[] // every weigh-in, NEWEST first
  chart: WeighIn[] // weigh-ins of the last 90 days, OLDEST first
  today: DayLog | null // today's row, or null if nothing is logged today
  errorMessage: string | null // the database could not be read or written
  validationError: string | null // the last action was refused (nothing was written)
  load: () => Promise<void>
  // Every action returns true if saved, false if nothing was written.
  saveWeight: (weightKg: number) => Promise<boolean>
  deleteWeighIn: (localDate: string) => Promise<boolean>
  saveMeasurements: (values: Measurements) => Promise<boolean>
  setSex: (sex: 'male' | 'female' | null) => Promise<boolean>
  setWeightRange: (minKg: number, maxKg: number) => Promise<boolean>
  setBodyFatRange: (minPct: number, maxPct: number) => Promise<boolean>
}

// Runs tasks one at a time, so two quick taps cannot overwrite each other.
let queue: Promise<unknown> = Promise.resolve()
function runInQueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task, task)
  queue = result.catch(() => undefined)
  return result
}

// Rounds to a step and checks the limits. Returns the clean value or null.
function clean(value: number, step: number, min: number, max: number): number | null {
  if (!Number.isFinite(value)) {
    return null
  }
  const rounded = Math.round(Math.round(value / step) * step * 10) / 10
  return rounded >= min && rounded <= max ? rounded : null
}

function hasValues(log: DayLog): boolean {
  return VALUE_FIELDS.some((key) => log[key] !== undefined)
}

function weighInsOf(logs: readonly DayLog[]): WeighIn[] {
  return logs
    .filter((log) => typeof log.weightKg === 'number')
    .map((log) => ({ localDate: log.localDate, weightKg: log.weightKg as number }))
    .sort((a, b) => (a.localDate < b.localDate ? 1 : a.localDate > b.localDate ? -1 : 0))
}

export const useDayLogStore = create<DayLogStoreState>((set, get) => {
  // Reads every day log and rebuilds the screen's data.
  async function refresh(): Promise<void> {
    const logs = await db.dayLogs.toArray()
    const today = toLocalDate(Date.now())
    const weighIns = weighInsOf(logs)
    const firstChartDay = addDays(today, -(CHART_DAYS - 1))
    set({
      status: 'ready',
      weighIns,
      chart: weighIns.filter((entry) => entry.localDate >= firstChartDay).reverse(),
      today: logs.find((log) => log.localDate === today) ?? null,
      errorMessage: null,
    })
  }

  // Runs one write in the queue, then refreshes. Never throws.
  async function write(what: string, task: () => Promise<void>): Promise<boolean> {
    return runInQueue(async () => {
      try {
        await task()
        set({ validationError: null })
        await refresh()
        return true
      } catch (error) {
        set({ status: 'error', errorMessage: `Could not save ${what}: ` + String(error) })
        return false
      }
    })
  }

  function refuse(message: string): false {
    set({ validationError: message })
    return false
  }

  // Merges fields into TODAY's row (other fields of the day are kept).
  async function mergeToday(fields: Partial<DayLog>): Promise<void> {
    const now = Date.now()
    const localDate = toLocalDate(now)
    const current = await db.dayLogs.get(localDate)
    await db.dayLogs.put({ ...current, ...fields, localDate, updatedAt: now })
  }

  // Merges fields into the body record. Needs a saved height and weight first.
  async function mergeBody(fields: Partial<BodyRecord>): Promise<boolean> {
    const current = await db.body.get(BODY_ID)
    if (current === undefined) {
      return false
    }
    await db.body.put({ ...current, ...fields, id: BODY_ID, updatedAt: Date.now() })
    return true
  }

  // The body store keeps its own copy of the record: reload it after a change.
  function reloadBody(): void {
    void useBodyStore.getState().load()
  }

  return {
    status: 'loading',
    weighIns: [],
    chart: [],
    today: null,
    errorMessage: null,
    validationError: null,

    load: async () => {
      try {
        await refresh()
      } catch (error) {
        set({ status: 'error', errorMessage: 'Could not read day logs: ' + String(error) })
      }
    },

    // Today's weigh-in. Also becomes the current weight used by LOG and strength.
    saveWeight: async (weightKg) => {
      const weight = clean(weightKg, 0.1, MIN_WEIGHT_KG, MAX_WEIGHT_KG)
      if (weight === null) {
        return refuse(`Weight must be between ${MIN_WEIGHT_KG} and ${MAX_WEIGHT_KG} kg.`)
      }
      const saved = await write('the weigh-in', () =>
        db.transaction('rw', db.dayLogs, db.body, async () => {
          await mergeToday({ weightKg: weight })
          await mergeBody({ weightKg: weight })
        }),
      )
      if (saved) {
        reloadBody()
      }
      return saved
    },

    // Clears the weight of one day. Other fields of that day are kept; an
    // emptied row is removed. NEVER changes the current weight (body.weightKg).
    deleteWeighIn: async (localDate) => {
      const exists = get().weighIns.some((entry) => entry.localDate === localDate)
      if (!exists) {
        return refuse('That weigh-in no longer exists.')
      }
      return write('the change', () =>
        db.transaction('rw', db.dayLogs, async () => {
          const current = await db.dayLogs.get(localDate)
          if (current === undefined) {
            return
          }
          const rest: DayLog = { ...current, updatedAt: Date.now() }
          delete rest.weightKg
          if (hasValues(rest)) {
            await db.dayLogs.put(rest)
          } else {
            await db.dayLogs.delete(localDate)
          }
        }),
      )
    },

    // Today's neck, waist and (optional) hips, in 0.5 cm steps.
    saveMeasurements: async ({ neckCm, waistCm, hipsCm }) => {
      const neck = clean(neckCm, GIRTH_STEP_CM, MIN_GIRTH_CM, MAX_GIRTH_CM)
      const waist = clean(waistCm, GIRTH_STEP_CM, MIN_GIRTH_CM, MAX_GIRTH_CM)
      const hips = hipsCm === undefined ? undefined : clean(hipsCm, GIRTH_STEP_CM, MIN_GIRTH_CM, MAX_GIRTH_CM)
      if (neck === null || waist === null || hips === null) {
        return refuse(`Measurements must be between ${MIN_GIRTH_CM} and ${MAX_GIRTH_CM} cm.`)
      }
      return write('the measurements', () =>
        db.transaction('rw', db.dayLogs, async () => {
          await mergeToday({ neckCm: neck, waistCm: waist, ...(hips === undefined ? {} : { hipsCm: hips }) })
        }),
      )
    },

    // Used only by the body fat formula. null clears it.
    setSex: async (sex) => {
      let missing = false
      const saved = await write('the setting', () =>
        db.transaction('rw', db.body, async () => {
          const current = await db.body.get(BODY_ID)
          if (current === undefined) {
            missing = true
            return
          }
          const next: BodyRecord = { ...current, updatedAt: Date.now() }
          if (sex === null) {
            delete next.sex
          } else {
            next.sex = sex
          }
          await db.body.put(next)
        }),
      )
      if (missing) {
        return refuse('Save your height and weight first.')
      }
      if (saved) {
        reloadBody()
      }
      return saved
    },

    // A new target weight range RESTARTS the goal: from today, starting at the
    // current 7-day average (or the latest weigh-in if none this week).
    setWeightRange: async (minKg, maxKg) => {
      const min = clean(minKg, 0.1, MIN_WEIGHT_KG, MAX_WEIGHT_KG)
      const max = clean(maxKg, 0.1, MIN_WEIGHT_KG, MAX_WEIGHT_KG)
      if (min === null || max === null || min >= max) {
        return refuse(`The range must be between ${MIN_WEIGHT_KG} and ${MAX_WEIGHT_KG} kg, minimum below maximum.`)
      }
      const today = toLocalDate(Date.now())
      const { weighIns } = get()
      const average = average7(weighIns, today)
      const startRaw = average ?? weighIns[0]?.weightKg ?? null
      if (startRaw === null) {
        return refuse('Log a weigh-in first. The goal starts from your weight.')
      }
      const start = Math.round(startRaw * 10) / 10
      let missing = false
      const saved = await write('the goal', () =>
        db.transaction('rw', db.body, async () => {
          missing = !(await mergeBody({ goalMinKg: min, goalMaxKg: max, goalStartKg: start, goalSetDate: today }))
        }),
      )
      if (missing) {
        return refuse('Save your height and weight first.')
      }
      if (saved) {
        reloadBody()
      }
      return saved
    },

    // Target body fat range (an estimate). Does not restart the weight goal.
    setBodyFatRange: async (minPct, maxPct) => {
      const min = clean(minPct, BODY_FAT_STEP_PCT, MIN_BODY_FAT_PCT, MAX_BODY_FAT_PCT)
      const max = clean(maxPct, BODY_FAT_STEP_PCT, MIN_BODY_FAT_PCT, MAX_BODY_FAT_PCT)
      if (min === null || max === null || min >= max) {
        return refuse(`The range must be between ${MIN_BODY_FAT_PCT} and ${MAX_BODY_FAT_PCT} %, minimum below maximum.`)
      }
      let missing = false
      const saved = await write('the target', () =>
        db.transaction('rw', db.body, async () => {
          missing = !(await mergeBody({ bodyFatMinPct: min, bodyFatMaxPct: max }))
        }),
      )
      if (missing) {
        return refuse('Save your height and weight first.')
      }
      if (saved) {
        reloadBody()
      }
      return saved
    },
  }
})
