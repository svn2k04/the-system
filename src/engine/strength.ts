// Strength engine. PURE functions only: no React, no database, no storage.
// Units: kg. Nothing here changes data; it only reads the sets it is given.
//
// Scale of a strength rating (linear between neighbours, clamped 0 to 7):
//   0 nothing | 1 Beginner | 2 Novice | 3 Intermediate | 4 Advanced | 5 Elite
//   6 NATIONAL (Elite x 1.07) | 7 MONARCH (Elite x 1.15)
// 1 to 5 come from published standards (src/data/strengthStandards.ts).
// 6 and 7 are GAME-DESIGN targets, not published standards.

import { RANK_LADDER } from './ranks'
import type { RankId } from './ranks'
import {
  MONARCH_MULTIPLE,
  NATIONAL_MULTIPLE,
  STRENGTH_STANDARDS,
} from '../data/strengthStandards'
import type { MainLift, Thresholds } from '../data/strengthStandards'
import { scoringFor } from '../data/exerciseScoring' // data only: still pure
import type { ExerciseScoring } from '../data/exerciseScoring'
import type { ExerciseKind } from '../data/exerciseTypes'

// ---- Tuning (provisional) ----

// Reps above this count as this many in the Epley estimate. Epley drifts
// upward past about 10-12 reps, so capping keeps estimates conservative.
export const EPLEY_REP_CAP = 12

// Highest rating an ESTIMATED exercise can reach (Elite). An estimate can
// never claim NATIONAL or MONARCH. Game-design choice.
export const ESTIMATED_RATING_CAP = 5

// Highest rating from PERSONAL PROGRESS (own improvement only). Game-design choice.
export const PERSONAL_RATING_CAP = 3
// Personal progress: +1 rating per +10 % over your own first logged value.
const PERSONAL_STEP = 0.1

// ---- Typo guard (game-design safety numbers, NOT standards) ----
// Because the best set ever counts forever, a typo (300 kg instead of 30 kg)
// would otherwise give a permanent fake rating.
//
// 1. Relative ceiling: a set above MONARCH x 1.25 at that set's bodyweight is
//    'unverified'. It does not count until the user confirms it
//    (set.confirmedImplausible === true).
export const PLAUSIBILITY_MULTIPLE = 1.25
// 2. Absolute limit per lift (estimated 1RM in kg; pull-ups in reps): a set
//    above this is 'over-limit' and NEVER counts, even if confirmed. These are
//    set well above the heaviest lifts ever recorded: a pure typo net.
export const ABSOLUTE_LIMITS: Readonly<Record<MainLift, number>> = {
  bench: 400,
  squat: 550,
  deadlift: 550,
  ohp: 250,
  row: 350,
  pullup: 100,
}

// ---- Types ----

// The fields of a logged set this engine reads. SetRecord in storage/db.ts
// fits this shape. confirmedImplausible is optional and not stored yet: a
// later step adds it, so the user can confirm a genuine but very high set.
export interface StrengthSet {
  id: number
  exerciseId: string
  localDate: string
  weightKg: number | null
  reps: number | null
  addedWeightKg: number | null
  bodyweightKg: number | null // body weight at the moment of logging
  confirmedImplausible?: boolean
}

export type Clamped = 'below' | 'above' | null

export interface ThresholdsAt {
  t: Thresholds // Beginner, Novice, Intermediate, Advanced, Elite
  national: number
  monarch: number
  clamped: Clamped // bodyweight outside the table: the nearest row was used
}

export type Plausibility = 'ok' | 'unverified' | 'over-limit'

// Sets that were looked at but did not count.
export interface SkipCounts {
  noBodyweight: number // no body weight saved at logging time
  notApplicable: number // numbers missing, or a pull-up with added weight
  unverified: number // above the plausibility ceiling, not confirmed yet
  overLimit: number // above the absolute limit: never counts
  unverifiedSetIds: number[] // so a later screen can ask to confirm them
}

