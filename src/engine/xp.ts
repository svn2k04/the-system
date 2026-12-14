// XP rules for training. PURE functions only: no React, no database, no storage.
// XP is only ever ADDED. Nothing here deducts XP, and every result is a whole
// number >= 0. Invalid input gives zeros; nothing here throws.

import type { ExerciseKind, MuscleGroup } from '../data/exerciseTypes'
import type { SetValues } from '../storage/logRules'
import { epley1RM } from './strength'

// ---- ALL XP NUMBERS (PROVISIONAL) ----
// Tune here only. Changing a number affects FUTURE awards only: XP already
// earned is stored as awarded and is never recalculated or taken away.
export const XP_RULES = {
  // XP per logged set, by muscle group (timed sets use their group's value).
  setXp: {
    chest: 10,
    biceps: 10,
    triceps: 10,
    shoulders: 10,
    back: 10,
    legs: 10,
    forearms: 5,
    abs: 5,
    cardio: 0, // cardio earns per minute instead (cardioPerMinute)
  } satisfies Record<MuscleGroup, number>,
  // Diminishing returns per muscle group per day: the Nth set of a group that
  // day earns setXp x share. Sets 1-6: 100 %, 7-10: 50 %, 11-15: 20 %, 16+: 0.
  diminishing: [
    { upToSet: 6, share: 1 },
    { upToSet: 10, share: 0.5 },
    { upToSet: 15, share: 0.2 },
  ],
  // First set of each different exercise that day (not cardio).
  exerciseBonus: 5,
  maxExerciseBonusesPerGroup: 4,
  // Workout bonus at these counts of non-cardio sets that day.
  workoutBonus: 15,
  workoutBonusAtSets: [4, 8],
  // Cardio: XP per minute, counting at most this many minutes per day.
  cardioPerMinute: 1,
  maxCardioMinutesPerDay: 45,
  // Personal record: beating your previous best for that exercise.
  prBonus: 15,
  maxPrsPerDay: 3,
  // Total training XP per day, everything included.
  dailyCap: 300,
} as const

// Backups are checked against this ceiling. It must stay >= every daily cap
// ever used. NEVER lower it, or older genuine backups would be rejected.
export const HIGHEST_DAILY_CAP_EVER = 300

// ---- Stored award (the ledger row, database table xpAwards). Append-only:
// one row per logged set (never deleted with the set), plus one row per quest
// payment (engine/quests.ts). ----
//   'training': a logged set. The five parts below; hunter = physical = their sum.
//               questKey and questXp are ABSENT (not null), so the unique
//               questKey index skips these rows.
//   'quest':    a quest or streak-milestone bonus. All five parts 0; questKey =
//               its idempotency key (one payment per key, ever); hunter =
//               questXp; physical = questXp, or 0 for streak milestones.
//               localDate = the quest's OWN day (a partial paid when the day
//               closes keeps that day's date).
// xpForSet reads 'training' rows only, so quest XP never touches the training cap.
export interface XpAward {
  id: number
  loggedAt: number // epoch milliseconds
  localDate: string // 'YYYY-MM-DD', the device's local date
  source: 'training' | 'quest'
  questKey?: string // quest rows only
  questXp?: number // quest rows only
  setId: number | null // the set that earned it (that set may be deleted later)
  exerciseId: string | null
  group: MuscleGroup | null
  setXp: number
  exerciseXp: number
  workoutXp: number
  cardioXp: number
  prXp: number
  hunter: number // added to the Hunter Level total
  physical: number // added to the Physical Evolution total
}

// The parts of today's awards that the rules read.
export type TodayAward = Pick<
  XpAward,
  'source' | 'exerciseId' | 'group' | 'setXp' | 'exerciseXp' | 'workoutXp' | 'cardioXp' | 'prXp'
>

export interface XpBreakdown {
  setXp: number
  exerciseXp: number
  workoutXp: number
  cardioXp: number
  prXp: number
  total: number
}

export interface XpInput {
  exercise: { id: string; group: MuscleGroup; kind: ExerciseKind }
  values: SetValues
  // Every training award already given TODAY, including awards for sets that
  // were later deleted. They still count, so delete-and-relog cannot farm XP.
  today: readonly TodayAward[]
  // This exercise's best earlier score on the SAME measure (previousBestFor).
  // null = no earlier set: this set is the baseline, not a record.
  previousBest: number | null
  // true when the strength engine marks this set 'unverified' or over its
  // limit (implausible, not confirmed). Such a set earns normal set XP but
  // never the record bonus. The caller works this out with
  // engine/strength.ts checkPlausibility; this file stays pure.
  unverified?: boolean
}

const ZERO: XpBreakdown = { setXp: 0, exerciseXp: 0, workoutXp: 0, cardioXp: 0, prXp: 0, total: 0 }

// ---- Small helpers ----

