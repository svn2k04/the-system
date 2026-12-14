// LAST TIME: what was done on an exercise before today, the best recent set
// and a simple double-progression suggestion (8 to 12 reps).
// Pure: no database, no store, no XP. Display only.

import { epley1RM } from './strength'
import type { Equipment, ExerciseKind } from '../data/exerciseTypes'

// PROVISIONAL: the rep range of the double progression.
export const REP_RANGE = { low: 8, high: 12 } as const

// PROVISIONAL: load steps.
export const LOAD_STEPS = {
  bodyweightAddedKg: 2.5, // added weight for bodyweight exercises
  dumbbellSmallBelowKg: 10, // dumbbells below this go up 1 kg, from it 2 kg
} as const

// Next weight step for a weighted exercise (PROVISIONAL). Dumbbells: the
// weight of ONE dumbbell. null = no sensible number (bands, other gear).
export function weightIncrement(equipment: Equipment, topKg: number): number | null {
  switch (equipment) {
    case 'barbell':
    case 'smith':
    case 'machine':
    case 'cable':
      return 2.5
    case 'dumbbell':
      return topKg < LOAD_STEPS.dumbbellSmallBelowKg ? 1 : 2
    case 'kettlebell':
      return 4
    default:
      return null
  }
}

// The numbers of one logged set this module reads (a SetRecord fits).
export interface HistorySet {
  localDate: string
  loggedAt: number
  weightKg: number | null
  reps: number | null
  addedWeightKg: number | null
  seconds: number | null
  minutes: number | null
}

export type BestBasis = 'e1rm' | 'reps' | 'seconds' | 'minutes'

export interface LastTime<S extends HistorySet = HistorySet> {
  lastDate: string | null // newest date before today with a valid set
  lastSets: S[] // that date's sets, oldest first
  best: { set: S; basis: BestBasis; e1rm: number | null } | null // over every valid set before today
  suggestion: string | null
}

function positive(value: number | null): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function hasReps(value: number | null): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1
}

// A set counts only if it has the numbers its kind uses.
function isValid(kind: ExerciseKind, set: HistorySet): boolean {
  switch (kind) {
    case 'weighted':
      return positive(set.weightKg) && hasReps(set.reps)
    case 'bodyweight':
      return hasReps(set.reps)
    case 'timed':
      return positive(set.seconds)
    case 'cardio':
      return positive(set.minutes)
  }
}

// Kilograms as text: at most 2 decimals, no trailing zeros.
export function kgText(value: number): string {
  return String(Math.round(value * 100) / 100)
}

function added(set: HistorySet): number {
  return positive(set.addedWeightKg) ? set.addedWeightKg : 0
}

// Comparison keys, most important first; the newest set wins a full tie.
function bestKey(kind: ExerciseKind, set: HistorySet): number[] {
  switch (kind) {
    case 'weighted':
      return [epley1RM(set.weightKg ?? 0, set.reps ?? 0) ?? 0, set.weightKg ?? 0, set.loggedAt]
    case 'bodyweight':
      return [set.reps ?? 0, added(set), set.loggedAt]
    case 'timed':
      return [set.seconds ?? 0, added(set), set.loggedAt]
    case 'cardio':
      return [set.minutes ?? 0, set.loggedAt]
  }
}

function isBetter(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return a[i] > b[i]
    }
  }
  return false
}

const BASIS: Record<ExerciseKind, BestBasis> = {
  weighted: 'e1rm',
  bodyweight: 'reps',
  timed: 'seconds',
  cardio: 'minutes',
}

function firstTimeText(kind: ExerciseKind): string {
  if (kind === 'weighted') {
    return `FIRST TIME: PICK A WEIGHT YOU CAN LIFT ${REP_RANGE.low} TO ${REP_RANGE.high} TIMES`
  }
  if (kind === 'bodyweight') {
    return `FIRST TIME: AIM FOR ${REP_RANGE.low} TO ${REP_RANGE.high} CLEAN REPS.`
  }
  return 'FIRST TIME: NO EARLIER SESSION.'
}

// Double progression on the last session's sets at its top load (lighter
// warm-up sets are ignored). Timed and cardio get no suggestion.
function suggest(kind: ExerciseKind, equipment: Equipment, lastSets: readonly HistorySet[]): string | null {
  if (kind !== 'weighted' && kind !== 'bodyweight') {
    return null
  }
  const load = (set: HistorySet) => (kind === 'weighted' ? (set.weightKg ?? 0) : added(set))
  const top = Math.max(...lastSets.map(load))
  const weakest = Math.min(...lastSets.filter((set) => load(set) === top).map((set) => Math.floor(set.reps ?? 0)))
  const allAtTop = weakest >= REP_RANGE.high
  if (kind === 'weighted') {
    if (!allAtTop) {
      return `STAY AT ${kgText(top)} KG. AIM FOR ${weakest + 1} REPS ON YOUR WEAKEST SET.`
    }
    const step = weightIncrement(equipment, top)
    return step === null
      ? `ADD A LITTLE LOAD. AIM FOR ${REP_RANGE.low} REPS.`
      : `TRY ${kgText(top + step)} KG. AIM FOR ${REP_RANGE.low} REPS.`
  }
  if (allAtTop) {
    return `AIM FOR ${weakest + 1} REPS, OR TRY +${kgText(top + LOAD_STEPS.bodyweightAddedKg)} KG AND AIM FOR ${REP_RANGE.low} REPS.`
  }
  const stay = top === 0 ? 'STAY AT BODYWEIGHT' : `STAY AT +${kgText(top)} KG`
  return `${stay}. AIM FOR ${weakest + 1} REPS ON YOUR WEAKEST SET.`
}

// Everything is computed from sets before `today` ('YYYY-MM-DD').
export function lastTime<S extends HistorySet>(input: {
  kind: ExerciseKind
  equipment: Equipment
  sets: readonly S[]
  today: string
}): LastTime<S> {
  const { kind, equipment, today } = input
  const valid = input.sets.filter((set) => set.localDate < today && isValid(kind, set))
  if (valid.length === 0) {
    return { lastDate: null, lastSets: [], best: null, suggestion: firstTimeText(kind) }
  }
  const lastDate = valid.reduce((newest, set) => (set.localDate > newest ? set.localDate : newest), valid[0].localDate)
  const lastSets = valid.filter((set) => set.localDate === lastDate).sort((a, b) => a.loggedAt - b.loggedAt)

  let bestSet = valid[0]
  let bestScore = bestKey(kind, bestSet)
  for (const set of valid.slice(1)) {
    const score = bestKey(kind, set)
    if (isBetter(score, bestScore)) {
      bestSet = set
      bestScore = score
    }
  }
  const e1rm = kind === 'weighted' ? Math.round(bestScore[0] * 10) / 10 : null

  return {
    lastDate,
    lastSets,
    best: { set: bestSet, basis: BASIS[kind], e1rm },
    suggestion: suggest(kind, equipment, lastSets),
  }
}
