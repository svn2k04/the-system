export type MuscleGroup =
  | 'chest'
  | 'biceps'
  | 'triceps'
  | 'shoulders'
  | 'back'
  | 'legs'
  | 'forearms'
  | 'abs'
  | 'cardio'

// weighted: tracked as weight x reps.
// bodyweight: tracked as reps, with optional added weight.
// timed: tracked as seconds held, with optional added weight (planks, hangs, holds).
// cardio: tracked as minutes.
export type ExerciseKind = 'weighted' | 'bodyweight' | 'timed' | 'cardio'

export type Equipment =
  | 'barbell'
  | 'dumbbell'
  | 'machine'
  | 'cable'
  | 'smith'
  | 'kettlebell'
  | 'band'
  | 'bodyweight'
  | 'other'

export interface Exercise {
  id: string
  name: string
  group: MuscleGroup
  kind: ExerciseKind
  equipment: Equipment
}

export const MUSCLE_GROUP_LABELS: Record<MuscleGroup, string> = {
  chest: 'CHEST',
  biceps: 'BICEPS',
  triceps: 'TRICEPS',
  shoulders: 'SHOULDERS',
  back: 'BACK',
  legs: 'LEGS',
  forearms: 'FOREARMS',
  abs: 'ABS',
  cardio: 'CARDIO',
}