// A whole number >= 0, or 0 for anything else (NaN, negative, missing).
function whole(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

function isPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function awardSum(a: TodayAward): number {
  return whole(a.setXp) + whole(a.exerciseXp) + whole(a.workoutXp) + whole(a.cardioXp) + whole(a.prXp)
}

// Share of setXp for the Nth set of a group that day.
function diminishingShare(nth: number): number {
  for (const step of XP_RULES.diminishing) {
    if (nth <= step.upToSet) {
      return step.share
    }
  }
  return 0
}

// True when the numbers a kind needs are present and positive.
function hasNumbers(kind: ExerciseKind, values: SetValues): boolean {
  switch (kind) {
    case 'weighted':
      return isPositive(values.weightKg) && isPositive(values.reps)
    case 'bodyweight':
      return isPositive(values.reps)
    case 'timed':
      return isPositive(values.seconds)
    case 'cardio':
      return isPositive(values.minutes)
    default:
      return false
  }
}

// ---- Personal-record measure ----

// What a record is measured in. Sets are only compared on the same key.
//   weighted:   'epley'  - Epley 1RM of weight x reps
//   bodyweight: 'reps'   - reps, when no weight was added
//               'added'  - Epley 1RM of the ADDED weight, when weight was added
//   timed:      'seconds'
//   cardio:     no record (null)
export type PrKey = 'epley' | 'reps' | 'added' | 'seconds'

export function prScore(kind: ExerciseKind, values: SetValues): { key: PrKey; value: number } | null {
  if (!hasNumbers(kind, values)) {
    return null
  }
  if (kind === 'weighted') {
    const v = epley1RM(values.weightKg as number, values.reps as number)
    return v === null ? null : { key: 'epley', value: v }
  }
  if (kind === 'bodyweight') {
    if (values.addedWeightKg === null) {
      return { key: 'reps', value: values.reps as number }
    }
    const v = isPositive(values.addedWeightKg) ? epley1RM(values.addedWeightKg, values.reps as number) : null
    return v === null ? null : { key: 'added', value: v }
  }
  if (kind === 'timed') {
    return { key: 'seconds', value: values.seconds as number }
  }
  return null
}

// The best earlier score on the same measure as `current`, or null if there is
// none (then `current` is the baseline). `earlier` = this exercise's earlier sets.
export function previousBestFor(
  kind: ExerciseKind,
  current: SetValues,
  earlier: readonly SetValues[],
): number | null {
  const now = prScore(kind, current)
  if (now === null) {
    return null
  }
  let best: number | null = null
  for (const values of earlier) {
    const score = prScore(kind, values)
    if (score !== null && score.key === now.key && (best === null || score.value > best)) {
      best = score.value
    }
  }
  return best
}

// ---- The rule ----

// XP for one logged set. Whole numbers >= 0 only.
export function xpForSet(input: XpInput): XpBreakdown {
  const exercise = input?.exercise
  const values = input?.values
  if (!exercise || !values || !(exercise.group in XP_RULES.setXp)) {
    return { ...ZERO }
  }
  const { id, group, kind } = exercise
  if (!hasNumbers(kind, values)) {
    return { ...ZERO }
  }
  const today = Array.isArray(input.today) ? input.today.filter((a) => a && a.source === 'training') : []

  let setXp = 0
  let exerciseXp = 0
  let workoutXp = 0
  let cardioXp = 0
  let prXp = 0

  if (kind === 'cardio') {
    // Cardio: per minute, up to the daily minute limit (1 XP = 1 counted minute).
    const minutesSoFar = today.reduce((sum, a) => sum + whole(a.cardioXp), 0) / XP_RULES.cardioPerMinute
    const left = Math.max(0, XP_RULES.maxCardioMinutesPerDay - minutesSoFar)
    cardioXp = Math.floor(Math.min(whole(values.minutes), left) * XP_RULES.cardioPerMinute)
  } else {
    // Set XP with diminishing returns for this muscle group today.
    const groupRows = today.filter((a) => a.group === group)
    const nth = groupRows.length + 1
    setXp = Math.floor(XP_RULES.setXp[group] * diminishingShare(nth))

    // Exercise bonus: first set of this exercise today, limited per group.
    const exerciseDoneToday = today.some((a) => a.exerciseId === id)
    const bonusesInGroup = groupRows.filter((a) => whole(a.exerciseXp) > 0).length
    if (!exerciseDoneToday && bonusesInGroup < XP_RULES.maxExerciseBonusesPerGroup) {
      exerciseXp = XP_RULES.exerciseBonus
    }

    // Workout bonus at the 4th and 8th non-cardio set of the day.
    const nonCardioSets = today.filter((a) => a.group !== null && a.group !== 'cardio').length + 1
    if ((XP_RULES.workoutBonusAtSets as readonly number[]).includes(nonCardioSets)) {
      workoutXp = XP_RULES.workoutBonus
    }

    // Personal record: beats the previous best on the same measure.
    const score = prScore(kind, values)
    const prsToday = today.filter((a) => whole(a.prXp) > 0).length
    if (
      score !== null &&
      isPositive(input.previousBest) &&
      score.value > input.previousBest + 1e-9 &&
      input.unverified !== true &&
      prsToday < XP_RULES.maxPrsPerDay
    ) {
      prXp = XP_RULES.prBonus
    }
  }

  // Daily cap over everything. Bonuses are trimmed first, then the base XP.
  let room = Math.max(0, XP_RULES.dailyCap - today.reduce((sum, a) => sum + awardSum(a), 0))
  const take = (amount: number) => {
    const kept = Math.min(amount, room)
    room -= kept
    return kept
  }
  // Base XP claims room first, so a trimmed award keeps its plain set XP.
  setXp = take(setXp)
  cardioXp = take(cardioXp)
  exerciseXp = take(exerciseXp)
  workoutXp = take(workoutXp)
  prXp = take(prXp)

  const total = setXp + exerciseXp + workoutXp + cardioXp + prXp
  return { setXp, exerciseXp, workoutXp, cardioXp, prXp, total }
}

// Training XP adds the same amount to both totals.
export function trainingTotals(breakdown: XpBreakdown): { hunter: number; physical: number } {
  const total = whole(breakdown.total)
  return { hunter: total, physical: total }
}