export type LiftResult =
  | { status: 'not-logged' } // no set of this exercise exists
  | { status: 'no-bodyweight'; skipped: SkipCounts } // sets exist, none has a body weight
  | { status: 'no-valid-set'; skipped: SkipCounts } // sets exist, none could count
  | {
      status: 'rated'
      rating: number // 0 to 7 (estimated: at most 5)
      rank: RankId
      value: number // best estimated 1RM in kg, or reps for pull-ups
      bodyweightKg: number // of the best set
      setId: number
      localDate: string
      clamped: Clamped
      capped: boolean // the rating was reduced by a cap
      skipped: SkipCounts
    }

export type Pillar = 'push' | 'pull' | 'legs'

// PUSH = best of bench / overhead press, PULL = best of row / pull-up,
// LEGS = best of squat / deadlift.
export const PILLARS: Readonly<Record<Pillar, readonly [MainLift, MainLift]>> = {
  push: ['bench', 'ohp'],
  pull: ['row', 'pullup'],
  legs: ['squat', 'deadlift'],
}

export interface GateResult {
  rating: number // the lowest pillar
  rank: RankId
  pillars: Record<Pillar, { rating: number; fromLift: MainLift | null }>
  unproven: Pillar[] // pillars with no rated lift: they hold the gate at E
}

// ---- Small helpers ----

function isPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function emptySkips(): SkipCounts {
  return { noBodyweight: 0, notApplicable: 0, unverified: 0, overLimit: 0, unverifiedSetIds: [] }
}

// ---- Epley ----

// Estimated one-rep max: weight x (1 + reps / 30), reps capped at
// EPLEY_REP_CAP. A single (1 rep) is already a 1RM: returns the weight itself.
// Returns null for missing or impossible input.
export function epley1RM(weightKg: number, reps: number): number | null {
  if (!isPositive(weightKg) || !Number.isFinite(reps) || reps < 1) {
    return null
  }
  const counted = Math.min(Math.floor(reps), EPLEY_REP_CAP)
  if (counted === 1) {
    return weightKg
  }
  return weightKg * (1 + counted / 30)
}

// ---- Thresholds at a bodyweight ----

// Linear interpolation between the two neighbouring bodyweight rows.
// Outside the table the nearest row is used and `clamped` says so:
// below the lightest row the targets are slightly harder than an exact
// model, above the heaviest row slightly easier.
// Returns null for an invalid bodyweight.
export function thresholdsAt(lift: MainLift, bodyweightKg: number): ThresholdsAt | null {
  if (!isPositive(bodyweightKg)) {
    return null
  }
  const rows = STRENGTH_STANDARDS[lift].rows
  const first = rows[0]
  const last = rows[rows.length - 1]

  let t: Thresholds
  let clamped: Clamped = null
  if (bodyweightKg <= first.bodyweightKg) {
    t = first.t
    clamped = bodyweightKg < first.bodyweightKg ? 'below' : null
  } else if (bodyweightKg >= last.bodyweightKg) {
    t = last.t
    clamped = bodyweightKg > last.bodyweightKg ? 'above' : null
  } else {
    let upper = 1
    while (rows[upper].bodyweightKg < bodyweightKg) {
      upper += 1
    }
    const low = rows[upper - 1]
    const high = rows[upper]
    const f = (bodyweightKg - low.bodyweightKg) / (high.bodyweightKg - low.bodyweightKg)
    const mix = (i: number) => low.t[i] + f * (high.t[i] - low.t[i])
    t = [mix(0), mix(1), mix(2), mix(3), mix(4)]
  }

  const elite = t[4]
  return { t, national: elite * NATIONAL_MULTIPLE, monarch: elite * MONARCH_MULTIPLE, clamped }
}

// ---- Rating and rank ----

// 0 to 7, linear between the anchors 0, Beginner ... Elite, NATIONAL, MONARCH.
export function strengthRating(value: number, th: ThresholdsAt): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0
  }
  const anchors = [0, ...th.t, th.national, th.monarch]
  for (let i = 1; i < anchors.length; i++) {
    if (value <= anchors[i]) {
      return i - 1 + (value - anchors[i - 1]) / (anchors[i] - anchors[i - 1])
    }
  }
  return anchors.length - 1 // above MONARCH: clamped to 7
}

