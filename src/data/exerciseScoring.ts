// How each exercise's strength level is scored. Data only.
//
//   published  a published standard exists (src/data/strengthStandards.ts).
//              Only these can prove a rank (the physical gate).
//   estimated  level estimated from a related MAIN lift, using a researched
//              ratio. Lower cap, never counts toward the gate.
//   personal   no standard: scored as improvement over your own first logs.
//              Lowest cap, never counts toward the gate.
//
// Exercises not listed here are 'personal'.
// NEVER invent a ratio: fill in `ratio`, `bodyweightShare` and `source` only
// from a reliable published source shown to the developer first. While a value
// is null, the exercise is scored as personal progress ("RATIO PENDING").

import type { MainLift } from './strengthStandards'
import { STRENGTH_STANDARDS } from './strengthStandards'

export type ScoringBasis = 'published' | 'estimated' | 'personal'

export type ExerciseScoring =
  | { basis: 'published'; lift: MainLift }
  | {
      basis: 'estimated'
      relatedLift: MainLift
      // Related main-lift 1RM divided by this exercise's 1RM. null = pending.
      ratio: number | null
      // Bodyweight exercises: share of bodyweight moved. null = pending.
      bodyweightShare: number | null
      // Citation for the values above. null = pending.
      source: string | null
    }
  | { basis: 'personal' }

export const BASIS_LABELS: Readonly<Record<ScoringBasis, string>> = {
  published: 'PUBLISHED STANDARD',
  estimated: 'ESTIMATED FROM A RELATED LIFT',
  personal: 'PERSONAL PROGRESS',
}

export const RATIO_PENDING_LABEL = 'RATIO PENDING'

const PERSONAL: ExerciseScoring = { basis: 'personal' }

const DIP_FROM_BENCH: ExerciseScoring = {
  basis: 'estimated',
  relatedLift: 'bench',
  ratio: null,
  bodyweightShare: null,
  source: null,
}

export const EXERCISE_SCORING: Readonly<Record<string, ExerciseScoring>> = {
  // The six published main lifts (ids come from the standards file).
  [STRENGTH_STANDARDS.bench.exerciseId]: { basis: 'published', lift: 'bench' },
  [STRENGTH_STANDARDS.squat.exerciseId]: { basis: 'published', lift: 'squat' },
  [STRENGTH_STANDARDS.deadlift.exerciseId]: { basis: 'published', lift: 'deadlift' },
  [STRENGTH_STANDARDS.ohp.exerciseId]: { basis: 'published', lift: 'ohp' },
  [STRENGTH_STANDARDS.row.exerciseId]: { basis: 'published', lift: 'row' },
  [STRENGTH_STANDARDS.pullup.exerciseId]: { basis: 'published', lift: 'pullup' },

  // Estimated from the bench press. Ratios to be supplied by the developer.
  'chest-dip': DIP_FROM_BENCH,
  'triceps-dip': DIP_FROM_BENCH,
}

// The scoring for one exercise. Unlisted exercises are personal progress.
export function scoringFor(exerciseId: string): ExerciseScoring {
  return EXERCISE_SCORING[exerciseId] ?? PERSONAL
}

// True when an estimated exercise still lacks its researched ratio or source.
// (bodyweightShare is checked by the engine, only for bodyweight exercises.)
export function isRatioPending(scoring: ExerciseScoring): boolean {
  return scoring.basis === 'estimated' && (scoring.ratio === null || scoring.source === null)
}
