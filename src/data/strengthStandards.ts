// Published strength standards for the six MAIN lifts. Data only: no logic
// beyond a one-time unit conversion, no React, no database.
//
// SOURCE: Strength Level (strengthlevel.com), male lifters.
//   Columns: Beginner, Novice, Intermediate, Advanced, Elite.
//   Bench press, squat, deadlift, overhead press: 1RM in kg by bodyweight in kg.
//   Barbell row: 1RM by bodyweight, source table in POUNDS (stored as given,
//     converted to kg below).
//   Pull-ups: strict REPS at bodyweight, bodyweight in POUNDS (stored as given,
//     converted to kg below). "<1" in the source is stored as LESS_THAN_ONE.
// Copy any correction EXACTLY from the source. Never invent or "smooth" a value.

export type MainLift = 'bench' | 'squat' | 'deadlift' | 'ohp' | 'row' | 'pullup'

export const MAIN_LIFTS: readonly MainLift[] = ['bench', 'squat', 'deadlift', 'ohp', 'row', 'pullup']

// Beginner, Novice, Intermediate, Advanced, Elite (in that order).
export type Thresholds = readonly [number, number, number, number, number]

export const STANDARD_LEVEL_NAMES = [
  'BEGINNER',
  'NOVICE',
  'INTERMEDIATE',
  'ADVANCED',
  'ELITE',
] as const

export interface StandardRow {
  bodyweightKg: number
  t: Thresholds
}

export interface StandardTable {
  lift: MainLift
  exerciseId: string // the one library exercise this standard applies to
  name: string
  measure: 'oneRepMaxKg' | 'repsAtBodyweight'
  rows: readonly StandardRow[] // ascending bodyweight
}

export const STANDARDS_CREDIT =
  'Strength standards: Strength Level (strengthlevel.com), male lifters, by bodyweight.'

// GAME-DESIGN NUMBERS, NOT PUBLISHED STANDARDS.
// The two tiers above Elite are THE SYSTEM's own targets: Elite x these.
export const NATIONAL_MULTIPLE = 1.07
export const MONARCH_MULTIPLE = 1.15

export const GAME_TIERS_NOTE =
  'NATIONAL and MONARCH targets are game-design values (Elite x 1.07 and x 1.15), not published standards.'

// ---- Unit conversion (used once, when this file loads) ----

export const KG_PER_POUND = 0.45359237

// "<1" in the source pull-up table.
export const LESS_THAN_ONE = 0.5

// One source row: bodyweight, then the five thresholds.
type RawRow = readonly [number, number, number, number, number, number]

function rowsFromKg(raw: readonly RawRow[]): StandardRow[] {
  return raw.map(([bw, b, n, i, a, e]) => ({ bodyweightKg: bw, t: [b, n, i, a, e] }))
}

// Pounds to kg. Bodyweight is rounded to 0.1 kg. Lift weights are rounded to
// whole kg; rep counts (convertValues = false) are not converted.
export function fromPounds(raw: readonly RawRow[], convertValues: boolean): StandardRow[] {
  const bodyweight = (lb: number) => Math.round(lb * KG_PER_POUND * 10) / 10
  const value = (v: number) => (convertValues ? Math.round(v * KG_PER_POUND) : v)
  return raw.map(([bw, b, n, i, a, e]) => ({
    bodyweightKg: bodyweight(bw),
    t: [value(b), value(n), value(i), value(a), value(e)],
  }))
}

// ---- Source tables ----