// Below 1 = E, 1 = D (Beginner), 2 = C, 3 = B, 4 = A, 5 = S (Elite),
// 6 = NATIONAL, 7 = MONARCH. The tiny epsilon absorbs rounding noise
// (5.9999999999 must still count as 6).
export function ratingToRank(rating: number): RankId {
  if (!Number.isFinite(rating) || rating <= 0) {
    return RANK_LADDER[0]
  }
  const step = Math.min(Math.floor(rating + 1e-9), RANK_LADDER.length - 1)
  return RANK_LADDER[step]
}

// ---- Typo guard ----

// Classifies one value (1RM kg, or reps for pull-ups) against the guard.
export function checkPlausibility(
  lift: MainLift,
  value: number,
  th: ThresholdsAt,
  confirmed: boolean,
): Plausibility {
  if (value > ABSOLUTE_LIMITS[lift]) {
    return 'over-limit'
  }
  if (value > th.monarch * PLAUSIBILITY_MULTIPLE && !confirmed) {
    return 'unverified'
  }
  return 'ok'
}

// ---- Best result per lift ----

// Shared by the published and estimated paths. `valueOf` turns a set into
// the value compared with `lift`'s table (null = this set does not apply).
function bestResult(
  lift: MainLift,
  sets: readonly StrengthSet[],
  valueOf: (set: StrengthSet, bodyweightKg: number) => number | null,
  cap: number,
): LiftResult {
  if (sets.length === 0) {
    return { status: 'not-logged' }
  }
  const skipped = emptySkips()
  let best: Extract<LiftResult, { status: 'rated' }> | null = null

  for (const set of sets) {
    const bodyweight = set.bodyweightKg
    if (!isPositive(bodyweight)) {
      skipped.noBodyweight += 1
      continue
    }
    const value = valueOf(set, bodyweight)
    const th = thresholdsAt(lift, bodyweight)
    if (value === null || th === null) {
      skipped.notApplicable += 1
      continue
    }
    const plausibility = checkPlausibility(lift, value, th, set.confirmedImplausible === true)
    if (plausibility === 'over-limit') {
      skipped.overLimit += 1
      continue
    }
    if (plausibility === 'unverified') {
      skipped.unverified += 1
      skipped.unverifiedSetIds.push(set.id)
      continue
    }
    const raw = strengthRating(value, th)
    const rating = Math.min(raw, cap)
    // The best rating ever counts. On a tie the earlier set is kept.
    if (best === null || rating > best.rating) {
      best = {
        status: 'rated',
        rating,
        rank: ratingToRank(rating),
        value,
        bodyweightKg: bodyweight,
        setId: set.id,
        localDate: set.localDate,
        clamped: th.clamped,
        capped: raw > cap,
        skipped,
      }
    }
  }

  if (best !== null) {
    return { ...best, skipped }
  }
  if (skipped.noBodyweight === sets.length) {
    return { status: 'no-bodyweight', skipped }
  }
  return { status: 'no-valid-set', skipped }
}

// The value one set shows for a MAIN lift: Epley 1RM in kg, or plain reps
// for pull-ups WITHOUT added weight (no Epley, no rep cap).
// null = this set has no such value. Shared by the ratings and the XP typo
// guard, so both always judge a set the same way.
function mainLiftValue(
  lift: MainLift,
  set: Pick<StrengthSet, 'weightKg' | 'reps' | 'addedWeightKg'>,
): number | null {
  if (lift === 'pullup') {
    return set.addedWeightKg === null && isPositive(set.reps) ? set.reps : null
  }
  return set.weightKg !== null && set.reps !== null ? epley1RM(set.weightKg, set.reps) : null
}

// Best rating ever for one MAIN lift. Only sets of that lift's own exercise
// count; each is rated at its own bodyweight snapshot.
export function bestLiftResult(lift: MainLift, sets: readonly StrengthSet[]): LiftResult {
  const exerciseId = STRENGTH_STANDARDS[lift].exerciseId
  const own = sets.filter((set) => set.exerciseId === exerciseId)
  return bestResult(lift, own, (set) => mainLiftValue(lift, set), RANK_LADDER.length - 1)
}

