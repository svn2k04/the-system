import { EXERCISES_BY_ID } from '../data'
import type { ExerciseKind } from '../data/exerciseTypes'

// Rules for logged sets. Pure checks, no database access.
// Used by logStore, and later by backup version 4.

// Sanity limits to catch typos. These are NOT medical limits and say nothing about what is safe.
export const SET_LIMITS = {
  weightKg: { min: 0.5, max: 500 },
  addedWeightKg: { min: 0.5, max: 200 },
  reps: { min: 1, max: 100 },
  seconds: { min: 1, max: 3600 },
  minutes: { min: 1, max: 600 },
} as const

export type SetField = keyof typeof SET_LIMITS

// What a screen sends. Leave out (or null) any number that was not entered.
export interface SetInput {
  exerciseId: string
  weightKg?: number | null
  reps?: number | null
  addedWeightKg?: number | null
  seconds?: number | null
  minutes?: number | null
}

// The checked numbers. All five are present; the ones that do not apply are null.
export type SetValues = Record<SetField, number | null>

const FIELDS: SetField[] = ['weightKg', 'reps', 'addedWeightKg', 'seconds', 'minutes']

// Whole numbers only (weights may have decimals).
const WHOLE: Record<SetField, boolean> = {
  weightKg: false,
  addedWeightKg: false,
  reps: true,
  seconds: true,
  minutes: true,
}

const RANGE_MESSAGES: Record<SetField, string> = {
  weightKg: `Weight must be between ${SET_LIMITS.weightKg.min} and ${SET_LIMITS.weightKg.max} kg.`,
  addedWeightKg: `Added weight must be between ${SET_LIMITS.addedWeightKg.min} and ${SET_LIMITS.addedWeightKg.max} kg.`,
  reps: `Reps must be a whole number from ${SET_LIMITS.reps.min} to ${SET_LIMITS.reps.max}.`,
  seconds: `Seconds must be a whole number from ${SET_LIMITS.seconds.min} to ${SET_LIMITS.seconds.max}.`,
  minutes: `Minutes must be a whole number from ${SET_LIMITS.minutes.min} to ${SET_LIMITS.minutes.max}.`,
}

// Which numbers each kind needs, may have, and how to explain it.
const KIND_RULES: Record<
  ExerciseKind,
  { needs: SetField[]; optional: SetField[]; missing: string; onlyThese: string }
> = {
  weighted: {
    needs: ['weightKg', 'reps'],
    optional: [],
    missing: 'needs a weight and reps.',
    onlyThese: 'is logged as weight and reps only.',
  },
  bodyweight: {
    needs: ['reps'],
    optional: ['addedWeightKg'],
    missing: 'needs reps.',
    onlyThese: 'is logged as reps, with optional added weight.',
  },
  timed: {
    needs: ['seconds'],
    optional: ['addedWeightKg'],
    missing: 'needs a time in seconds.',
    onlyThese: 'is logged in seconds, with optional added weight.',
  },
  cardio: {
    needs: ['minutes'],
    optional: [],
    missing: 'needs minutes.',
    onlyThese: 'is logged in minutes only.',
  },
}

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null
}

// Checks one number. Returns the clean number, or a message.
function checkField(field: SetField, value: unknown): number | string {
  const { min, max } = SET_LIMITS[field]
  if (field === 'addedWeightKg' && value === 0) {
    return 'Leave added weight empty if you used none.'
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return RANGE_MESSAGES[field]
  }
  if (WHOLE[field]) {
    if (!Number.isInteger(value) || value < min || value > max) {
      return RANGE_MESSAGES[field]
    }
    return value
  }
  // Weights: keep two decimals, so 1.25 kg plates work.
  const rounded = Math.round(value * 100) / 100
  if (rounded < min || rounded > max) {
    return RANGE_MESSAGES[field]
  }
  return rounded
}

// Checks the numbers for one exercise kind. Returns clean values, or a message.
// name is used in messages; backup can leave it out.
export function checkValuesForKind(
  kind: ExerciseKind,
  input: Partial<Record<SetField, unknown>>,
  name = 'This exercise',
): SetValues | string {
  const rules = KIND_RULES[kind]
  if (rules.needs.some((field) => isEmpty(input[field]))) {
    return `${name} ${rules.missing}`
  }
  const allowed = [...rules.needs, ...rules.optional]
  if (FIELDS.some((field) => !allowed.includes(field) && !isEmpty(input[field]))) {
    return `${name} ${rules.onlyThese}`
  }

  const values: SetValues = {
    weightKg: null,
    reps: null,
    addedWeightKg: null,
    seconds: null,
    minutes: null,
  }
  for (const field of allowed) {
    if (isEmpty(input[field])) {
      continue // only optional fields can be empty here
    }
    const result = checkField(field, input[field])
    if (typeof result === 'string') {
      return result
    }
    values[field] = result
  }
  return values
}

export type SetCheck = { ok: true; values: SetValues } | { ok: false; error: string }

// Checks a set the user wants to log. The exercise must be in the library so its kind is known.
export function checkSetInput(input: SetInput): SetCheck {
  const exercise =
    typeof input?.exerciseId === 'string' ? EXERCISES_BY_ID.get(input.exerciseId) : undefined
  if (!exercise) {
    return { ok: false, error: 'That exercise is not in the library.' }
  }
  const result = checkValuesForKind(exercise.kind, input, exercise.name)
  if (typeof result === 'string') {
    return { ok: false, error: result }
  }
  return { ok: true, values: result }
}

// 'YYYY-MM-DD' from the device's local time (not UTC).
export function toLocalDate(time: number): string {
  const date = new Date(time)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}
