// Works out the XP for a NEW logged set. PURE: no React, no database.
// The caller (logStore) reads the data inside its transaction, calls this,
// and writes the result. Nothing here deducts XP.

import type { ExerciseKind, MuscleGroup } from '../data/exerciseTypes'
import type { SetValues } from '../storage/logRules'
import { plausibilityForSet } from './strength'
import { previousBestFor, trainingTotals, xpForSet } from './xp'
import type { TodayAward, XpBreakdown } from './xp'

// An earlier set of the same exercise, as stored.
export interface EarlierSet extends SetValues {
  exerciseId: string
  bodyweightKg: number | null
  confirmedImplausible?: boolean
}

export interface AwardInput {
  exercise: { id: string; group: MuscleGroup; kind: ExerciseKind }
  values: SetValues
  bodyweightKg: number | null // this set's body weight snapshot
  earlier: readonly EarlierSet[] // this exercise's sets already saved (not this one)
  today: readonly TodayAward[] // today's awards, including those of deleted sets
}

export interface AwardPlan {
  breakdown: XpBreakdown
  unverified: boolean // the typo guard flagged this set (no record bonus)
  hunter: number // whole number >= 0, added to the Hunter Level total
  physical: number // whole number >= 0, added to the Physical Evolution total
}

export function awardForNewSet(input: AwardInput): AwardPlan {
  const { exercise, values, bodyweightKg, earlier, today } = input
  // This set: implausible and not confirmed? Then it earns no record bonus
  // (it still earns its normal set XP).
  const unverified =
    plausibilityForSet({ exerciseId: exercise.id, ...values, bodyweightKg }) !== 'ok'
  // Earlier sets the guard rejects never set the bar, so a typo like 300 kg
  // cannot make every real set after it impossible to beat.
  const trusted = earlier.filter((set) => plausibilityForSet(set) === 'ok')
  const previousBest = previousBestFor(exercise.kind, values, trusted)
  const breakdown = xpForSet({ exercise, values, today, previousBest, unverified })
  return { breakdown, unverified, ...trainingTotals(breakdown) }
}
