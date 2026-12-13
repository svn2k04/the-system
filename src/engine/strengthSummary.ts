// Strength summary for the STATUS screen. PURE: no React, no database.
// It only CALLS the existing engine (strength.ts, xp.ts) and the data files.
// No formula lives here: change ratings, caps or standards in those files.

import { EXERCISES_BY_ID } from '../data'
import type { ExerciseKind } from '../data/exerciseTypes'
import { scoringFor } from '../data/exerciseScoring'
import type { ExerciseScoring } from '../data/exerciseScoring'
import { getRankTheme } from '../data/rankThemes'
import { MAIN_LIFTS, STANDARD_LEVEL_NAMES, STRENGTH_STANDARDS } from '../data/strengthStandards'
import type { MainLift } from '../data/strengthStandards'
import {
  PERSONAL_RATING_CAP,
  bestLiftResult,
  estimatedRating,
  personalProgressRating,
  physicalGate,
} from './strength'
import type { GateResult, LiftResult, StrengthSet } from './strength'
import { prScore } from './xp'
import type { PrKey } from './xp'

// A logged set as the summary reads it. SetRecord (storage/db.ts) fits this.
export interface SummarySet extends StrengthSet {
  loggedAt: number
  seconds: number | null
  minutes: number | null
}

// An exercise scored from a related main lift (needs a researched ratio).
export interface EstimatedLine {
  basis: 'estimated'
  exerciseId: string
  name: string
  relatedLift: MainLift
  result: LiftResult // capped at ESTIMATED_RATING_CAP by the engine
}

// An exercise scored as improvement over the user's own first log.
export interface PersonalLine {
  basis: 'personal'
  exerciseId: string
  name: string
  ratioPending: boolean // an estimated exercise still waiting for its ratio
  relatedLift: MainLift | null // set when ratioPending
  rating: number | null // null = no set could be scored
  atCap: boolean // the rating reached PERSONAL_RATING_CAP
  first: number | null // the first logged score (1RM kg, reps or seconds)
  best: number | null // the best score on the same measure
  measure: PrKey | null
}

export type OtherExerciseLine = EstimatedLine | PersonalLine

export interface StrengthSummary {
  lifts: Record<MainLift, LiftResult> // the six published main lifts
  gate: GateResult
  others: OtherExerciseLine[] // every other logged, non-cardio library exercise, by name
}

const MAIN_IDS = new Set(MAIN_LIFTS.map((lift) => STRENGTH_STANDARDS[lift].exerciseId))
const EPSILON = 1e-9

function personalLine(
  exerciseId: string,
  name: string,
  kind: ExerciseKind,
  own: readonly SummarySet[],
  ratioPending: boolean,
  relatedLift: MainLift | null,
): PersonalLine {
  // Oldest first: the first scorable set sets the measure and the baseline.
  const ordered = [...own].sort((a, b) => a.loggedAt - b.loggedAt || a.id - b.id)
  let measure: PrKey | null = null
  let first: number | null = null
  let best: number | null = null
  for (const set of ordered) {
    const score = prScore(kind, set)
    if (score === null) {
      continue
    }
    if (measure === null || first === null || best === null) {
      measure = score.key
      first = score.value
      best = score.value
    } else if (score.key === measure && score.value > best) {
      best = score.value
    }
  }
  const rating = first !== null && best !== null ? personalProgressRating(first, best) : null
  return {
    basis: 'personal',
    exerciseId,
    name,
    ratioPending,
    relatedLift,
    rating,
    atCap: rating !== null && rating >= PERSONAL_RATING_CAP - EPSILON,
    first,
    best,
    measure,
  }
}

// Everything STATUS shows about strength, from the logged sets only.
// `scoringOf` exists so the self-check can inject a synthetic scoring;
// the app always uses the real one.
export function summarizeStrength(
  sets: readonly SummarySet[],
  scoringOf: (exerciseId: string) => ExerciseScoring = scoringFor,
): StrengthSummary {
  const lifts = {} as Record<MainLift, LiftResult>
  for (const lift of MAIN_LIFTS) {
    lifts[lift] = bestLiftResult(lift, sets)
  }
  const gate = physicalGate(lifts)

  const byExercise = new Map<string, SummarySet[]>()
  for (const set of sets) {
    if (MAIN_IDS.has(set.exerciseId)) {
      continue
    }
    const list = byExercise.get(set.exerciseId)
    if (list) {
      list.push(set)
    } else {
      byExercise.set(set.exerciseId, [set])
    }
  }

  const others: OtherExerciseLine[] = []
  for (const [exerciseId, own] of byExercise) {
    const exercise = EXERCISES_BY_ID.get(exerciseId)
    if (!exercise || exercise.kind === 'cardio') {
      continue // unknown ids and cardio have no strength level
    }
    const scoring = scoringOf(exerciseId)
    if (scoring.basis === 'estimated') {
      const estimate = estimatedRating(exerciseId, exercise.kind, scoring, own)
      if (estimate.status !== 'ratio-pending' && estimate.status !== 'not-estimated') {
        others.push({
          basis: 'estimated',
          exerciseId,
          name: exercise.name,
          relatedLift: scoring.relatedLift,
          result: estimate,
        })
        continue
      }
      others.push(
        personalLine(
          exerciseId,
          exercise.name,
          exercise.kind,
          own,
          estimate.status === 'ratio-pending',
          scoring.relatedLift,
        ),
      )
      continue
    }
    others.push(personalLine(exerciseId, exercise.name, exercise.kind, own, false, null))
  }
  others.sort((a, b) => a.name.localeCompare(b.name, 'en'))

  return { lifts, gate, others }
}

// One decimal, rounded DOWN, so the screen never shows more than was earned.
// The epsilon absorbs rounding noise (2.9999999999999996 shows as 3.0).
export function formatRating(rating: number): string {
  if (!Number.isFinite(rating) || rating <= 0) {
    return '0.0'
  }
  return (Math.floor(rating * 10 + EPSILON) / 10).toFixed(1)
}

// The level word for a rating: BELOW BEGINNER, BEGINNER ... ELITE, then the
// two game tiers (names from rankThemes.ts, so a rename shows here too).
export function ratingTierName(rating: number): string {
  const step =
    Number.isFinite(rating) && rating > 0 ? Math.min(Math.floor(rating + EPSILON), 7) : 0
  if (step === 0) {
    return 'BELOW BEGINNER'
  }
  if (step <= STANDARD_LEVEL_NAMES.length) {
    return STANDARD_LEVEL_NAMES[step - 1]
  }
  return getRankTheme(step === 6 ? 'NATIONAL' : 'MONARCH').name
}