// BENCH PRESS: kg by kg.
const BENCH_KG: readonly RawRow[] = [
  [50, 27, 41, 58, 78, 101],
  [55, 32, 47, 65, 87, 110],
  [60, 37, 53, 72, 95, 119],
  [65, 42, 59, 79, 102, 128],
  [70, 47, 64, 85, 110, 136],
  [75, 51, 70, 92, 117, 144],
  [80, 56, 75, 98, 124, 151],
  [85, 60, 80, 104, 130, 158],
  [90, 65, 85, 109, 137, 165],
  [95, 69, 90, 115, 143, 172],
  [100, 73, 95, 120, 149, 179],
  [105, 77, 99, 125, 155, 185],
  [110, 81, 104, 131, 160, 191],
  [115, 85, 108, 135, 166, 197],
  [120, 89, 113, 140, 171, 203],
  [125, 93, 117, 145, 176, 209],
  [130, 97, 121, 150, 181, 214],
  [135, 100, 125, 154, 186, 220],
  [140, 104, 129, 158, 191, 225],
]

// SQUAT: kg by kg.
const SQUAT_KG: readonly RawRow[] = [
  [50, 36, 55, 78, 106, 137],
  [55, 43, 63, 88, 118, 150],
  [60, 49, 71, 98, 129, 162],
  [65, 56, 79, 107, 139, 174],
  [70, 62, 86, 116, 149, 185],
  [75, 69, 94, 124, 159, 196],
  [80, 75, 101, 132, 168, 206],
  [85, 81, 108, 140, 177, 216],
  [90, 87, 115, 148, 186, 226],
  [95, 93, 121, 156, 194, 235],
  [100, 98, 128, 163, 203, 244],
  [105, 104, 134, 170, 211, 253],
  [110, 109, 140, 177, 218, 261],
  [115, 115, 147, 184, 226, 270],
  [120, 120, 152, 191, 233, 278],
  [125, 125, 158, 197, 240, 285],
  [130, 130, 164, 203, 247, 293],
  [135, 135, 169, 209, 254, 300],
  [140, 140, 175, 215, 261, 307],
]

// DEADLIFT: kg by kg.
const DEADLIFT_KG: readonly RawRow[] = [
  [50, 46, 68, 96, 129, 164],
  [55, 54, 77, 107, 141, 178],
  [60, 61, 86, 117, 153, 191],
  [65, 68, 95, 127, 164, 204],
  [70, 75, 103, 137, 175, 216],
  [75, 82, 111, 146, 186, 228],
  [80, 89, 119, 155, 196, 239],
  [85, 96, 127, 164, 205, 250],
  [90, 102, 134, 172, 215, 260],
  [95, 108, 141, 180, 224, 270],
  [100, 114, 148, 188, 232, 279],
  [105, 120, 155, 195, 241, 289],
  [110, 126, 161, 203, 249, 298],
  [115, 132, 168, 210, 257, 306],
  [120, 137, 174, 217, 265, 315],
  [125, 143, 180, 224, 272, 323],
  [130, 148, 186, 231, 280, 331],
  [135, 153, 192, 237, 287, 339],
  [140, 159, 198, 243, 294, 346],
]

// OVERHEAD PRESS: kg by kg.
const OHP_KG: readonly RawRow[] = [
  [50, 15, 24, 36, 51, 67],
  [55, 18, 28, 41, 56, 73],
  [60, 21, 32, 45, 62, 79],
  [65, 24, 35, 50, 67, 85],
  [70, 27, 39, 54, 72, 90],
  [75, 30, 43, 58, 76, 96],
  [80, 33, 46, 62, 81, 101],
  [85, 36, 49, 66, 85, 106],
  [90, 38, 53, 70, 90, 111],
  [95, 41, 56, 74, 94, 115],
  [100, 44, 59, 77, 98, 120],
  [105, 47, 62, 81, 102, 124],
  [110, 49, 65, 84, 105, 128],
  [115, 52, 68, 87, 109, 132],
  [120, 54, 71, 90, 113, 136],
  [125, 56, 73, 94, 116, 140],
  [130, 59, 76, 97, 119, 144],
  [135, 61, 79, 100, 123, 147],
  [140, 63, 81, 102, 126, 151],
]

