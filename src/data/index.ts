import type { Exercise, MuscleGroup } from './exerciseTypes'
import { CHEST_EXERCISES } from './chest'
import { BICEPS_EXERCISES } from './biceps'
import { TRICEPS_EXERCISES } from './triceps'
import { SHOULDERS_EXERCISES } from './shoulders'
import { BACK_EXERCISES } from './back'
import { LEGS_EXERCISES } from './legs'
import { FOREARMS_EXERCISES } from './forearms'
import { ABS_EXERCISES } from './abs'
import { CARDIO_EXERCISES } from './cardio'

// Every exercise in the library, in one list.
export const ALL_EXERCISES: Exercise[] = [
  ...CHEST_EXERCISES,
  ...BICEPS_EXERCISES,
  ...TRICEPS_EXERCISES,
  ...SHOULDERS_EXERCISES,
  ...BACK_EXERCISES,
  ...LEGS_EXERCISES,
  ...FOREARMS_EXERCISES,
  ...ABS_EXERCISES,
  ...CARDIO_EXERCISES,
]

// Returns every id that appears more than once (each repeated id listed once).
export function findDuplicateIds(list: Exercise[]): string[] {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const exercise of list) {
    if (seen.has(exercise.id)) {
      duplicates.add(exercise.id)
    } else {
      seen.add(exercise.id)
    }
  }
  return [...duplicates]
}

// Safety check: ids must be unique, or logged sets could attach to the wrong exercise.
// While developing, stop loudly. In production, only log, so the app never goes blank.
const duplicateIds = findDuplicateIds(ALL_EXERCISES)
if (duplicateIds.length > 0) {
  const message = 'Exercise library has duplicate ids: ' + duplicateIds.join(', ')
  if (import.meta.env.DEV) {
    throw new Error(message)
  }
  console.error(message)
}

// Look up one exercise by its id.
export const EXERCISES_BY_ID: ReadonlyMap<string, Exercise> = new Map(
  ALL_EXERCISES.map((exercise) => [exercise.id, exercise]),
)

// All exercises for one muscle group.
export function getExercisesByGroup(group: MuscleGroup): Exercise[] {
  return ALL_EXERCISES.filter((exercise) => exercise.group === group)
}
