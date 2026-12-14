// BODY: US Navy body fat estimate, weigh-in averages, progress toward a
// user-set target range, and the weight chart's points.
// PURE: no React, no database, no writes. No XP, no streak, no quest.
//
// PROVISIONAL game design: tune the constants here only. Never put real
// personal values in this file (the repository is public).

import { addDays, dayDiff } from './quests'

// Fixed safety floor (not editable): the weight at BMI 18.5 for the height
// (WHO adult reference). Nothing below it is ever credited.
export const SAFE_FLOOR_BMI = 18.5
// Shown as a reference line only, never used as a limit.
export const REFERENCE_BMI = 24.9
// Progress counts at most this many kg per FULL week since the goal was set.
export const GOAL_KG_PER_WEEK = 0.5
// No progress or credit for a body fat estimate below this (hard floor).
export const BODY_FAT_HARD_FLOOR = 6

export type Sex = 'male' | 'female'

export interface WeighIn {
  localDate: string // 'YYYY-MM-DD'
  weightKg: number
}

function positive(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

// ---- US Navy body fat (Hodgdon and Beckett, 1984; metric form, cm) ----

// An ESTIMATE in percent, rounded to 0.1, or null for impossible input.
// men:   495 / (1.0324 - 0.19077 log10(waist - neck) + 0.15456 log10(height)) - 450
// women: 495 / (1.29579 - 0.35004 log10(waist + hips - neck) + 0.22100 log10(height)) - 450
export function navyBodyFat(input: {
  sex: Sex
  heightCm: number
  neckCm: number
  waistCm: number
  hipsCm?: number
}): number | null {
  const { sex, heightCm, neckCm, waistCm, hipsCm } = input
  if (!positive(heightCm) || !positive(neckCm) || !positive(waistCm)) {
    return null
  }
  let denominator: number
  if (sex === 'male') {
    const girth = waistCm - neckCm
    if (girth <= 0) {
      return null
    }
    denominator = 1.0324 - 0.19077 * Math.log10(girth) + 0.15456 * Math.log10(heightCm)
  } else {
    if (!positive(hipsCm)) {
      return null
    }
    const girth = waistCm + hipsCm - neckCm
    if (girth <= 0) {
      return null
    }
    denominator = 1.29579 - 0.35004 * Math.log10(girth) + 0.221 * Math.log10(heightCm)
  }
  const percent = 495 / denominator - 450
  if (!Number.isFinite(percent) || percent <= 0) {
    return null
  }
  return Math.round(percent * 10) / 10
}

export type BodyFatStatus = 'in' | 'above' | 'below'

// The estimate against the user's own target range. belowHardFloor: below
// BODY_FAT_HARD_FLOOR, so nothing is counted for it (a note is shown).
export function bodyFatStatus(
  estimate: number,
  minPct: number,
  maxPct: number,
): { status: BodyFatStatus; belowHardFloor: boolean } {
  const status: BodyFatStatus = estimate < minPct ? 'below' : estimate > maxPct ? 'above' : 'in'
  return { status, belowHardFloor: estimate < BODY_FAT_HARD_FLOOR }
}

// ---- Weight reference lines (kg, 0.1 steps) ----

function bmiWeight(bmi: number, heightCm: number): number {
  const metres = heightCm / 100
  return bmi * metres * metres
}

// The safe floor, rounded UP to 0.1 kg (never below BMI 18.5).
export function safeFloorKg(heightCm: number): number {
  return Math.ceil(bmiWeight(SAFE_FLOOR_BMI, heightCm) * 10 - 1e-9) / 10
}

// The BMI 24.9 reference line, rounded DOWN to 0.1 kg. Display only.
export function referenceKg(heightCm: number): number {
  return Math.floor(bmiWeight(REFERENCE_BMI, heightCm) * 10 + 1e-9) / 10
}

// ---- Averages and goal progress ----

// The mean of the weigh-ins from date-6 to date (7 days), or null if none.
export function average7(entries: readonly WeighIn[], date: string): number | null {
  const from = addDays(date, -6)
  const inWindow = entries.filter((e) => e.localDate >= from && e.localDate <= date && positive(e.weightKg))
  if (inWindow.length === 0) {
    return null
  }
  return inWindow.reduce((sum, e) => sum + e.weightKg, 0) / inWindow.length
}

// in: inside the target range. below / above: outside it, progress toward the
// nearest edge. floor: below the safe floor (or the whole range is), nothing
// counted. none: no weigh-in yet, or the range is not valid.
export type GoalState = 'in' | 'below' | 'above' | 'floor' | 'none'

export interface GoalResult {
  percent: number // 0 to 100, whole, rounded down
  state: GoalState
  effectiveMinKg: number // max(goalMinKg, safe floor)
  averageKg: number | null // the 7-day average used
  needsWeighIn: boolean // no weigh-in in the last 7 days: the last result is kept
}

// Progress toward the user's target range [goalMinKg, goalMaxKg].
// - Inside the range (effective minimum = max(goalMinKg, safe floor)): 100.
// - Outside: progress from the start (the average when the goal was set)
//   toward the NEAREST edge, at most GOAL_KG_PER_WEEK per full week since
//   goalSetDate, rounded down.
// - Below the safe floor: nothing is credited.
// - No weigh-in in the last 7 days: worked out at the latest weigh-in, so the
//   shown percent never drops for a missing weigh-in.
export function goalProgress(input: {
  heightCm: number
  goalMinKg: number
  goalMaxKg: number
  startKg: number
  goalSetDate: string
  entries: readonly WeighIn[]
  today: string
}): GoalResult {
  const { heightCm, goalMinKg, goalMaxKg, startKg, goalSetDate, entries, today } = input
  const floor = positive(heightCm) ? safeFloorKg(heightCm) : 0
  const effectiveMinKg = Math.max(goalMinKg, floor)
  const none = (needsWeighIn: boolean): GoalResult => ({
    percent: 0,
    state: 'none',
    effectiveMinKg,
    averageKg: null,
    needsWeighIn,
  })
  if (!positive(heightCm) || !positive(goalMinKg) || !positive(goalMaxKg) || goalMinKg >= goalMaxKg || !positive(startKg)) {
    return none(false)
  }

  let date = today
  let needsWeighIn = false
  if (average7(entries, today) === null) {
    const past = entries.filter((e) => e.localDate <= today && positive(e.weightKg)).map((e) => e.localDate)
    if (past.length === 0) {
      return none(true)
    }
    date = past.reduce((latest, d) => (d > latest ? d : latest), past[0])
    needsWeighIn = true
  }
  const averageKg = average7(entries, date) as number
  const result = (percent: number, state: GoalState): GoalResult => ({
    percent,
    state,
    effectiveMinKg,
    averageKg,
    needsWeighIn,
  })

  // Below the safe floor, or the whole range lies below it: nothing counted.
  if (averageKg < floor || effectiveMinKg > goalMaxKg) {
    return result(0, 'floor')
  }
  if (averageKg <= goalMaxKg && averageKg >= effectiveMinKg) {
    return result(100, 'in')
  }

  const weeks = Math.max(0, Math.floor(dayDiff(goalSetDate, date) / 7))
  const cap = GOAL_KG_PER_WEEK * weeks
  let needed: number
  let moved: number
  let state: GoalState
  if (averageKg > goalMaxKg) {
    needed = Math.max(0, startKg - goalMaxKg)
    moved = Math.max(0, startKg - averageKg)
    state = 'above'
  } else {
    const from = Math.max(startKg, floor) // nothing below the floor counts
    needed = Math.max(0, effectiveMinKg - from)
    moved = Math.max(0, averageKg - from)
    state = 'below'
  }
  const credited = Math.min(moved, needed, cap)
  const percent = needed > 0 ? Math.min(100, Math.floor((100 * credited) / needed + 1e-9)) : 0
  return result(percent, state)
}

// ---- Weight chart ----

function coord(value: number): string {
  return String(Math.round(value * 100) / 100)
}

// SVG polyline points: x follows the real dates (gaps show), y spans the
// lowest to the highest weight (a flat line in the middle if all are equal).
export function chartPoints(entries: readonly WeighIn[], width: number, height: number): string {
  const points = entries
    .filter((e) => positive(e.weightKg))
    .slice()
    .sort((a, b) => (a.localDate < b.localDate ? -1 : a.localDate > b.localDate ? 1 : 0))
  if (points.length === 0) {
    return ''
  }
  const first = points[0].localDate
  const span = dayDiff(first, points[points.length - 1].localDate)
  const weights = points.map((p) => p.weightKg)
  const min = Math.min(...weights)
  const max = Math.max(...weights)
  return points
    .map((p) => {
      const x = span > 0 ? (width * dayDiff(first, p.localDate)) / span : width / 2
      const y = max > min ? ((max - p.weightKg) / (max - min)) * height : height / 2
      return `${coord(x)},${coord(y)}`
    })
    .join(' ')
}