// BARBELL ROW: POUNDS by POUNDS (as published).
const ROW_LB: readonly RawRow[] = [
  [110, 50, 78, 115, 159, 207],
  [120, 58, 89, 128, 174, 225],
  [130, 67, 100, 141, 189, 241],
  [140, 76, 110, 153, 203, 257],
  [150, 84, 120, 165, 217, 273],
  [160, 92, 130, 176, 230, 287],
  [170, 100, 140, 187, 242, 302],
  [180, 108, 149, 198, 255, 315],
  [190, 116, 158, 209, 267, 328],
  [200, 124, 167, 219, 278, 341],
  [210, 131, 176, 229, 289, 354],
  [220, 139, 184, 239, 300, 366],
  [230, 146, 192, 248, 311, 377],
  [240, 153, 201, 257, 321, 389],
  [250, 160, 208, 266, 331, 400],
  [260, 167, 216, 275, 341, 410],
  [270, 173, 224, 284, 350, 421],
  [280, 180, 231, 292, 360, 431],
  [290, 186, 239, 300, 369, 441],
  [300, 193, 246, 308, 378, 451],
  [310, 199, 253, 316, 387, 460],
]

// PULL-UPS: strict REPS by bodyweight in POUNDS (as published).
const LT1 = LESS_THAN_ONE
const PULLUP_LB: readonly RawRow[] = [
  [110, LT1, 6, 14, 24, 34],
  [120, LT1, 7, 14, 24, 34],
  [130, LT1, 7, 14, 23, 33],
  [140, LT1, 7, 14, 23, 32],
  [150, LT1, 7, 14, 22, 31],
  [160, LT1, 7, 14, 22, 30],
  [170, LT1, 7, 13, 21, 29],
  [180, 1, 7, 13, 21, 28],
  [190, 1, 7, 13, 20, 28],
  [200, 1, 7, 12, 19, 27],
  [210, 1, 7, 12, 19, 26],
  [220, LT1, 6, 11, 18, 25],
  [230, LT1, 6, 11, 18, 24],
  [240, LT1, 6, 11, 17, 24],
  [250, LT1, 6, 10, 16, 23],
  [260, LT1, 5, 10, 16, 22],
  [270, LT1, 5, 10, 15, 21],
  [280, LT1, 5, 9, 15, 21],
  [290, LT1, 5, 9, 14, 20],
  [300, LT1, 4, 9, 14, 19],
  [310, LT1, 4, 9, 13, 19],
]

// ---- The tables the engine uses (all in kg) ----

export const STRENGTH_STANDARDS: Readonly<Record<MainLift, StandardTable>> = {
  bench: {
    lift: 'bench',
    exerciseId: 'barbell-bench-press',
    name: 'BENCH PRESS',
    measure: 'oneRepMaxKg',
    rows: rowsFromKg(BENCH_KG),
  },
  squat: {
    lift: 'squat',
    exerciseId: 'barbell-back-squat',
    name: 'SQUAT',
    measure: 'oneRepMaxKg',
    rows: rowsFromKg(SQUAT_KG),
  },
  deadlift: {
    lift: 'deadlift',
    exerciseId: 'conventional-deadlift',
    name: 'DEADLIFT',
    measure: 'oneRepMaxKg',
    rows: rowsFromKg(DEADLIFT_KG),
  },
  ohp: {
    lift: 'ohp',
    exerciseId: 'barbell-overhead-press',
    name: 'OVERHEAD PRESS',
    measure: 'oneRepMaxKg',
    rows: rowsFromKg(OHP_KG),
  },
  row: {
    lift: 'row',
    exerciseId: 'barbell-row',
    name: 'BARBELL ROW',
    measure: 'oneRepMaxKg',
    rows: fromPounds(ROW_LB, true),
  },
  pullup: {
    lift: 'pullup',
    exerciseId: 'pull-up',
    name: 'PULL-UP',
    measure: 'repsAtBodyweight',
    rows: fromPounds(PULLUP_LB, false),
  },
}
