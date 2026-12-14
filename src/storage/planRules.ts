import { EXERCISES_BY_ID } from '../data'
import { MUSCLE_GROUP_LABELS } from '../data/exerciseTypes'
import type { MuscleGroup } from '../data/exerciseTypes'
import { STRENGTH_STANDARDS } from '../data/strengthStandards'
import { PILLARS } from '../engine/strength'
import type { Pillar } from '../engine/strength'
import type { PlanDay } from './db'

// Rules for the workout plan. Used by planStore, and later by backup version 3.

export const PLAN_DAYS: PlanDay[] = ['chest', 'biceps', 'triceps', 'shoulders', 'back', 'legs', 'daily']

export const MAX_EXERCISES_PER_DAY = 30

// Which muscle groups each day accepts.
export const DAY_GROUPS: Record<PlanDay, MuscleGroup[]> = {
  chest: ['chest'],
  biceps: ['biceps'],
  triceps: ['triceps'],
  shoulders: ['shoulders'],
  back: ['back'],
  legs: ['legs'],
  daily: ['forearms', 'abs', 'cardio'],
}

export function isPlanDay(value: unknown): value is PlanDay {
  return typeof value === 'string' && (PLAN_DAYS as string[]).includes(value)
}

export function dayLabel(day: PlanDay): string {
  return day === 'daily' ? 'DAILY' : MUSCLE_GROUP_LABELS[day]
}

// The rank gate pillars (PUSH, PULL, LEGS) that have NONE of their gate lifts
// anywhere in the plan. Informational only (the PLAN note); never blocking.
export function missingGatePillars(planIds: Iterable<string>): Pillar[] {
  const ids = new Set(planIds)
  return (Object.keys(PILLARS) as Pillar[]).filter(
    (pillar) => !PILLARS[pillar].some((lift) => ids.has(STRENGTH_STANDARDS[lift].exerciseId)),
  )
}

// Checks one exercise that is about to be placed on a day.
// Returns null if it is allowed, or a message explaining why not.
// The 30-exercise limit is checked by the caller (a swap does not change the count).
export function checkExerciseForDay(
  day: PlanDay,
  exerciseId: string,
  currentIds: readonly string[],
): string | null {
  const exercise = EXERCISES_BY_ID.get(exerciseId)
  if (!exercise) {
    return 'That exercise is not in the library.'
  }
  if (!DAY_GROUPS[day].includes(exercise.group)) {
    return `${exercise.name} is a ${exercise.group} exercise and cannot go on ${dayLabel(day)} day.`
  }
  if (currentIds.includes(exerciseId)) {
    return `${exercise.name} is already on ${dayLabel(day)} day.`
  }
  return null
}