// Typo guard for ONE set (used for XP). Same rules as the ratings:
// - Only the six published main lifts are checked; every other exercise is
//   'ok'. (Estimated exercises can join once their ratios exist.)
// - The absolute limit always applies, with or without a bodyweight.
// - The relative ceiling (MONARCH x 1.25) needs the set's own bodyweight
//   snapshot. With no snapshot, only the absolute limit can apply.
export function plausibilityForSet(
  set: Pick<
    StrengthSet,
    'exerciseId' | 'weightKg' | 'reps' | 'addedWeightKg' | 'bodyweightKg' | 'confirmedImplausible'
  >,
): Plausibility {
  const scoring = scoringFor(set.exerciseId)
  if (scoring.basis !== 'published') {
    return 'ok'
  }
  const value = mainLiftValue(scoring.lift, set)
  if (value === null) {
    return 'ok'
  }
  if (value > ABSOLUTE_LIMITS[scoring.lift]) {
    return 'over-limit'
  }
  const th = set.bodyweightKg === null ? null : thresholdsAt(scoring.lift, set.bodyweightKg)
  if (th === null) {
    return 'ok'
  }
  return checkPlausibility(scoring.lift, value, th, set.confirmedImplausible === true)
}

// ---- Physical gate ----

// Pillar = the higher of its two lifts (unrated counts as nothing).
// Gate = the LOWEST pillar. A pillar with no rated lift is UNPROVEN and
// holds the gate at E: an unlogged lift is unproven, not zero strength,
// but it cannot prove anything either.
export function physicalGate(results: Readonly<Record<MainLift, LiftResult>>): GateResult {
  const pillars = {} as GateResult['pillars']
  const unproven: Pillar[] = []

  for (const pillar of Object.keys(PILLARS) as Pillar[]) {
    let rating = 0
    let fromLift: MainLift | null = null
    for (const lift of PILLARS[pillar]) {
      const result = results[lift]
      if (result.status === 'rated' && (fromLift === null || result.rating > rating)) {
        rating = result.rating
        fromLift = lift
      }
    }
    pillars[pillar] = { rating, fromLift }
    if (fromLift === null) {
      unproven.push(pillar)
    }
  }

  const rating = Math.min(pillars.push.rating, pillars.pull.rating, pillars.legs.rating)
  return { rating, rank: ratingToRank(rating), pillars, unproven }
}

// ---- Estimated exercises (never part of the gate) ----

// For an exercise scored 'estimated': its own 1RM x ratio gives the related
// main lift's equivalent, rated with that lift's table, capped at
// ESTIMATED_RATING_CAP. Pending (ratio or source missing, or a bodyweight
// exercise without bodyweightShare) returns 'ratio-pending': the caller then
// scores it as personal progress instead.
// Only sets of exerciseId are used.
export function estimatedRating(
  exerciseId: string,
  kind: ExerciseKind,
  scoring: ExerciseScoring,
  sets: readonly StrengthSet[],
): LiftResult | { status: 'ratio-pending' } | { status: 'not-estimated' } {
  if (scoring.basis !== 'estimated') {
    return { status: 'not-estimated' }
  }
  const { ratio, bodyweightShare, source, relatedLift } = scoring
  if (ratio === null || source === null || (kind === 'bodyweight' && bodyweightShare === null)) {
    return { status: 'ratio-pending' }
  }
  if (kind !== 'weighted' && kind !== 'bodyweight') {
    return { status: 'not-estimated' }
  }
  const own = sets.filter((set) => set.exerciseId === exerciseId)
  return bestResult(
    relatedLift,
    own,
    (set, bodyweight) => {
      if (set.reps === null) {
        return null
      }
      const load =
        kind === 'weighted'
          ? set.weightKg
          : bodyweight * (bodyweightShare ?? 0) + (set.addedWeightKg ?? 0)
      const own1RM = load === null ? null : epley1RM(load, set.reps)
      return own1RM === null ? null : own1RM * ratio
    },
    ESTIMATED_RATING_CAP,
  )
}

// ---- Personal progress (never part of the gate) ----

// 1 at your own first logged value, +1 per +10 % above it, capped at
// PERSONAL_RATING_CAP. `first` and `best` are the same kind of number
// (estimated 1RM, reps or seconds). Invalid input gives 0.
export function personalProgressRating(first: number, best: number): number {
  if (!isPositive(first) || !isPositive(best)) {
    return 0
  }
  const rating = 1 + (best / first - 1) / PERSONAL_STEP
  return Math.min(Math.max(rating, 1), PERSONAL_RATING_CAP)
}
