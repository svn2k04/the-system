// Developer Mode self-check for the strength engine.
// TEST ONLY: synthetic numbers (for example an 80 kg bodyweight), no database,
// no localStorage, never touches real data. Shown only in Developer Mode,
// which exists only on the dev server (import.meta.env.DEV).
//
// Expected values are worked out by hand from the published tables, NOT
// copied from the engine's output. Never change an expected value just to
// make a case pass: find out which side is wrong first.

import {
  STRENGTH_STANDARDS,
  MAIN_LIFTS,
} from '../data/strengthStandards'
import type { MainLift } from '../data/strengthStandards'
import { scoringFor } from '../data/exerciseScoring'
import type { ExerciseScoring } from '../data/exerciseScoring'
import {
  bestLiftResult,
  checkPlausibility,
  epley1RM,
  estimatedRating,
  personalProgressRating,
  physicalGate,
  ratingToRank,
  strengthRating,
  thresholdsAt,
} from '../engine/strength'
import type { GateResult, LiftResult, StrengthSet } from '../engine/strength'
import { formatRating, summarizeStrength } from '../engine/strengthSummary'
import type { OtherExerciseLine, SummarySet } from '../engine/strengthSummary'
import {
  LEVEL_RANKS,
  getLevelProgress,
  hunterRank,
  levelToRank,
  rankRequirements,
  xpRequiredForLevel,
} from '../engine/progression'
import { RANK_LADDER } from '../engine/ranks'
import { previousBestFor, prScore, xpForSet } from '../engine/xp'
import {
  computeStats,
  disciplineStat,
  enduranceStat,
  isLockedStat,
  STAT_INFO,
  STAT_ORDER,
  statsLabel,
  statsSummary,
  statValueText,
  strengthStat,
  sumCardioMinutes,
} from '../engine/stats'
import {
  DAILY_QUESTS,
  REST_DAY_QUESTS,
  addDays,
  bankDay,
  cardioQuestXp,
  closeDayAwards,
  dayFacts,
  dayResult,
  daysBetween,
  foldStreak,
  generateDailyQuests,
  isWorkoutDone,
  missedDayPaused,
  muscleDaysDone,
  newAwards,
  openDayAwards,
  planDayProgress,
  trainedMuscleDays,
  walkQuestXp,
  weekAward,
  weekStart,
  weekStatus,
  weekdayIndex,
  workoutProgress,
  workoutQuestXp,
} from '../engine/quests'
import type {
  DayFacts,
  DayResult,
  DayType,
  QuestAward,
  QuestId,
  StreakState,
  WeekDayRecord,
  WeekStatus,
} from '../engine/quests'
import { missingGatePillars } from '../storage/planRules'
import { plausibilityForSet } from '../engine/strength'
import { awardForNewSet } from '../engine/award'
import type { EarlierSet } from '../engine/award'
import { HIGHEST_DAILY_CAP_EVER, XP_RULES } from '../engine/xp'
import { BACKUP_VERSION, backupToText, parseBackup } from '../storage/backup'
import type { BackupFile } from '../storage/backup'
import type { TodayAward, XpBreakdown, XpInput } from '../engine/xp'
import type { SetValues } from '../storage/logRules'
import type { Equipment, ExerciseKind, MuscleGroup } from '../data/exerciseTypes'
import { EXERCISES_BY_ID } from '../data'
import {
  average7,
  bodyFatStatus,
  chartPoints,
  goalProgress,
  navyBodyFat,
  referenceKg,
  safeFloorKg,
} from '../engine/body'
import type { GoalResult, WeighIn } from '../engine/body'
import { kgText, lastTime } from '../engine/lastTime'
import type { HistorySet } from '../engine/lastTime'

export interface CheckResult {
  name: string
  expected: string
  actual: string
  pass: boolean
}

export interface CheckReport {
  results: CheckResult[]
  passed: number
  total: number
}

const TOLERANCE = 1e-6

function fmt(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return String(value)
  }
  return String(Math.round(value * 10000) / 10000)
}

function near(a: number | null | undefined, b: number, tol = TOLERANCE): boolean {
  return typeof a === 'number' && Math.abs(a - b) <= tol
}

// ---- Synthetic sets ----

let nextId = 1

function makeSet(
  exerciseId: string,
  fields: Partial<Omit<StrengthSet, 'id' | 'exerciseId'>>,
): StrengthSet {
  return {
    id: nextId++,
    exerciseId,
    localDate: '2000-01-01', // synthetic date
    weightKg: null,
    reps: null,
    addedWeightKg: null,
    bodyweightKg: null,
    ...fields,
  }
}

const BENCH_ID = STRENGTH_STANDARDS.bench.exerciseId
const PULLUP_ID = STRENGTH_STANDARDS.pullup.exerciseId

function benchSet(weightKg: number, reps: number, bodyweightKg: number | null, confirmed?: boolean) {
  return makeSet(BENCH_ID, {
    weightKg,
    reps,
    bodyweightKg,
    ...(confirmed === undefined ? {} : { confirmedImplausible: confirmed }),
  })
}

function pullupSet(reps: number, bodyweightKg: number, addedWeightKg: number | null = null) {
  return makeSet(PULLUP_ID, { reps, bodyweightKg, addedWeightKg })
}

// A ready-made 'rated' result for gate tests.
function rated(rating: number): LiftResult {
  return {
    status: 'rated',
    rating,
    rank: ratingToRank(rating),
    value: 0,
    bodyweightKg: 80,
    setId: 0,
    localDate: '2000-01-01',
    clamped: null,
    capped: false,
    skipped: { noBodyweight: 0, notApplicable: 0, unverified: 0, overLimit: 0, unverifiedSetIds: [] },
  }
}

function describe(result: LiftResult): string {
  if (result.status === 'rated') {
    return `rated ${fmt(result.rating)} (${result.rank})`
  }
  return result.status
}

// ---- Synthetic training days for the XP rules ----

function vals(partial: Partial<SetValues>): SetValues {
  return { weightKg: null, reps: null, addedWeightKg: null, seconds: null, minutes: null, ...partial }
}

interface DayEntry {
  id: string
  group: MuscleGroup
  kind: ExerciseKind
  values: Partial<SetValues>
  previousBest?: number | null
  unverified?: boolean
}

function award(entry: DayEntry, b: XpBreakdown): TodayAward {
  return {
    source: 'training',
    exerciseId: entry.id,
    group: entry.group,
    setXp: b.setXp,
    exerciseXp: b.exerciseXp,
    workoutXp: b.workoutXp,
    cardioXp: b.cardioXp,
    prXp: b.prXp,
  }
}

// Logs the entries one after another, as the app will: each award joins
// 'today' before the next set. Returns every breakdown and the day's total.
function runDay(entries: DayEntry[], start: TodayAward[] = []) {
  const today: TodayAward[] = [...start]
  const out: XpBreakdown[] = []
  for (const entry of entries) {
    const b = xpForSet({
      exercise: { id: entry.id, group: entry.group, kind: entry.kind },
      values: vals(entry.values),
      today,
      previousBest: entry.previousBest ?? null,
      unverified: entry.unverified,
    })
    out.push(b)
    today.push(award(entry, b))
  }
  return { out, total: out.reduce((sum, b) => sum + b.total, 0), today }
}

// n sets of one synthetic exercise.
function sets(n: number, id: string, group: MuscleGroup, kind: ExerciseKind, values: Partial<SetValues>): DayEntry[] {
  return Array.from({ length: n }, () => ({ id, group, kind, values }))
}

const CHEST_SET: Partial<SetValues> = { weightKg: 60, reps: 8 }
const SMALL_SET: Partial<SetValues> = { weightKg: 20, reps: 12 }

function fakeRow(group: MuscleGroup, exerciseId: string, setXp: number, prXp = 0): TodayAward {
  return { source: 'training', exerciseId, group, setXp, exerciseXp: 0, workoutXp: 0, cardioXp: 0, prXp }
}

// ---- Synthetic backup (made-up values only; never a real file) ----

const T0 = 1_700_000_000_000 // a fixed synthetic time

function syntheticBackup(): BackupFile {
  return {
    format: 'the-system-backup',
    version: 5,
    exportedAt: T0,
    data: {
      profile: { id: 1, hunterName: 'TEST HUNTER', createdAt: T0, hunterXp: 40, physicalXp: 40 },
      health: { id: 1, state: 'normal', changedAt: T0 },
      body: { id: 1, heightCm: 180, weightKg: 80, updatedAt: T0 },
      plans: [{ day: 'chest', exerciseIds: [BENCH_ID], updatedAt: T0 }],
      sets: [
        { id: 1, exerciseId: BENCH_ID, loggedAt: T0, localDate: '2023-11-14', weightKg: 60, reps: 8,
          addedWeightKg: null, seconds: null, minutes: null, bodyweightKg: 80 },
        { id: 2, exerciseId: BENCH_ID, loggedAt: T0 + 60_000, localDate: '2023-11-14', weightKg: 65,
          reps: 8, addedWeightKg: null, seconds: null, minutes: null, bodyweightKg: 80,
          confirmedImplausible: true },
      ],
      xpAwards: [
        { id: 1, loggedAt: T0, localDate: '2023-11-14', source: 'training', setId: 1, exerciseId: BENCH_ID,
          group: 'chest', setXp: 10, exerciseXp: 5, workoutXp: 0, cardioXp: 0, prXp: 0, hunter: 15, physical: 15 },
        { id: 2, loggedAt: T0 + 60_000, localDate: '2023-11-14', source: 'training', setId: 2,
          exerciseId: BENCH_ID, group: 'chest', setXp: 10, exerciseXp: 0, workoutXp: 0, cardioXp: 0,
          prXp: 15, hunter: 25, physical: 25 },
      ],
    },
  }
}

// The synthetic backup as text, after one change to its parsed JSON.
type RawBackup = {
  version: number
  data: {
    profile: Record<string, unknown>
    sets: Record<string, unknown>[]
    xpAwards?: Record<string, unknown>[]
    questDays?: Record<string, unknown>[]
  }
}
function variant(change: (raw: RawBackup) => void): string {
  const raw = JSON.parse(backupToText(syntheticBackup())) as RawBackup
  change(raw)
  return JSON.stringify(raw)
}

// ---- The run ----

export function runEngineSelfCheck(): CheckReport {
  nextId = 1
  const results: CheckResult[] = []

  const add = (name: string, expected: string, actual: string, pass: boolean) => {
    results.push({ name, expected, actual, pass })
  }
  const num = (name: string, expected: number, actual: number | null | undefined, tol = TOLERANCE) => {
    add(name, fmt(expected), fmt(actual), near(actual, expected, tol))
  }
  const list = (name: string, expected: readonly number[], actual: readonly number[] | null | undefined, tol = TOLERANCE) => {
    const pass =
      !!actual && actual.length === expected.length && expected.every((v, i) => near(actual[i], v, tol))
    add(name, `[${expected.map(fmt).join(', ')}]`, actual ? `[${actual.map(fmt).join(', ')}]` : 'null', pass)
  }
  const text = (name: string, expected: string, actual: string) => {
    add(name, expected, actual, expected === actual)
  }

  // 1. Data integrity
  const expectedRows: Record<MainLift, number> = {
    bench: 19, squat: 19, deadlift: 19, ohp: 19, row: 21, pullup: 21,
  }
  for (const lift of MAIN_LIFTS) {
    const rows = STRENGTH_STANDARDS[lift].rows
    const ascending = rows.every((row, i) => i === 0 || row.bodyweightKg > rows[i - 1].bodyweightKg)
    const increasing = rows.every((row) => row.t.every((v, i) => i === 0 || v > row.t[i - 1]))
    text(
      `1. ${lift}: row count, ascending bodyweight, increasing thresholds`,
      `${expectedRows[lift]} rows, ascending, increasing`,
      `${rows.length} rows, ${ascending ? 'ascending' : 'NOT ascending'}, ${increasing ? 'increasing' : 'NOT increasing'}`,
    )
  }

  // 2. Pound conversion
  list('2. row at 81.6 kg (180 lb row)', [49, 68, 90, 116, 143], thresholdsAt('row', 81.6)?.t)
  num('2. row first bodyweight (110 lb)', 49.9, STRENGTH_STANDARDS.row.rows[0].bodyweightKg)
  num('2. row last bodyweight (310 lb)', 140.6, STRENGTH_STANDARDS.row.rows[20].bodyweightKg)
  num('2. pull-up first bodyweight (110 lb)', 49.9, STRENGTH_STANDARDS.pullup.rows[0].bodyweightKg)
  num('2. pull-up "<1" stored as 0.5', 0.5, STRENGTH_STANDARDS.pullup.rows[0].t[0])

  // 3. Epley with the cap
  num('3. epley 100 kg x 1 (a single is the 1RM)', 100, epley1RM(100, 1))
  num('3. epley 100 kg x 5', 116.6667, epley1RM(100, 5), 0.0001)
  num('3. epley 100 kg x 10', 133.3333, epley1RM(100, 10), 0.0001)
  num('3. epley 100 kg x 12', 140, epley1RM(100, 12))
  num('3. epley 100 kg x 20 (capped at 12 reps)', 140, epley1RM(100, 20))
  num('3. epley 60 kg x 8', 76, epley1RM(60, 8))
  text('3. epley 0 kg x 5', 'null', String(epley1RM(0, 5)))
  text('3. epley 100 kg x 0', 'null', String(epley1RM(100, 0)))
  text('3. epley NaN', 'null', String(epley1RM(Number.NaN, 5)))

  // 4. Exactly on a row
  list('4. bench at 80 kg', [56, 75, 98, 124, 151], thresholdsAt('bench', 80)?.t)

  // 5. Between rows
  list('5. bench at 82.5 kg', [58, 77.5, 101, 127, 154.5], thresholdsAt('bench', 82.5)?.t)
  list('5. bench at 77 kg', [53, 72, 94.4, 119.8, 146.8], thresholdsAt('bench', 77)?.t)

  // 6. Clamping
  const light = thresholdsAt('bench', 45)
  list('6. bench at 45 kg uses the 50 kg row', [27, 41, 58, 78, 101], light?.t)
  text('6. bench at 45 kg is marked', 'below', String(light?.clamped))
  const heavy = thresholdsAt('bench', 150)
  list('6. bench at 150 kg uses the 140 kg row', [104, 129, 158, 191, 225], heavy?.t)
  text('6. bench at 150 kg is marked', 'above', String(heavy?.clamped))
  text('6. bench at exactly 50 kg is not marked', 'null', String(thresholdsAt('bench', 50)?.clamped))

  // 7. Ratings at each threshold (bench, 80 kg)
  const b80 = thresholdsAt('bench', 80)
  if (b80) {
    const at = [56, 75, 98, 124, 151]
    at.forEach((kg, i) => num(`7. bench ${kg} kg at 80 kg bodyweight`, i + 1, strengthRating(kg, b80)))

    // 8. NATIONAL and MONARCH (game-design multiples)
    num('8. NATIONAL target at 80 kg (151 x 1.07)', 161.57, b80.national)
    num('8. MONARCH target at 80 kg (151 x 1.15)', 173.65, b80.monarch)
    num('8. rating at 161.57 kg', 6, strengthRating(161.57, b80))
    num('8. rating at 173.65 kg', 7, strengthRating(173.65, b80))
    num('8. rating at 200 kg (clamped)', 7, strengthRating(200, b80))

    // 9. Between and below
    num('9. rating at 86.5 kg', 2.5, strengthRating(86.5, b80))
    num('9. rating at 28 kg', 0.5, strengthRating(28, b80))
    num('9. rating at 0 kg', 0, strengthRating(0, b80))
  } else {
    add('7-9. bench thresholds at 80 kg', 'a table', 'null', false)
  }

  // 10. Rating to rank
  const rankCases: [number, string][] = [
    [0.99, 'E'], [1, 'D'], [2, 'C'], [3, 'B'], [4, 'A'], [5, 'S'], [6, 'NATIONAL'], [7, 'MONARCH'],
  ]
  for (const [rating, rank] of rankCases) {
    text(`10. rating ${rating} is rank`, rank, ratingToRank(rating))
  }

  // 11. Pull-ups use reps
  num('11. pull-ups: 10 reps at 81.6 kg', 2.5, ratingOf(bestLiftResult('pullup', [pullupSet(10, 81.6)])))
  num('11. pull-ups: 1 rep at 49.9 kg', 1.0909, ratingOf(bestLiftResult('pullup', [pullupSet(1, 49.9)])), 0.0001)
  const weightedOnly = bestLiftResult('pullup', [pullupSet(5, 80, 10)])
  text('11. pull-ups with added weight do not count', 'no-valid-set', weightedOnly.status)

  // 12. Missing bodyweight
  text(
    '12. bench sets without a bodyweight',
    'no-bodyweight',
    bestLiftResult('bench', [benchSet(60, 5, null), benchSet(70, 3, null)]).status,
  )

  // 13. Lift not logged
  text('13. no sets at all', 'not-logged', bestLiftResult('bench', []).status)
  text(
    '13. only other exercises logged',
    'not-logged',
    bestLiftResult('bench', [pullupSet(8, 80)]).status,
  )
  const noPull = physicalGate({
    bench: rated(3.2), ohp: rated(1.5), row: { status: 'not-logged' },
    pullup: { status: 'not-logged' }, squat: rated(2.8), deadlift: rated(2.5),
  })
  text('13. gate with no pull lift: unproven', 'pull', noPull.unproven.join(','))
  text('13. gate with no pull lift: rank', 'E', noPull.rank)

  // 14. The pillar gate
  const gate = physicalGate({
    bench: rated(3.2), ohp: rated(1.5), row: { status: 'not-logged' },
    pullup: rated(2.1), squat: rated(2.8), deadlift: { status: 'not-logged' },
  })
  text(
    '14. pillars (push / pull / legs)',
    '3.2 bench / 2.1 pullup / 2.8 squat',
    `${fmt(gate.pillars.push.rating)} ${gate.pillars.push.fromLift} / ${fmt(gate.pillars.pull.rating)} ${gate.pillars.pull.fromLift} / ${fmt(gate.pillars.legs.rating)} ${gate.pillars.legs.fromLift}`,
  )
  num('14. gate rating (lowest pillar)', 2.1, gate.rating)
  text('14. gate rank', 'C', gate.rank)

  // 15. Best ever, each set at its own bodyweight
  const older = benchSet(100, 1, 80) // 100 at 80 kg: 3 + 2/26
  const newer = benchSet(100, 1, 100) // 100 at 100 kg: 2 + 5/25
  num('15. 100 kg at 100 kg bodyweight alone', 2.2, ratingOf(bestLiftResult('bench', [newer])))
  const bestEver = bestLiftResult('bench', [older, newer])
  num('15. best ever: rating of the stronger (older) set', 3 + 2 / 26, ratingOf(bestEver))
  text(
    '15. best ever: which set',
    `set ${older.id} at 80 kg`,
    bestEver.status === 'rated' ? `set ${bestEver.setId} at ${bestEver.bodyweightKg} kg` : bestEver.status,
  )

  // 16+. Typo guard
  if (b80) {
    num('16. ceiling at 80 kg (MONARCH 173.65 x 1.25)', 217.0625, b80.monarch * 1.25)
    text('16. 217 kg at 80 kg', 'ok', checkPlausibility('bench', 217, b80, false))
    text('16. 218 kg at 80 kg', 'unverified', checkPlausibility('bench', 218, b80, false))
  }
  const typo = benchSet(300, 1, 80)
  const typoResult = bestLiftResult('bench', [typo])
  text(
    '17. 300 kg bench at 80 kg (typo) is not counted',
    `no-valid-set, 1 unverified (set ${typo.id})`,
    typoResult.status === 'not-logged'
      ? typoResult.status
      : `${typoResult.status}, ${typoResult.skipped.unverified} unverified (set ${typoResult.skipped.unverifiedSetIds.join(',')})`,
  )
  text(
    '18. the same 300 kg, confirmed, counts',
    'rated 7 (MONARCH)',
    describe(bestLiftResult('bench', [benchSet(300, 1, 80, true)])),
  )
  num('19. genuine 120 kg bench at 80 kg', 3 + 22 / 26, ratingOf(bestLiftResult('bench', [benchSet(120, 1, 80)])))
  const overLimit = bestLiftResult('bench', [benchSet(450, 1, 80, true)])
  text(
    '20. 450 kg bench, even confirmed, is over the absolute limit',
    'no-valid-set, 1 over limit',
    overLimit.status === 'not-logged' ? overLimit.status : `${overLimit.status}, ${overLimit.skipped.overLimit} over limit`,
  )
  const mixed = bestLiftResult('bench', [benchSet(300, 1, 80), benchSet(100, 1, 80)])
  text(
    '21. a typo next to a genuine set: the genuine set counts',
    `rated ${fmt(3 + 2 / 26)} (B), 1 unverified`,
    mixed.status === 'not-logged' ? mixed.status : `${describe(mixed)}, ${mixed.skipped.unverified} unverified`,
  )
  text(
    '22. 60 pull-ups at 81.6 kg (ceiling 28 x 1.15 x 1.25 = 40.25)',
    'no-valid-set',
    bestLiftResult('pullup', [pullupSet(60, 81.6)]).status,
  )

  // 23+. Estimated and personal (never part of the gate)
  text(
    '23. chest dip while its ratio is pending',
    'ratio-pending',
    estimatedRating('chest-dip', 'bodyweight', scoringFor('chest-dip'), []).status,
  )
  // SYNTHETIC TEST RATIO, not a real value: only checks the cap of 5.
  const fakeScoring: ExerciseScoring = {
    basis: 'estimated', relatedLift: 'bench', ratio: 1, bodyweightShare: 1, source: 'TEST ONLY',
  }
  const strongDip = makeSet('chest-dip', { reps: 1, addedWeightKg: 100, bodyweightKg: 80 })
  text(
    '24. estimated rating is capped at 5 (synthetic ratio)',
    'rated 5 (S), capped',
    (() => {
      const r = estimatedRating('chest-dip', 'bodyweight', fakeScoring, [strongDip])
      return r.status === 'rated' ? `${describe(r)}${r.capped ? ', capped' : ''}` : r.status
    })(),
  )
  num('25. personal: first = best', 1, personalProgressRating(100, 100))
  num('25. personal: +15 %', 2.5, personalProgressRating(100, 115))
  num('25. personal: +100 % (capped)', 3, personalProgressRating(100, 200))
  num('25. personal: invalid input', 0, personalProgressRating(0, 50))

  // 26+. Level curve: XP for level L = 7 x (L - 1)^2, max level 200
  num('26. XP for level 1', 0, xpRequiredForLevel(1))
  num('26. XP for level 2 (7 x 1)', 7, xpRequiredForLevel(2))
  num('26. XP for level 10 (7 x 81)', 567, xpRequiredForLevel(10))
  num('26. XP for level 200 (7 x 39,601)', 277207, xpRequiredForLevel(200))
  // Level 199 starts at 7 x 198^2 = 274,428; the step to 200 is 7 x 397 = 2,779.
  const almostMax = getLevelProgress(277206)
  text(
    '27. 277,206 XP (one short of 200)',
    'LV 199, 2778 / 2779',
    `LV ${almostMax.level}, ${almostMax.xpIntoLevel} / ${almostMax.xpForNext}`,
  )
  for (const xp of [277207, 1e9]) {
    const p = getLevelProgress(xp)
    text(
      `28. ${xp} XP is max level`,
      'LV 200, next null, bar 1',
      `LV ${p.level}, next ${p.xpForNext}, bar ${p.fraction}`,
    )
  }
  for (const xp of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
    text(`29. ${xp} XP is level 1`, 'LV 1', `LV ${getLevelProgress(xp).level}`)
  }
  text('30. 6 XP / 7 XP', 'LV 1 / LV 2', `LV ${getLevelProgress(6).level} / LV ${getLevelProgress(7).level}`)
  text('30. 566 XP / 567 XP', 'LV 9 / LV 10', `LV ${getLevelProgress(566).level} / LV ${getLevelProgress(567).level}`)

  // 31. Level to rank
  const levelCases: [number, string][] = [
    [9, 'E'], [10, 'D'], [29, 'D'], [30, 'C'], [59, 'C'], [60, 'B'], [99, 'B'], [100, 'A'],
    [139, 'A'], [140, 'S'], [169, 'S'], [170, 'NATIONAL'], [194, 'NATIONAL'], [195, 'MONARCH'],
    [200, 'MONARCH'],
  ]
  for (const [level, rank] of levelCases) {
    text(`31. level ${level} is rank`, rank, levelToRank(level))
  }
  text(
    '32. the level table covers the whole ladder in order, from level 1',
    `${RANK_LADDER.join(' ')} from 1, ascending`,
    `${LEVEL_RANKS.map((s) => s.rank).join(' ')} from ${LEVEL_RANKS[0].minLevel}, ${
      LEVEL_RANKS.every((s, i) => i === 0 || s.minLevel > LEVEL_RANKS[i - 1].minLevel) ? 'ascending' : 'NOT ascending'
    }`,
  )

  // 33. Combined rank = the lowest of level rank, strength gate, trial ceiling
  text('33. level C (30), gate B, ceiling E', 'E', hunterRank({ level: 30, gateRank: 'B', trialCeiling: 'E' }))
  text('33. level C (30), gate B, ceiling MONARCH', 'C', hunterRank({ level: 30, gateRank: 'B', trialCeiling: 'MONARCH' }))
  text('33. level B (60), gate A, ceiling MONARCH', 'B', hunterRank({ level: 60, gateRank: 'A', trialCeiling: 'MONARCH' }))
  const heldByTrial = rankRequirements({ level: 30, gateRank: 'B', trialCeiling: 'E' })
  text(
    '34. requirements: level C, gate B, ceiling E',
    'level C, strength B, trial E: rank E held by trial',
    `level ${heldByTrial.levelRank}, strength ${heldByTrial.gateRank}, trial ${heldByTrial.trialCeiling}: rank ${heldByTrial.rank} held by ${heldByTrial.heldBy.join('+')}`,
  )
  const heldByStrength = rankRequirements({ level: 10, gateRank: 'E', trialCeiling: 'MONARCH' })
  text(
    '34. requirements: level D, gate E, ceiling MONARCH',
    'rank E held by strength',
    `rank ${heldByStrength.rank} held by ${heldByStrength.heldBy.join('+')}`,
  )

  // 35+. XP rules (synthetic days; nothing is stored)
  const parts = (b: XpBreakdown) =>
    `set ${b.setXp} ex ${b.exerciseXp} wo ${b.workoutXp} cardio ${b.cardioXp} pr ${b.prXp} = ${b.total}`

  const chest16 = runDay(sets(16, 'chest-a', 'chest', 'weighted', CHEST_SET))
  text('35. 1st chest set of the day (10 + 5 exercise bonus)', 'set 10 ex 5 wo 0 cardio 0 pr 0 = 15', parts(chest16.out[0]))
  text('35. 4th set adds the workout bonus', 'set 10 ex 0 wo 15 cardio 0 pr 0 = 25', parts(chest16.out[3]))
  text('35. 7th chest set (50 %)', 'set 5 ex 0 wo 0 cardio 0 pr 0 = 5', parts(chest16.out[6]))
  text('35. 8th set adds the second workout bonus', 'set 5 ex 0 wo 15 cardio 0 pr 0 = 20', parts(chest16.out[7]))
  text('35. 11th chest set (20 %)', 'set 2 ex 0 wo 0 cardio 0 pr 0 = 2', parts(chest16.out[10]))
  text('35. 16th chest set (0)', 'set 0 ex 0 wo 0 cardio 0 pr 0 = 0', parts(chest16.out[15]))

  const forearms = runDay(sets(2, 'forearm-a', 'forearms', 'weighted', SMALL_SET))
  text('36. forearm set: 5 (2nd set, no exercise bonus)', 'set 5 ex 0 wo 0 cardio 0 pr 0 = 5', parts(forearms.out[1]))

  const cardio = runDay(sets(2, 'cardio-a', 'cardio', 'cardio', { minutes: 30 }))
  num('37. cardio 30 minutes', 30, cardio.out[0].total)
  num('37. a second 30 minutes the same day (45-minute cap)', 15, cardio.out[1].total)

  const pr = runDay([
    { id: 'chest-a', group: 'chest', kind: 'weighted', values: { weightKg: 100, reps: 5 }, previousBest: 110 },
  ])
  text('38. a record (116.67 beats 110) adds +15', 'set 10 ex 5 wo 0 cardio 0 pr 15 = 30', parts(pr.out[0]))
  const fourthPr = runDay(
    [{ id: 'chest-d', group: 'chest', kind: 'weighted', values: { weightKg: 100, reps: 5 }, previousBest: 110 }],
    [fakeRow('legs', 'x1', 10, 15), fakeRow('legs', 'x2', 10, 15), fakeRow('legs', 'x3', 10, 15)],
  )
  num('38. the 4th record of the day adds 0', 0, fourthPr.out[0].prXp)
  const firstEver = runDay([
    { id: 'chest-a', group: 'chest', kind: 'weighted', values: { weightKg: 100, reps: 5 }, previousBest: null },
  ])
  num('38. the first-ever set is the baseline, not a record', 0, firstEver.out[0].prXp)
  const unverified = runDay([
    { id: 'chest-a', group: 'chest', kind: 'weighted', values: { weightKg: 300, reps: 1 }, previousBest: 100, unverified: true },
  ])
  text('38. an unverified set: set XP yes, record bonus no', 'set 10 ex 5 wo 0 cardio 0 pr 0 = 15', parts(unverified.out[0]))

  const capped = runDay(sets(2, 'chest-a', 'chest', 'weighted', CHEST_SET), [fakeRow('back', 'x', 295)])
  num('39. daily cap: 295 already, a 15-XP set gives 5', 5, capped.out[0].total)
  num('39. daily cap: at 300, the next set gives 0', 0, capped.out[1].total)

  const deleted = runDay(
    [{ id: 'chest-a', group: 'chest', kind: 'weighted', values: CHEST_SET }],
    Array.from({ length: 6 }, () => fakeRow('chest', 'chest-a', 10)), // 6 sets since deleted
  )
  text(
    '40. 6 awards for deleted sets still count: next set is the 7th',
    'set 5 ex 0 wo 0 cardio 0 pr 0 = 5',
    parts(deleted.out[0]),
  )

  // 41. Whole numbers >= 0 over a long mixed day (cap reached on the way)
  const mixed41: DayEntry[] = []
  for (let i = 0; i < 12; i++) {
    mixed41.push({ id: `chest-${i % 5}`, group: 'chest', kind: 'weighted', values: { weightKg: 40 + i * 2.5, reps: 3 + (i % 9) }, previousBest: i % 3 === 0 ? 50 : null })
    mixed41.push({ id: `abs-${i % 3}`, group: 'abs', kind: 'timed', values: { seconds: 20 + i * 7 } })
    mixed41.push({ id: 'pull', group: 'back', kind: 'bodyweight', values: { reps: 1 + i, addedWeightKg: i % 2 ? 2.5 : null }, previousBest: 4 })
    mixed41.push({ id: 'run', group: 'cardio', kind: 'cardio', values: { minutes: 7 + i } })
  }
  const mixedDay = runDay(mixed41)
  const allWhole = mixedDay.out.every((b) =>
    [b.setXp, b.exerciseXp, b.workoutXp, b.cardioXp, b.prXp, b.total].every((v) => Number.isInteger(v) && v >= 0),
  )
  text('41. 48 mixed sets: every part a whole number >= 0', 'all whole >= 0', allWhole ? 'all whole >= 0' : 'NOT all whole >= 0')
  num('41. 48 mixed sets: the day stops at the cap', 300, mixedDay.total)

  // 42. Invalid input gives zeros, never throws
  const zeroLine = 'set 0 ex 0 wo 0 cardio 0 pr 0 = 0'
  const safe = (input: unknown): string => {
    try {
      return parts(xpForSet(input as XpInput))
    } catch {
      return 'THREW'
    }
  }
  const chestEx = { id: 'chest-a', group: 'chest' as MuscleGroup, kind: 'weighted' as ExerciseKind }
  text('42. weight NaN', zeroLine, safe({ exercise: chestEx, values: vals({ weightKg: Number.NaN, reps: 5 }), today: [], previousBest: null }))
  text('42. reps -1', zeroLine, safe({ exercise: chestEx, values: vals({ weightKg: 50, reps: -1 }), today: [], previousBest: null }))
  text('42. cardio without minutes', zeroLine, safe({ exercise: { id: 'run', group: 'cardio', kind: 'cardio' }, values: vals({}), today: [], previousBest: null }))
  text('42. unknown muscle group', zeroLine, safe({ exercise: { id: 'x', group: 'tail', kind: 'weighted' }, values: vals({ weightKg: 50, reps: 5 }), today: [], previousBest: null }))
  text('42. no input at all', zeroLine, safe(undefined))
  text(
    '42. broken rows in today are read as 0',
    'set 10 ex 5 wo 0 cardio 0 pr 0 = 15',
    safe({ exercise: chestEx, values: vals(CHEST_SET), today: [{ source: 'training', exerciseId: null, group: null, setXp: Number.NaN, exerciseXp: -4, workoutXp: 0, cardioXp: 0, prXp: 0 }], previousBest: null }),
  )

  // 43. Record measures
  const score = (kind: ExerciseKind, v: Partial<SetValues>) => {
    const s = prScore(kind, vals(v))
    return s === null ? 'null' : `${s.key} ${fmt(s.value)}`
  }
  text('43. weighted 100 x 5', 'epley 116.6667', score('weighted', { weightKg: 100, reps: 5 }))
  text('43. bodyweight 12 reps', 'reps 12', score('bodyweight', { reps: 12 }))
  text('43. bodyweight +10 kg x 5', 'added 11.6667', score('bodyweight', { reps: 5, addedWeightKg: 10 }))
  text('43. timed 60 s', 'seconds 60', score('timed', { seconds: 60 }))
  text('43. cardio has no record', 'null', score('cardio', { minutes: 30 }))
  text(
    '43. previous best compares the same measure only',
    '14',
    String(previousBestFor('bodyweight', vals({ reps: 9 }), [vals({ reps: 10 }), vals({ reps: 5, addedWeightKg: 20 }), vals({ reps: 14 })])),
  )

  // 44. Worked example: 16 chest sets (4 exercises x 4), 6 forearm (2 x 3),
  // 6 abs (2 x 3), 30 min cardio, 8 different exercises, 1 record.
  // By hand: chest 60+20+10+0 = 90, forearms 30, abs 30, cardio 30,
  // exercise bonuses 8 x 5 = 40, workout 15 + 15 = 30, record 15. Total 265.
  const worked = runDay([
    { id: 'chest-a', group: 'chest', kind: 'weighted', values: { weightKg: 100, reps: 5 }, previousBest: 110 },
    ...sets(3, 'chest-a', 'chest', 'weighted', CHEST_SET),
    ...sets(4, 'chest-b', 'chest', 'weighted', CHEST_SET),
    ...sets(4, 'chest-c', 'chest', 'weighted', CHEST_SET),
    ...sets(4, 'chest-d', 'chest', 'weighted', CHEST_SET),
    ...sets(3, 'forearm-a', 'forearms', 'weighted', SMALL_SET),
    ...sets(3, 'forearm-b', 'forearms', 'weighted', SMALL_SET),
    ...sets(3, 'abs-a', 'abs', 'weighted', SMALL_SET),
    ...sets(3, 'abs-b', 'abs', 'weighted', SMALL_SET),
    { id: 'cardio-a', group: 'cardio', kind: 'cardio', values: { minutes: 30 } },
  ])
  num('44. worked example (plan estimate 265)', 265, worked.total)

  // 45. Typical session: 5 exercises, 15 sets (3 chest x 3, 1 forearm x 3,
  // 1 abs x 3), 30 min cardio, no record.
  // By hand: chest 60 + 3 x 5 = 75, forearms 15, abs 15, cardio 30,
  // exercise bonuses 5 x 5 = 25, workout 30. Total 190.
  const typical = runDay([
    ...sets(3, 'chest-a', 'chest', 'weighted', CHEST_SET),
    ...sets(3, 'chest-b', 'chest', 'weighted', CHEST_SET),
    ...sets(3, 'chest-c', 'chest', 'weighted', CHEST_SET),
    ...sets(3, 'forearm-a', 'forearms', 'weighted', SMALL_SET),
    ...sets(3, 'abs-a', 'abs', 'weighted', SMALL_SET),
    { id: 'cardio-a', group: 'cardio', kind: 'cardio', values: { minutes: 30 } },
  ])
  num('45. typical 5-exercise, 15-set session + 30 min cardio', 190, typical.total)

  // 46. Typo guard for one set (plausibilityForSet)
  const guard = (
    exerciseId: string,
    v: Partial<SetValues>,
    bodyweightKg: number | null,
    confirmed?: boolean,
  ) => plausibilityForSet({ exerciseId, ...vals(v), bodyweightKg, confirmedImplausible: confirmed })
  text('46. bench 300 x 1 at 80 kg', 'unverified', guard(BENCH_ID, { weightKg: 300, reps: 1 }, 80))
  text('46. bench 300 x 1 at 80 kg, confirmed', 'ok', guard(BENCH_ID, { weightKg: 300, reps: 1 }, 80, true))
  text('46. bench 300 x 1, no bodyweight (absolute limit only)', 'ok', guard(BENCH_ID, { weightKg: 300, reps: 1 }, null))
  text('46. bench 450 x 1, no bodyweight', 'over-limit', guard(BENCH_ID, { weightKg: 450, reps: 1 }, null))
  text('46. a 300 kg curl (not a main lift)', 'ok', guard('machine-curl', { weightKg: 300, reps: 1 }, 80))
  text('46. 60 pull-ups at 81.6 kg', 'unverified', guard(PULLUP_ID, { reps: 60 }, 81.6))
  text('46. a pull-up with added weight', 'ok', guard(PULLUP_ID, { reps: 5, addedWeightKg: 10 }, 80))

  // 47. XP for a new set (awardForNewSet), with the typo guard connected
  const benchEx = { id: BENCH_ID, group: 'chest' as MuscleGroup, kind: 'weighted' as ExerciseKind }
  const earlierBench = (weightKg: number, reps: number, bodyweightKg: number | null): EarlierSet => ({
    exerciseId: BENCH_ID,
    ...vals({ weightKg, reps }),
    bodyweightKg,
  })
  const awardLine = (p: ReturnType<typeof awardForNewSet>) =>
    `${parts(p.breakdown)}, unverified ${p.unverified}, hunter ${p.hunter}, physical ${p.physical}`

  text(
    '47. 300 x 1 typo at 80 kg after a 60 x 8: set XP yes, record no',
    'set 10 ex 5 wo 0 cardio 0 pr 0 = 15, unverified true, hunter 15, physical 15',
    awardLine(awardForNewSet({
      exercise: benchEx, values: vals({ weightKg: 300, reps: 1 }), bodyweightKg: 80,
      earlier: [earlierBench(60, 8, 80)], today: [],
    })),
  )
  text(
    '47. a real 65 x 8 after that typo still earns the record (typo ignored as the bar)',
    'set 10 ex 5 wo 0 cardio 0 pr 15 = 30, unverified false, hunter 30, physical 30',
    awardLine(awardForNewSet({
      exercise: benchEx, values: vals({ weightKg: 65, reps: 8 }), bodyweightKg: 80,
      earlier: [earlierBench(60, 8, 80), earlierBench(300, 1, 80)], today: [],
    })),
  )
  text(
    '47. first-ever set: no record',
    'set 10 ex 5 wo 0 cardio 0 pr 0 = 15, unverified false, hunter 15, physical 15',
    awardLine(awardForNewSet({
      exercise: benchEx, values: vals({ weightKg: 60, reps: 8 }), bodyweightKg: 80,
      earlier: [], today: [],
    })),
  )
  text(
    '47. 300 x 1 with NO bodyweight: absolute limit only, so it counts as a record',
    'set 10 ex 5 wo 0 cardio 0 pr 15 = 30, unverified false, hunter 30, physical 30',
    awardLine(awardForNewSet({
      exercise: benchEx, values: vals({ weightKg: 300, reps: 1 }), bodyweightKg: null,
      earlier: [earlierBench(60, 8, null)], today: [],
    })),
  )
  text(
    '47. 450 x 1 with NO bodyweight: over the absolute limit, no record',
    'set 10 ex 5 wo 0 cardio 0 pr 0 = 15, unverified true, hunter 15, physical 15',
    awardLine(awardForNewSet({
      exercise: benchEx, values: vals({ weightKg: 450, reps: 1 }), bodyweightKg: null,
      earlier: [earlierBench(60, 8, null)], today: [],
    })),
  )

  // 48+. Backup format version 5 (synthetic text only; nothing is read or written)
  const original = syntheticBackup()
  const originalText = backupToText(original)
  const roundTrip = parseBackup(originalText)
  text(
    '48. round trip: valid v5 text parses back to identical data',
    'ok, identical, 0 warnings',
    roundTrip.ok
      ? `ok, ${JSON.stringify(roundTrip.backup) === JSON.stringify(original) ? 'identical' : 'DIFFERENT'}, ${roundTrip.warnings.length} warnings`
      : `rejected: ${roundTrip.error}`,
  )
  num(
    '48. compact format: one line per set and per award (2 + 2)',
    4,
    // Complete one-line records only (the plan entry also opens at this indent,
    // but over several lines, and has no "loggedAt").
    originalText.split('\n').filter((line) => line.startsWith('      {') && line.includes('"loggedAt"')).length,
  )

  const accepts = (name: string, input: string, expected: string, describeOk: (b: BackupFile, w: string[]) => string) => {
    const r = parseBackup(input)
    text(name, expected, r.ok ? describeOk(r.backup, r.warnings) : `rejected: ${r.error}`)
  }
  const rejects = (name: string, input: string, mustContain: string) => {
    const r = parseBackup(input)
    add(
      name,
      `rejected: ...${mustContain}...`,
      r.ok ? 'ACCEPTED' : `rejected: ${r.error}`,
      !r.ok && r.error.includes(mustContain),
    )
  }
  const awardsState = (b: BackupFile) =>
    b.data.xpAwards === undefined ? 'awards untouched' : `${b.data.xpAwards.length} awards`

  accepts(
    '49. a v4 file: accepted, awards left untouched',
    variant((raw) => { raw.version = 4; delete raw.data.xpAwards }),
    'ok, awards untouched',
    (b) => `ok, ${awardsState(b)}`,
  )
  accepts(
    '49. a v4 file that happens to contain xpAwards: the field is ignored',
    variant((raw) => { raw.version = 4 }),
    'ok, awards untouched',
    (b) => `ok, ${awardsState(b)}`,
  )
  accepts(
    '49. a v4 set with confirmedImplausible "yes": ignored, as before',
    variant((raw) => { raw.version = 4; delete raw.data.xpAwards; raw.data.sets[0].confirmedImplausible = 'yes' }),
    'ok, flag absent',
    (b) => `ok, flag ${b.data.sets?.[0].confirmedImplausible === undefined ? 'absent' : 'PRESENT'}`,
  )
  rejects('50. a v5 file without xpAwards', variant((raw) => { delete raw.data.xpAwards }), 'XP awards are missing')
  rejects(
    '50. a duplicate award id',
    variant((raw) => { if (raw.data.xpAwards) raw.data.xpAwards[1].id = 1 }),
    'used twice',
  )
  rejects(
    '50. a negative XP part (-5)',
    variant((raw) => { if (raw.data.xpAwards) raw.data.xpAwards[0].setXp = -5 }),
    'setXp must be a whole number',
  )
  rejects(
    '50. a fractional XP part (2.5)',
    variant((raw) => { if (raw.data.xpAwards) raw.data.xpAwards[0].setXp = 2.5 }),
    'setXp must be a whole number',
  )
  rejects(
    '50. a part over the cap (400)',
    variant((raw) => { if (raw.data.xpAwards) raw.data.xpAwards[0].setXp = 400 }),
    'setXp must be a whole number',
  )
  rejects(
    '50. one award adding up to 301',
    variant((raw) => {
      if (raw.data.xpAwards) Object.assign(raw.data.xpAwards[0], { setXp: 150, exerciseXp: 151, hunter: 301, physical: 301 })
    }),
    'above the daily limit',
  )
  rejects(
    '50. one day adding up to 301 (150 + 151)',
    variant((raw) => {
      if (raw.data.xpAwards) {
        Object.assign(raw.data.xpAwards[0], { setXp: 150, exerciseXp: 0, hunter: 150, physical: 150 })
        Object.assign(raw.data.xpAwards[1], { setXp: 136, exerciseXp: 0, prXp: 15, hunter: 151, physical: 151 })
      }
    }),
    'add up to more than the daily limit',
  )
  rejects(
    '50. hunter does not match the parts',
    variant((raw) => { if (raw.data.xpAwards) raw.data.xpAwards[0].hunter = 16 }),
    'do not match its parts',
  )
  accepts(
    '51. profile totals LOWER than the award history: accepted with a warning',
    variant((raw) => { raw.data.profile.hunterXp = 10 }),
    'ok, 1 warning',
    (_b, w) => `ok, ${w.length} warning${w.length === 1 ? '' : 's'}`,
  )
  rejects('52. setXp as text "10"', variant((raw) => { if (raw.data.xpAwards) raw.data.xpAwards[0].setXp = '10' }), 'setXp must be a whole number')
  rejects('52. group "tail"', variant((raw) => { if (raw.data.xpAwards) raw.data.xpAwards[0].group = 'tail' }), 'muscle group is not known')
  rejects('52. source "quest"', variant((raw) => { if (raw.data.xpAwards) raw.data.xpAwards[0].source = 'quest' }), 'source is not known')
  rejects('52. date 2026-02-30', variant((raw) => { if (raw.data.xpAwards) raw.data.xpAwards[0].localDate = '2026-02-30' }), 'date is not valid')
  rejects('52. loggedAt 0', variant((raw) => { if (raw.data.xpAwards) raw.data.xpAwards[0].loggedAt = 0 }), 'time is not valid')
  accepts(
    '53. a v5 set with confirmedImplausible true is kept',
    originalText,
    'ok, flag true',
    (b) => `ok, flag ${String(b.data.sets?.[1].confirmedImplausible)}`,
  )
  rejects(
    '53. a v5 set with confirmedImplausible "yes"',
    variant((raw) => { raw.data.sets[0].confirmedImplausible = 'yes' }),
    'confirmation flag is not valid',
  )
  rejects('54. a truncated file', originalText.slice(0, Math.floor(originalText.length / 2)), 'File is not a valid backup')
  // Always one version above the current format (a file from a newer app).
  rejects(
    `54. version ${BACKUP_VERSION + 1}`,
    variant((raw) => { raw.version = BACKUP_VERSION + 1 }),
    'newer version',
  )
  text(
    '55. HIGHEST_DAILY_CAP_EVER is at least the current daily cap',
    'yes',
    HIGHEST_DAILY_CAP_EVER >= XP_RULES.dailyCap ? 'yes' : 'NO',
  )

  // 56+. Strength summary for STATUS (summarizeStrength). Synthetic sets only:
  // 80 kg bodyweight (81.6 kg for pull-ups, the 180 lb row), synthetic times.
  const SQUAT_ID = STRENGTH_STANDARDS.squat.exerciseId
  const DAY_MS = 86_400_000
  const sumSet = (
    exerciseId: string,
    loggedAt: number,
    fields: Partial<SetValues> & { bodyweightKg?: number | null } = {},
  ): SummarySet => ({
    ...makeSet(exerciseId, {}),
    loggedAt,
    seconds: null,
    minutes: null,
    ...fields,
  })
  const pillarText = (g: GateResult) =>
    (['push', 'pull', 'legs'] as const)
      .map((p) => `${p} ${fmt(g.pillars[p].rating)} (${g.pillars[p].fromLift ?? 'none'})`)
      .join(', ')
  const personalText = (line: OtherExerciseLine | undefined) => {
    if (!line) {
      return 'missing'
    }
    if (line.basis !== 'personal') {
      return line.basis
    }
    return `personal ${fmt(line.rating)}, ${line.atCap ? 'at cap' : 'not at cap'}${line.ratioPending ? ', ratio pending' : ''}`
  }

  const empty = summarizeStrength([])
  const notLogged = MAIN_LIFTS.filter((l) => empty.lifts[l].status === 'not-logged').length
  text(
    '56. no sets: every lift not logged, gate E, all pillars unproven',
    'not-logged x6, gate 0 (E), unproven push,pull,legs, others 0',
    `not-logged x${notLogged}, gate ${fmt(empty.gate.rating)} (${empty.gate.rank}), unproven ${empty.gate.unproven.join(',')}, others ${empty.others.length}`,
  )

  const noBw = summarizeStrength([sumSet(BENCH_ID, T0, { weightKg: 100, reps: 1, bodyweightKg: null })])
  const noBwBench = noBw.lifts.bench
  text(
    '57. bench 100 x 1 without a bodyweight: not rated, gate E',
    'no-bodyweight, 1 without bodyweight, gate E',
    `${noBwBench.status}, ${noBwBench.status === 'not-logged' ? '-' : noBwBench.skipped.noBodyweight} without bodyweight, gate ${noBw.gate.rank}`,
  )

  const typo58 = sumSet(BENCH_ID, T0, { weightKg: 300, reps: 1, bodyweightKg: 80 })
  const typoSummary = summarizeStrength([typo58])
  const typoBench = typoSummary.lifts.bench
  text(
    '58. bench 300 x 1 at 80 kg: NOT COUNTED (unverified), push unproven',
    `no-valid-set, 1 unverified (set ${typo58.id}), push unproven yes`,
    `${typoBench.status}, ${typoBench.status === 'not-logged' ? '-' : `${typoBench.skipped.unverified} unverified (set ${typoBench.skipped.unverifiedSetIds.join(',')})`}, push unproven ${typoSummary.gate.unproven.includes('push') ? 'yes' : 'no'}`,
  )

  const older59 = sumSet(BENCH_ID, T0, { weightKg: 98, reps: 1, bodyweightKg: 80 })
  const newer59 = sumSet(BENCH_ID, T0 + DAY_MS, { weightKg: 75, reps: 1, bodyweightKg: 80 })
  const bestEver59 = summarizeStrength([older59, newer59]).lifts.bench
  text(
    '59. bench 98 x 1 then a weaker 75 x 1: the best ever counts',
    `rated 3 (B) from set ${older59.id}`,
    bestEver59.status === 'rated'
      ? `rated ${fmt(bestEver59.rating)} (${bestEver59.rank}) from set ${bestEver59.setId}`
      : bestEver59.status,
  )

  const bench60 = sumSet(BENCH_ID, T0, { weightKg: 98, reps: 1, bodyweightKg: 80 })
  const pull60 = sumSet(PULLUP_ID, T0, { reps: 10, bodyweightKg: 81.6 })
  const squat60 = sumSet(SQUAT_ID, T0, { weightKg: 101, reps: 1, bodyweightKg: 80 })
  const three = summarizeStrength([bench60, pull60, squat60]).gate
  text(
    '60. bench 98 x 1, pull-up 10 reps at 81.6 kg, squat 101 x 1: gate = lowest pillar',
    'push 3 (bench), pull 2.5 (pullup), legs 2 (squat), gate 2 (C), unproven none',
    `${pillarText(three)}, gate ${fmt(three.rating)} (${three.rank}), unproven ${three.unproven.join(',') || 'none'}`,
  )

  const two = summarizeStrength([bench60, pull60]).gate
  text(
    '61. the same without the squat: legs unproven holds the gate at E',
    'legs unproven, gate 0 (E)',
    `${two.unproven.join(',')} unproven, gate ${fmt(two.rating)} (${two.rank})`,
  )

  const injected = (id: string): ExerciseScoring =>
    id === 'dumbbell-bench-press'
      ? { basis: 'estimated', relatedLift: 'bench', ratio: 1, bodyweightShare: null, source: 'SYNTHETIC TEST' }
      : scoringFor(id)
  const est = summarizeStrength(
    [sumSet('dumbbell-bench-press', T0, { weightKg: 200, reps: 1, bodyweightKg: 80 })],
    injected,
  ).others[0]
  text(
    '62. estimated (injected ratio 1), 200 x 1 at 80 kg: raw 7, capped at 5',
    'estimated, rated 5 (S), capped',
    est?.basis === 'estimated' && est.result.status === 'rated'
      ? `estimated, rated ${fmt(est.result.rating)} (${est.result.rank}), ${est.result.capped ? 'capped' : 'not capped'}`
      : est
        ? `${est.basis}${est.basis === 'estimated' ? ' ' + est.result.status : ''}`
        : 'missing',
  )

  const dumbbellCurls = [
    sumSet('dumbbell-curl', T0, { weightKg: 20, reps: 1 }),
    sumSet('dumbbell-curl', T0 + DAY_MS, { weightKg: 22, reps: 1 }),
  ]
  text(
    '63. dumbbell curl 20 x 1 then 22 x 1: personal 1 + (1.1 - 1) / 0.1',
    'personal 2, not at cap',
    personalText(summarizeStrength(dumbbellCurls).others[0]),
  )

  const barbellCurls = [
    sumSet('barbell-curl', T0, { weightKg: 20, reps: 1 }),
    sumSet('barbell-curl', T0 + DAY_MS, { weightKg: 30, reps: 1 }),
  ]
  text(
    '64. barbell curl 20 x 1 then 30 x 1: raw 6, personal cap 3',
    'personal 3, at cap',
    personalText(summarizeStrength(barbellCurls).others[0]),
  )

  const dips = [
    sumSet('chest-dip', T0, { reps: 10 }),
    sumSet('chest-dip', T0 + DAY_MS, { reps: 11 }),
  ]
  text(
    '65. chest dips 10 then 11 reps (real scoring, ratio null): personal, ratio pending',
    'personal 2, not at cap, ratio pending',
    personalText(summarizeStrength(dips).others[0]),
  )

  const mixed66 = summarizeStrength([
    ...dumbbellCurls,
    ...barbellCurls,
    ...dips,
    sumSet('treadmill-run', T0, { minutes: 30 }),
    sumSet('no-such-exercise', T0, { weightKg: 50, reps: 5 }),
  ])
  text(
    '66. other exercises: sorted by name, cardio and unknown ids left out',
    'Barbell Curl, Chest Dip, Dumbbell Curl',
    mixed66.others.map((line) => line.name).join(', '),
  )

  text(
    '67. formatRating rounds down to one decimal (noise-safe)',
    '2.9, 3.0, 0.0',
    [formatRating(2.97), formatRating(1 + (1.2 - 1) / 0.1), formatRating(0)].join(', '),
  )

  // ---- Hunter stats (src/engine/stats.ts). Expected values worked out by
  // hand from the formulas: floor(clamp(f) x 100), square roots below. ----

  // 68. STR = average pillar rating / 7. (2.5 + 1 + 0) / 3 / 7 = 0.16667.
  num('68. STR pillars 2.5 / 1 / 0', 16, strengthStat({ push: 2.5, pull: 1, legs: 0 }))
  num('68. STR pillars 3.5 / 3.5 / 3.5', 50, strengthStat({ push: 3.5, pull: 3.5, legs: 3.5 }))
  num('68. STR pillars 7 / 7 / 7', 100, strengthStat({ push: 7, pull: 7, legs: 7 }))
  num('68. STR with no summary', 0, strengthStat(null))
  num('68. STR pillars 9 / 9 / 9 (clamped to 7)', 100, strengthStat({ push: 9, pull: 9, legs: 9 }))

  // 69. END = sqrt(min(minutes, 6000) / 6000): sqrt(0.01) = 0.1, sqrt(0.1) = 0.31623, sqrt(0.25) = 0.5.
  list(
    '69. END minutes 0 / 60 / 600 / 1500 / 6000 / 12000',
    [0, 10, 31, 50, 100, 100],
    [0, 60, 600, 1500, 6000, 12000].map(enduranceStat),
  )
  list('69. END minutes -5 and NaN', [0, 0], [-5, NaN].map(enduranceStat))

  // 70. DIS = sqrt(min(days, 730) / 730): sqrt(7/730) = 0.09792, sqrt(30/730) = 0.20272, sqrt(183/730) = 0.50068.
  list(
    '70. DIS days 0 / 7 / 30 / 183 / 730 / 1000',
    [0, 9, 20, 50, 100, 100],
    [0, 7, 30, 183, 730, 1000].map(disciplineStat),
  )

  // 71. Cardio minutes: only positive numbers count (30 + 45).
  num(
    '71. sumCardioMinutes: 30, null, 45, missing, -3, NaN',
    75,
    sumCardioMinutes([{ minutes: 30 }, { minutes: null }, { minutes: 45 }, {}, { minutes: -3 }, { minutes: NaN }]),
  )

  // 72 to 74. Full stats: pillars 2.5 / 1 / 0, 600 cardio minutes, 30 days.
  const stats72 = computeStats({ pillars: { push: 2.5, pull: 1, legs: 0 }, cardioMinutes: 600, trainingDays: 30 })
  list(
    '72. computeStats values STR, END, DIS, VIT, FOC, WIS',
    [16, 31, 20, 0, 0, 0],
    stats72.map((stat) => stat.value),
  )
  text(
    '73. locked stats',
    'vit,foc,wis',
    stats72.filter((stat) => stat.locked).map((stat) => stat.id).join(','),
  )
  text(
    '74. statsLabel',
    'Stats: Strength 16 of 100, Endurance 31 of 100, Discipline 20 of 100; Vitality locked, Focus locked, Wisdom locked',
    statsLabel(stats72),
  )

  // 75. STAT_INFO is complete for every stat in STAT_ORDER.
  text(
    '75. STAT_INFO complete (short, name, explain, locked flag)',
    'str,end,dis,vit,foc,wis',
    STAT_ORDER.filter(({ id }) => {
      const info = STAT_INFO[id]
      return (
        info.short.length > 0 &&
        info.name.length > 0 &&
        info.explain.length > 0 &&
        typeof info.locked === 'boolean'
      )
    })
      .map(({ id }) => id)
      .join(','),
  )

  // 76. The locked list comes from STAT_INFO, and isLockedStat agrees for every id.
  text(
    '76. STAT_INFO locked ids',
    'vit,foc,wis',
    STAT_ORDER.filter(({ id }) => STAT_INFO[id].locked).map(({ id }) => id).join(','),
  )
  text(
    '76. isLockedStat agrees with STAT_INFO',
    'true',
    String(STAT_ORDER.every(({ id }) => isLockedStat(id) === STAT_INFO[id].locked)),
  )

  // 77 and 78. List value text and the closed-section summary (case 72's stats).
  text(
    '77. statValueText',
    '16/100, 31/100, 20/100, LOCKED, LOCKED, LOCKED',
    stats72.map(statValueText).join(', '),
  )
  text('78. statsSummary', 'STR 16 · END 31 · DIS 20', statsSummary(stats72))

  // 79+. Daily quests, streak and shields (batch 3a). Synthetic values only.
  text(
    '79. workoutQuestXp: 15/15, 12/15, 31/50, 1/2, 49/100, 7/9',
    '50, 40, 31, 25, 0, 38',
    [
      [15, 15], [12, 15], [31, 50], [1, 2], [49, 100], [7, 9],
    ].map(([done, target]) => workoutQuestXp({ done, target })).join(', '),
  )
  text(
    '80. cardioQuestXp: 30, 45, 20, 15, 14 minutes',
    '15, 15, 10, 7, 0',
    [30, 45, 20, 15, 14].map(cardioQuestXp).join(', '),
  )

  const noDays = ['chest', 'biceps', 'triceps', 'shoulders', 'back', 'legs'].map((day) => ({
    day,
    exerciseIds: [] as string[],
  }))
  const withDays = (days: Record<string, string[]>) =>
    noDays.map((d) => ({ day: d.day, exerciseIds: days[d.day] ?? [] }))
  const progressText = (p: ReturnType<typeof workoutProgress>) =>
    p === null ? 'null' : `${p.day} ${p.done}/${p.target}`
  text(
    '81. workoutProgress: chest [a,b], biceps [c], daily [f]; sets a 3, b 1, f 5',
    'chest 7/9',
    progressText(
      workoutProgress({
        muscleDays: withDays({ chest: ['a', 'b'], biceps: ['c'] }),
        dailyStrengthIds: ['f'],
        setsToday: { a: 3, b: 1, f: 5 },
        defaultTarget: 3, // batch 3a rule (3 sets per exercise); input only (3b-1)
      }),
    ),
  )
  text(
    '81. workoutProgress: a tie keeps the first day in order',
    'chest 3/3',
    progressText(
      workoutProgress({
        muscleDays: withDays({ chest: ['a'], biceps: ['b'] }),
        dailyStrengthIds: [],
        setsToday: { a: 3, b: 3 },
        defaultTarget: 3, // batch 3a rule (3 sets per exercise); input only (3b-1)
      }),
    ),
  )
  text(
    '81. workoutProgress: no muscle day has exercises',
    'null',
    progressText(
      workoutProgress({ muscleDays: noDays, dailyStrengthIds: ['f'], setsToday: { f: 3 }, defaultTarget: 3 }),
    ),
  )

  text(
    '82. generateDailyQuests: normal / restricted / recovery / not readable',
    'workout,cardio / - / - / -',
    [
      { ready: true, state: 'normal' },
      { ready: true, state: 'restricted' },
      { ready: true, state: 'recovery' },
      { ready: false, state: 'normal' },
    ]
      .map((health) => generateDailyQuests(health).join(',') || '-')
      .join(' / '),
  )

  // Streak patterns: D done, N not done, P paused, on consecutive dates.
  const streakOf = (pattern: string): StreakState =>
    foldStreak(
      [...pattern].map((c, i) => ({
        date: addDays('2026-01-01', i),
        result: (c === 'D' ? 'done' : c === 'P' ? 'paused' : 'notdone') as DayResult,
      })),
    )
  const streakText = (s: StreakState) =>
    `count ${s.count}, longest ${s.longest}, shields ${s.shields}, milestones ${
      s.milestones.map((m) => `${m.key}+${m.xp}`).join(',') || 'none'
    }`
  const awardsText = (awards: readonly QuestAward[]) =>
    awards.map((a) => `${a.key}=${a.xp}`).join(', ') || '-'

  text('83. streak 7 x done', 'count 7, longest 7, shields 1, milestones streak:7+50', streakText(streakOf('DDDDDDD')))
  const s84 = streakOf('DDDDDDDNNN')
  text(
    '84. streak 7 x done, then 3 x not done',
    'rest,shield,reset | count 0, longest 7, shields 0, milestones streak:7+50',
    `${s84.outcomes.slice(-3).join(',')} | ${streakText(s84)}`,
  )
  const s85 = streakOf('DPPD')
  text('85. done, paused, paused, done', 'kept,protected,protected,kept | count 2', `${s85.outcomes.join(',')} | count ${s85.count}`)
  const s86 = streakOf('NDDDDDDN')
  text(
    '86. rest window: not done, 6 x done, not done',
    'rest,kept,kept,kept,kept,kept,kept,rest | count 6',
    `${s86.outcomes.join(',')} | count ${s86.count}`,
  )
  text(
    '87. milestone once ever: 7 x done, 3 x not done, 7 x done',
    'count 7, longest 7, shields 1, milestones streak:7+50',
    streakText(streakOf('DDDDDDDNNNDDDDDDD')),
  )
  text(
    '88. streak 30 x done: shields capped at 2',
    'count 30, longest 30, shields 2, milestones streak:7+50,streak:30+100',
    streakText(streakOf('D'.repeat(30))),
  )
  const s89 = streakOf('DNN')
  text(
    '89. done, not done, not done',
    'kept,rest,reset | count 0, longest 1, shields 0, milestones none',
    `${s89.outcomes.join(',')} | ${streakText(s89)}`,
  )

  text(
    '90. daysBetween: year change, leap day, empty',
    '2026-12-30,2026-12-31,2027-01-01 / 2028-02-28,2028-02-29,2028-03-01 / -',
    [
      daysBetween('2026-12-30', '2027-01-02'),
      daysBetween('2028-02-28', '2028-03-02'),
      daysBetween('2026-12-14', '2026-12-14'),
    ]
      .map((days) => days.join(',') || '-')
      .join(' / '),
  )

  text(
    '91. missedDayPaused 2026-12-14: normal never changed / changed 12-15 / changed 12-10 / restricted / not readable',
    'false / true / false / true / unknown',
    [
      { ready: true, state: 'normal', changedAt: null },
      { ready: true, state: 'normal', changedAt: new Date(2026, 11, 15).getTime() },
      { ready: true, state: 'normal', changedAt: new Date(2026, 11, 10, 12).getTime() },
      { ready: true, state: 'restricted', changedAt: new Date(2026, 11, 10).getTime() },
      { ready: false, state: 'normal', changedAt: null },
    ]
      .map((health) => String(missedDayPaused('2026-12-14', health)))
      .join(' / '),
  )

  text(
    '92. closeDayAwards: workout 12/15 + cardio 20 min; workout 3/10 + cardio 0',
    'quest:workout:2026-12-14=40, quest:cardio:2026-12-14=10 / -',
    [
      closeDayAwards('2026-12-14', { workout: { done: 12, target: 15 }, cardio: { done: 20, target: 30 } }),
      closeDayAwards('2026-12-14', { workout: { done: 3, target: 10 }, cardio: { done: 0, target: 30 } }),
    ]
      .map(awardsText)
      .join(' / '),
  )

  const candidates93: QuestAward[] = [
    { key: 'quest:workout:2026-12-14', localDate: '2026-12-14', xp: 50, physical: true },
    { key: 'quest:cardio:2026-12-14', localDate: '2026-12-14', xp: 15, physical: true },
  ]
  text(
    '93. newAwards: workout already paid; then both paid',
    'quest:cardio:2026-12-14=15 / -',
    [
      newAwards(candidates93, new Set(['quest:workout:2026-12-14'])),
      newAwards(candidates93, new Set(['quest:workout:2026-12-14', 'quest:cardio:2026-12-14'])),
    ]
      .map(awardsText)
      .join(' / '),
  )

  // 94. Backup version 6: quest payments and quest days (synthetic text only).
  const questRow = (id: number, questKey: string, questXp: number, physical: number) => ({
    id, loggedAt: T0 + 120_000, localDate: '2023-11-14', source: 'quest', questKey, questXp,
    setId: null, exerciseId: null, group: null,
    setXp: 0, exerciseXp: 0, workoutXp: 0, cardioXp: 0, prXp: 0, hunter: questXp, physical,
  })
  const questDayRow = {
    localDate: '2023-11-14',
    progress: { workout: { done: 3, target: 3 }, cardio: { done: 0, target: 30 } },
    paused: false,
    closedAt: T0 + 86_400_000,
  }
  // The v5 synthetic data as a v6 file, with one quest day.
  const v6 = (hunterXp: number, physicalXp: number, rows: Record<string, unknown>[]) =>
    variant((raw) => {
      raw.version = 6
      raw.data.profile.hunterXp = hunterXp
      raw.data.profile.physicalXp = physicalXp
      raw.data.xpAwards = [...(raw.data.xpAwards ?? []), ...rows]
      raw.data.questDays = [questDayRow]
    })
  accepts(
    '94. v6 file with a quest payment and a quest day',
    v6(90, 90, [questRow(3, 'quest:workout:2023-11-14', 50, 50)]),
    'ok, 3 awards, 1 quest day, 0 warnings',
    (b, w) => `ok, ${b.data.xpAwards?.length} awards, ${b.data.questDays?.length} quest day, ${w.length} warnings`,
  )
  rejects(
    '94. v6 file: the same quest key twice',
    v6(140, 140, [
      questRow(3, 'quest:workout:2023-11-14', 50, 50),
      questRow(4, 'quest:workout:2023-11-14', 50, 50),
    ]),
    'used twice',
  )
  rejects(
    '94. v5 file containing a quest payment',
    variant((raw) => {
      raw.data.xpAwards = [...(raw.data.xpAwards ?? []), questRow(3, 'quest:workout:2023-11-14', 50, 50)]
    }),
    'source is not known',
  )
  rejects(
    '94. v6 file: quest XP of one day 450 + 51 = 501',
    v6(541, 541, [
      questRow(3, 'quest:workout:2023-11-14', 450, 450),
      questRow(4, 'quest:cardio:2023-11-14', 51, 51),
    ]),
    'daily limit',
  )
  accepts(
    '94. v6 file: streak milestone, Hunter XP only',
    v6(90, 40, [questRow(3, 'streak:7', 50, 0)]),
    'ok, 0 warnings',
    (_b, w) => `ok, ${w.length} warnings`,
  )
  rejects(
    '94. v6 file: streak milestone with Physical XP 30',
    v6(90, 70, [questRow(3, 'streak:7', 50, 30)]),
    'totals do not match',
  )

  text(
    '95. DONE from 80 %: 12/15, 11/15, 15/15, paused 14/15, paused 3/15, 0/15',
    'done, notdone, done, done, paused, notdone',
    [
      { done: 12, paused: false },
      { done: 11, paused: false },
      { done: 15, paused: false },
      { done: 14, paused: true },
      { done: 3, paused: true },
      { done: 0, paused: false },
    ]
      .map(({ done, paused }) => dayResult({ progress: { workout: { done, target: 15 } }, paused }))
      .join(', '),
  )

  // 96+. Batch 3b-1: schedule, target sets, walk, weekly must-do. Synthetic values only.
  // 96. A typical full day through the real XP rules: 5 chest exercises x 2,
  // forearm 1 x 2, abs 2 x 2. Chest 6 x 10 + 4 x 5 = 80, exercise bonus 4 x 5 =
  // 20, forearms 2 x 5 + 5 = 15, abs 4 x 5 + 2 x 5 = 30, workout bonus 2 x 15 = 30.
  const typicalDay: DayEntry[] = [
    ...['c1', 'c2', 'c3', 'c4', 'c5'].flatMap((id) => sets(2, id, 'chest', 'weighted', CHEST_SET)),
    ...sets(2, 'f1', 'forearms', 'weighted', SMALL_SET),
    ...sets(2, 'a1', 'abs', 'weighted', SMALL_SET),
    ...sets(2, 'a2', 'abs', 'weighted', SMALL_SET),
  ]
  num('96. typical full day (5 x 2 + forearm 1 x 2 + abs 2 x 2): set XP', 175, runDay(typicalDay).total)

  const chest5 = ['c1', 'c2', 'c3', 'c4', 'c5']
  const back5 = ['b1', 'b2', 'b3', 'b4', 'b5']
  const daily3 = ['f1', 'a1', 'a2']
  const twoEach = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, 2]))
  const input97 = {
    muscleDays: withDays({ chest: chest5 }),
    dailyStrengthIds: daily3,
    setsToday: { ...twoEach(chest5), f1: 2, a1: 2, a2: 1 },
    targetFor: (id: string) => (id === 'a2' ? 3 : undefined),
  }
  const p97 = workoutProgress(input97)
  text(
    '97. targets: chest c1-c5, daily f1 a1 a2 (a2 target 3); sets 2 each, a2 1',
    'chest 15/17, done true, xp 44',
    p97 === null ? 'null' : `${progressText(p97)}, done ${isWorkoutDone(p97)}, xp ${workoutQuestXp(p97)}`,
  )
  text(
    '98. DONE at 80 % of a 16-set day: 12/16, 13/16',
    'false, true',
    [12, 13].map((done) => String(isWorkoutDone({ done, target: 16 }))).join(', '),
  )
  const input99 = {
    muscleDays: withDays({ chest: chest5, back: back5 }),
    dailyStrengthIds: daily3,
    setsToday: twoEach([...chest5, ...daily3]),
  }
  const back99 = planDayProgress(input99, 'back')
  text(
    '99. chest trained on a back day: best match / back / muscle days done',
    'chest 16/16 / back 6/16 / chest',
    `${progressText(workoutProgress(input99))} / ${back99 ? progressText(back99) : 'null'} / ${
      muscleDaysDone(input99).join(',') || '-'
    }`,
  )
  text(
    '100. dayResult on a rest day: no workout / workout 13/16 / paused',
    'restday, done, paused',
    [
      dayResult({ progress: {}, paused: false, scheduled: 'rest' }),
      dayResult({ progress: { workout: { done: 13, target: 16 } }, paused: false, scheduled: 'rest' }),
      dayResult({ progress: {}, paused: true, scheduled: 'rest' }),
    ].join(', '),
  )
  // R = scheduled rest day.
  const streakWithRest = (pattern: string): StreakState =>
    foldStreak(
      [...pattern].map((c, i) => ({
        date: addDays('2026-01-01', i),
        result: (c === 'D' ? 'done' : c === 'P' ? 'paused' : c === 'R' ? 'restday' : 'notdone') as DayResult,
      })),
    )
  const s101 = streakWithRest('DDDDDDRND')
  text(
    '101. 6 x done, rest day, not done, done',
    'kept,kept,kept,kept,kept,kept,restday,rest,kept | count 7, longest 7, shields 1, milestones streak:7+50',
    `${s101.outcomes.join(',')} | ${streakText(s101)}`,
  )
  const s102 = streakWithRest('DRNN')
  text(
    '102. done, rest day, not done, not done',
    'kept,restday,rest,reset | count 0, longest 1, shields 0, milestones none',
    `${s102.outcomes.join(',')} | ${streakText(s102)}`,
  )
  text('103. walkQuestXp: 30, 45, 20, 15, 14 minutes', '10, 10, 6, 5, 0', [30, 45, 20, 15, 14].map(walkQuestXp).join(', '))
  text(
    '104. generateDailyQuests: training normal / rest normal / rest recovery / training not readable',
    'workout,cardio / walk / - / -',
    [
      generateDailyQuests({ ready: true, state: 'normal' }, 'training'),
      generateDailyQuests({ ready: true, state: 'normal' }, 'rest'),
      generateDailyQuests({ ready: true, state: 'recovery' }, 'rest'),
      generateDailyQuests({ ready: false, state: 'normal' }, 'training'),
    ]
      .map((quests) => quests.join(',') || '-')
      .join(' / '),
  )
  text(
    '105. weekStart 2026-12-20, 2026-12-14, 2027-01-01; weekdayIndex 2026-12-20',
    '2026-12-14 / 2026-12-14 / 2026-12-28 / 6',
    [weekStart('2026-12-20'), weekStart('2026-12-14'), weekStart('2027-01-01'), String(weekdayIndex('2026-12-20'))].join(
      ' / ',
    ),
  )

  // 106. Weekly must-do, week of Monday 2026-12-14, checked on 2026-12-21.
  const WEEK = ['chest', 'back', 'legs', 'shoulders', 'biceps', 'triceps', 'rest'] as const
  const weekDay = (
    i: number,
    opts: { done?: string[]; cardio?: number; walk?: number; paused?: boolean } = {},
  ): WeekDayRecord => ({
    localDate: addDays('2026-12-14', i),
    scheduled: WEEK[i],
    paused: opts.paused ?? false,
    doneDays: (opts.done ?? []) as WeekDayRecord['doneDays'],
    progress: {
      ...(opts.cardio !== undefined ? { cardio: { done: opts.cardio, target: 30 } } : {}),
      ...(opts.walk !== undefined ? { walk: { done: opts.walk, target: 30 } } : {}),
    },
  })
  const fullWeek = (cardio: number[]) => [
    ...WEEK.slice(0, 6).map((day, i) => weekDay(i, { done: [day], cardio: cardio[i] })),
    weekDay(6, { walk: 30 }),
  ]
  const weekText = (w: WeekStatus) =>
    `${w.status}, days ${w.muscleDays.done}/${w.muscleDays.required}, cardio ${w.cardio.counted}/${w.cardio.target}, walk ${
      w.walk.required ? (w.walk.done ? 'yes' : 'no') : 'n/a'
    }`
  const week = (days: WeekDayRecord[]) => weekText(weekStatus('2026-12-14', days, WEEK, '2026-12-21'))
  text(
    '106. full week: 6 days done, cardio 30 each, Sunday walk 30',
    'met, days 6/6, cardio 180/150, walk yes',
    week(fullWeek([30, 30, 30, 30, 30, 30])),
  )
  text(
    '106. full week with cardio 25, 25, 25, 25, 25, 24',
    'open, days 6/6, cardio 149/150, walk yes',
    week(fullWeek([25, 25, 25, 25, 25, 24])),
  )
  const thursdayPaused = fullWeek([30, 30, 30, 30, 30, 30])
  thursdayPaused[3] = weekDay(3, { paused: true, cardio: 0 })
  text('106. Thursday paused (no shoulders)', 'met, days 5/5, cardio 150/125, walk yes', week(thursdayPaused))
  const catchUp = fullWeek([30, 30, 30, 30, 30, 30])
  catchUp[1] = weekDay(1, { cardio: 30 })
  catchUp[2] = weekDay(2, { done: ['back', 'legs'], cardio: 30 })
  text('106. Tuesday missed, Wednesday back + legs', 'met, days 6/6, cardio 180/150, walk yes', week(catchUp))
  text(
    '106. every day paused',
    'none, days 0/0, cardio 0/0, walk n/a',
    week(WEEK.map((_day, i) => weekDay(i, { paused: true }))),
  )

  const weekAwardText = (a: QuestAward | null) =>
    a === null ? 'null' : `${a.key}@${a.localDate}=${a.xp}${a.physical ? ' physical' : ''}`
  text(
    '107. weekAward: closed week / during the week / not met',
    'week:2026-12-14@2026-12-20=100 physical / week:2026-12-14@2026-12-19=100 physical / null',
    [
      weekAward('2026-12-14', true, '2026-12-21'),
      weekAward('2026-12-14', true, '2026-12-19'),
      weekAward('2026-12-14', false, '2026-12-21'),
    ]
      .map(weekAwardText)
      .join(' / '),
  )

  // 108. Backup version 7 (synthetic text only). 2023-11-14 is a Tuesday, so
  // its week starts on Monday 2023-11-13.
  const SCHEDULE_108 = ['chest', 'back', 'legs', 'shoulders', 'biceps', 'triceps', 'rest']
  const v7 = (
    hunterXp: number,
    rows: Record<string, unknown>[],
    change: (raw: RawBackup) => void = () => {},
  ) =>
    variant((raw) => {
      raw.version = 7
      raw.data.profile.hunterXp = hunterXp
      raw.data.profile.physicalXp = hunterXp
      raw.data.profile.weekSchedule = [...SCHEDULE_108]
      const plans = (raw.data as unknown as { plans: Record<string, unknown>[] }).plans
      plans[0].targetSets = { [BENCH_ID]: 3 }
      raw.data.xpAwards = [...(raw.data.xpAwards ?? []), ...rows]
      raw.data.questDays = [{ ...questDayRow, scheduled: 'back', workoutDay: 'chest', doneDays: ['chest'] }]
      change(raw)
    })
  const walkRow = questRow(3, 'quest:walk:2023-11-14', 10, 10)
  accepts(
    '108. v7 file: schedule, target sets, walk and weekly payments, schedule facts',
    v7(150, [walkRow, questRow(4, 'week:2023-11-13', 100, 100)]),
    'ok, 4 awards, 1 quest day, 0 warnings, schedule chest,back,legs,shoulders,biceps,triceps,rest, target 3, done chest',
    (b, w) =>
      `ok, ${b.data.xpAwards?.length} awards, ${b.data.questDays?.length} quest day, ${w.length} warnings, schedule ${
        b.data.profile?.weekSchedule?.join(',') ?? 'none'
      }, target ${b.data.plans?.[0]?.targetSets?.[BENCH_ID] ?? 'none'}, done ${
        b.data.questDays?.[0]?.doneDays?.join(',') ?? 'none'
      }`,
  )
  rejects(
    '108. v7 file: CHEST twice in the week schedule',
    v7(40, [], (raw) => {
      raw.data.profile.weekSchedule = ['chest', 'chest', 'legs', 'shoulders', 'biceps', 'triceps', 'rest']
    }),
    'twice',
  )
  rejects(
    '108. v7 file: target sets 11',
    v7(40, [], (raw) => {
      const plans = (raw.data as unknown as { plans: Record<string, unknown>[] }).plans
      plans[0].targetSets = { [BENCH_ID]: 11 }
    }),
    'set target',
  )
  rejects('108. v7 file: week key on a Tuesday', v7(140, [questRow(3, 'week:2023-11-14', 100, 100)]), 'not a Monday')
  rejects(
    '108. v7 file: weekly payment dated outside its week',
    v7(140, [questRow(3, 'week:2023-11-06', 100, 100)]),
    'does not match its date',
  )
  rejects('108. v6 file containing a walk payment', v6(50, 50, [walkRow]), 'not known')
  accepts(
    '108. the case-94 v6 file still imports',
    v6(90, 90, [questRow(3, 'quest:workout:2023-11-14', 50, 50)]),
    'ok, 3 awards, 1 quest day, 0 warnings',
    (b, w) => `ok, ${b.data.xpAwards?.length} awards, ${b.data.questDays?.length} quest day, ${w.length} warnings`,
  )

  text(
    '109. missingGatePillars: bench + pull-up / empty / all six lifts',
    'legs / push,pull,legs / -',
    [
      ['barbell-bench-press', 'pull-up'],
      [],
      MAIN_LIFTS.map((lift) => STRENGTH_STANDARDS[lift].exerciseId),
    ]
      .map((ids) => missingGatePillars(ids).join(',') || '-')
      .join(' / '),
  )

  // 110. Work on a paused day lifts the SHOWN requirement up to what was done,
  // never changes met / open / none (same week and helpers as case 106).
  const pausedTrained = fullWeek([30, 30, 30, 30, 30, 30])
  pausedTrained[3] = weekDay(3, { paused: true, done: ['shoulders'], cardio: 30 })
  text('110. Thursday paused but shoulders trained', 'met, days 6/6, cardio 180/125, walk yes', week(pausedTrained))
  const pausedDuplicate = fullWeek([30, 30, 30, 30, 30, 30])
  pausedDuplicate[3] = weekDay(3, { paused: true, done: ['chest'], cardio: 0 })
  text('110. Thursday paused, chest trained again', 'met, days 5/5, cardio 150/125, walk yes', week(pausedDuplicate))
  text(
    '110. every day paused, Monday chest trained',
    'none, days 1/1, cardio 30/0, walk n/a',
    week(WEEK.map((_day, i) => weekDay(i, i === 0 ? { paused: true, done: ['chest'], cardio: 30 } : { paused: true }))),
  )
  const twoPausedTrained = fullWeek([30, 30, 30, 30, 30, 30])
  twoPausedTrained[3] = weekDay(3, { paused: true, done: ['shoulders'], cardio: 30 })
  twoPausedTrained[4] = weekDay(4, { paused: true, done: ['biceps'], cardio: 30 })
  text(
    '110. Thursday and Friday paused but trained',
    'met, days 6/6, cardio 180/100, walk yes',
    week(twoPausedTrained),
  )

  // 111-118. LAST TIME (display only), today = 2026-12-14. Synthetic sets.
  let clock = 0
  const hs = (localDate: string, values: Partial<HistorySet>): HistorySet => {
    clock += 1
    return {
      localDate,
      loggedAt: clock,
      weightKg: null,
      reps: null,
      addedWeightKg: null,
      seconds: null,
      minutes: null,
      ...values,
    }
  }
  const lift = (localDate: string, weightKg: number | null, reps: number | null) => hs(localDate, { weightKg, reps })
  const setLine = (kind: ExerciseKind, s: HistorySet) => {
    switch (kind) {
      case 'weighted':
        return `${kgText(s.weightKg ?? 0)}x${s.reps}`
      case 'bodyweight':
        return `${s.reps} reps${s.addedWeightKg ? ` +${kgText(s.addedWeightKg)}` : ''}`
      case 'timed':
        return `${s.seconds}s`
      case 'cardio':
        return `${s.minutes}min`
    }
  }
  const lastTimeOf = (kind: ExerciseKind, equipment: Equipment, sets: HistorySet[]) =>
    lastTime({ kind, equipment, sets, today: '2026-12-14' })
  const lastTimeText = (kind: ExerciseKind, equipment: Equipment, sets: HistorySet[]) => {
    const r = lastTimeOf(kind, equipment, sets)
    const last = r.lastDate ? `last ${r.lastDate}: ${r.lastSets.map((s) => setLine(kind, s)).join(', ')}` : 'last -'
    const basis = r.best?.basis === 'e1rm' ? `e1rm ${r.best.e1rm}` : r.best?.basis === 'reps' ? 'most' : 'longest'
    const best = r.best ? `best ${setLine(kind, r.best.set)} ${basis}` : 'best -'
    return `${last} | ${best} | ${r.suggestion ?? '-'}`
  }
  const suggestionOf = (kind: ExerciseKind, equipment: Equipment, sets: HistorySet[]) =>
    lastTimeOf(kind, equipment, sets).suggestion ?? '-'

  text(
    '111. LAST TIME: barbell, no history',
    'last - | best - | FIRST TIME: PICK A WEIGHT YOU CAN LIFT 8 TO 12 TIMES',
    lastTimeText('weighted', 'barbell', []),
  )
  text(
    '112. LAST TIME: barbell, every top set at 12 reps',
    'last 2026-12-10: 60x12, 60x12 | best 60x12 e1rm 84 | TRY 62.5 KG. AIM FOR 8 REPS.',
    lastTimeText('weighted', 'barbell', [
      lift('2026-12-07', 57.5, 10),
      lift('2026-12-10', 60, 12),
      lift('2026-12-10', 60, 12),
    ]),
  )
  text(
    '113. LAST TIME: barbell, warm-up ignored, weakest set 9',
    'last 2026-12-10: 40x15, 60x12, 60x9 | best 60x12 e1rm 84 | STAY AT 60 KG. AIM FOR 10 REPS ON YOUR WEAKEST SET.',
    lastTimeText('weighted', 'barbell', [
      lift('2026-12-10', 40, 15),
      lift('2026-12-10', 60, 12),
      lift('2026-12-10', 60, 9),
    ]),
  )
  text(
    "114. LAST TIME: barbell, today's sets excluded",
    'last 2026-12-10: 60x8 | best 60x8 e1rm 76 | STAY AT 60 KG. AIM FOR 9 REPS ON YOUR WEAKEST SET.',
    lastTimeText('weighted', 'barbell', [
      lift('2026-12-14', 70, 12),
      lift('2026-12-10', 60, 8),
      lift('2026-12-03', 55, 10),
    ]),
  )
  const twelves = (weightKg: number) => [lift('2026-12-10', weightKg, 12), lift('2026-12-10', weightKg, 12)]
  text(
    '115. LAST TIME increments: dumbbell 8 / 10 / 12, machine 45, cable 20, kettlebell 16, band 10',
    'TRY 9 KG. AIM FOR 8 REPS. / TRY 12 KG. AIM FOR 8 REPS. / TRY 14 KG. AIM FOR 8 REPS. / TRY 47.5 KG. AIM FOR 8 REPS. / TRY 22.5 KG. AIM FOR 8 REPS. / TRY 20 KG. AIM FOR 8 REPS. / ADD A LITTLE LOAD. AIM FOR 8 REPS.',
    (
      [
        ['dumbbell', 8],
        ['dumbbell', 10],
        ['dumbbell', 12],
        ['machine', 45],
        ['cable', 20],
        ['kettlebell', 16],
        ['band', 10],
      ] as [Equipment, number][]
    )
      .map(([equipment, kg]) => suggestionOf('weighted', equipment, twelves(kg)))
      .join(' / '),
  )
  const bw = (reps: number, addedWeightKg: number | null = null) => hs('2026-12-10', { reps, addedWeightKg })
  const bwBest = (sets: HistorySet[]) => {
    const best = lastTimeOf('bodyweight', 'bodyweight', sets).best
    return best ? `${setLine('bodyweight', best.set)} most: ` : ''
  }
  const bwA = [bw(12), bw(14)]
  const bwE = [bw(15), bw(8, 5)]
  text(
    '116. LAST TIME bodyweight: 12+14 / 10+8 / +5 kg 12+12 / none / 15 then 8 at +5',
    '14 reps most: AIM FOR 13 REPS, OR TRY +2.5 KG AND AIM FOR 8 REPS. / STAY AT BODYWEIGHT. AIM FOR 9 REPS ON YOUR WEAKEST SET. / AIM FOR 13 REPS, OR TRY +7.5 KG AND AIM FOR 8 REPS. / FIRST TIME: AIM FOR 8 TO 12 CLEAN REPS. / 15 reps most: STAY AT +5 KG. AIM FOR 9 REPS ON YOUR WEAKEST SET.',
    [
      bwBest(bwA) + suggestionOf('bodyweight', 'bodyweight', bwA),
      suggestionOf('bodyweight', 'bodyweight', [bw(10), bw(8)]),
      suggestionOf('bodyweight', 'bodyweight', [bw(12, 5), bw(12, 5)]),
      suggestionOf('bodyweight', 'bodyweight', []),
      bwBest(bwE) + suggestionOf('bodyweight', 'bodyweight', bwE),
    ].join(' / '),
  )
  text(
    '117. LAST TIME timed / cardio / timed with no history',
    'last 2026-12-10: 45s, 40s | best 45s longest | - / last 2026-12-12: 30min | best 45min longest | - / last - | best - | FIRST TIME: NO EARLIER SESSION.',
    [
      lastTimeText('timed', 'bodyweight', [hs('2026-12-10', { seconds: 45 }), hs('2026-12-10', { seconds: 40 })]),
      lastTimeText('cardio', 'other', [hs('2026-12-01', { minutes: 45 }), hs('2026-12-12', { minutes: 30 })]),
      lastTimeText('timed', 'bodyweight', []),
    ].join(' / '),
  )
  text(
    '118. LAST TIME: sets missing their numbers are ignored',
    'last - | best - | FIRST TIME: PICK A WEIGHT YOU CAN LIFT 8 TO 12 TIMES',
    lastTimeText('weighted', 'barbell', [lift('2026-12-10', null, 10), lift('2026-12-10', 50, 0)]),
  )

  // 119-124. HIGH-WATER MARK: today's results only go up while the day is open.
  // Monday 2026-12-14 (chest). Chest c1-c5, back b1-b5, daily f1 a1 a2; every
  // target 2, so each day is 16 sets. Synthetic ids.
  const HW_DATE = '2026-12-14'
  const HW_CHEST = ['c1', 'c2', 'c3', 'c4', 'c5']
  const facts = (
    sets: Record<string, number>,
    cardio: number,
    opts: { extraChest?: string[]; targets?: Record<string, number>; dayType?: DayType } = {},
  ) =>
    dayFacts(
      {
        muscleDays: [
          { day: 'chest', exerciseIds: [...HW_CHEST, ...(opts.extraChest ?? [])] },
          { day: 'back', exerciseIds: ['b1', 'b2', 'b3', 'b4', 'b5'] },
        ],
        dailyStrengthIds: ['f1', 'a1', 'a2'],
        setsToday: sets,
        targetFor: (id) => opts.targets?.[id],
      },
      cardio,
      opts.dayType ?? 'training',
    )
  const pair = (f: DayFacts) => `${f.progress.workout?.done}/${f.progress.workout?.target}`
  const closeText = (f: DayFacts, quests: readonly QuestId[] = DAILY_QUESTS) =>
    closeDayAwards(HW_DATE, f.progress, quests)
      .map((a) => `${a.key.split(':')[1]} ${a.xp}`)
      .join(' + ') || 'none'
  const resultOf = (f: DayFacts, scheduled: 'chest' | 'rest' = 'chest') =>
    dayResult({ progress: f.progress, paused: false, scheduled })
  const fullDay = { c1: 2, c2: 2, c3: 2, c4: 2, c5: 2, f1: 2, a1: 2, a2: 2 }
  const finished = bankDay(undefined, facts(fullDay, 30))

  const afterEdit = bankDay(finished, facts(fullDay, 30, { extraChest: ['c6', 'c7'], targets: { c1: 4 } }))
  text(
    '119. plan edit after finishing (chest 16/16, then fresh 16/22)',
    'chest 16/16 | doneDays chest | close workout 50 + cardio 15 | done',
    `${afterEdit.workoutDay} ${pair(afterEdit)} | doneDays ${afterEdit.doneDays.join(',')} | close ${closeText(afterEdit)} | ${resultOf(afterEdit)}`,
  )
  const afterDelete = bankDay(finished, facts({ ...fullDay, c4: 0, c5: 0 }, 0))
  text(
    '120. sets deleted after finishing (fresh 12/16, cardio 0)',
    'chest 16/16 | cardio 30 | doneDays chest | close workout 50 + cardio 15 | done',
    `${afterDelete.workoutDay} ${pair(afterDelete)} | cardio ${afterDelete.progress.cardio?.done} | doneDays ${afterDelete.doneDays.join(',')} | close ${closeText(afterDelete)} | ${resultOf(afterDelete)}`,
  )
  const twelve = { c1: 2, c2: 2, c3: 2, c4: 2, c5: 2, f1: 2 }
  const grown = { extraChest: ['c6'] }
  const up1 = bankDay(undefined, facts(twelve, 0))
  const up2 = bankDay(up1, facts(twelve, 0, grown))
  const up3 = bankDay(up2, facts({ ...twelve, a1: 2 }, 0, grown))
  const up4 = bankDay(up3, facts({ ...twelve, a1: 2, a2: 1 }, 0, grown))
  text(
    '121. increase after a decrease (12/16, plan grows, 14/18, 15/18)',
    'after edit 12/16 | after a1 14/18 | after a2 15/18 done | close workout 41 | done',
    `after edit ${pair(up2)} | after a1 ${pair(up3)} | after a2 ${pair(up4)}${isWorkoutDone(up4.progress.workout) ? ' done' : ''} | close ${closeText(up4)} | ${resultOf(up4)}`,
  )
  const nine = { c1: 1, c2: 1, c3: 1, c4: 1, c5: 1, f1: 2, a1: 2 }
  const partly = bankDay(bankDay(undefined, facts(nine, 10)), facts(nine, 10, { extraChest: ['c6', 'c7'] }))
  text(
    '122. unfinished day (9/16, cardio 10), then the plan grew (fresh 9/20)',
    'banked 9/16 | close workout 28 | notdone',
    `banked ${pair(partly)} | close ${closeText(partly)} | ${resultOf(partly)}`,
  )
  const switched = bankDay(finished, facts(fullDay, 30, { dayType: 'rest' }))
  text(
    '123. schedule switched to rest after finishing',
    'keys cardio,walk,workout | close walk 10 | done',
    `keys ${Object.keys(switched.progress).sort().join(',')} | close ${closeText(switched, REST_DAY_QUESTS)} | ${resultOf(switched, 'rest')}`,
  )
  const zeroOf16 = { progress: { workout: { done: 0, target: 16 } }, doneDays: [] }
  text(
    '124. before training the plan grows (0/16 -> 0/18); an empty plan (0/0) never replaces 0/16',
    '0/18 / 0/16',
    [
      pair(bankDay(zeroOf16, { progress: { workout: { done: 0, target: 18 } }, doneDays: [] })),
      pair(bankDay(zeroOf16, { progress: { workout: { done: 0, target: 0 } }, doneDays: [] })),
    ].join(' / '),
  )

  // 125-128. A banked muscle day whose sets were ALL deleted is dropped (same
  // setup as 119). trainedDays = the muscle days that still have sets today.
  const mistake = bankDay(undefined, facts({ b1: 1 }, 0), ['back'])
  const cleaned = bankDay(mistake, facts({}, 0), [])
  const oldRule = bankDay(mistake, facts({}, 0))
  text(
    '125. back set logged by mistake on a chest day, then deleted',
    'chest 0/16 | doneDays - | close none | notdone | old rule back 1/16',
    `${cleaned.workoutDay} ${pair(cleaned)} | doneDays ${cleaned.doneDays.join(',') || '-'} | close ${closeText(cleaned)} | ${resultOf(cleaned)} | old rule ${oldRule.workoutDay} ${pair(oldRule)}`,
  )
  const backDay = { b1: 2, b2: 2, b3: 2, b4: 2, b5: 2, f1: 2, a1: 2, a2: 2 }
  const wrongDay = bankDay(undefined, facts(backDay, 0), ['back'])
  const paidAtOnce = openDayAwards(HW_DATE, wrongDay.progress, DAILY_QUESTS)
    .map((a) => `${a.key.split(':')[1]} ${a.xp}`)
    .join(' + ')
  const wrongCleaned = bankDay(wrongDay, facts({ f1: 2, a1: 2, a2: 2 }, 0), [])
  text(
    '126. a mistaken day reached 100 %, then all its sets were deleted',
    'paid at once workout 50 | after delete chest 6/16 | doneDays - | close none | notdone',
    `paid at once ${paidAtOnce} | after delete ${wrongCleaned.workoutDay} ${pair(wrongCleaned)} | doneDays ${wrongCleaned.doneDays.join(',') || '-'} | close ${closeText(wrongCleaned)} | ${resultOf(wrongCleaned)}`,
  )
  const partDeleted = bankDay(wrongDay, facts({ b1: 2, b2: 2, b3: 2, f1: 2, a1: 2, a2: 2 }, 0), ['back'])
  text(
    '127. a partial deletion keeps the bank (fresh back 12/16)',
    'back 16/16 | doneDays back | done',
    `${partDeleted.workoutDay} ${pair(partDeleted)} | doneDays ${partDeleted.doneDays.join(',')} | ${resultOf(partDeleted)}`,
  )
  text(
    '128. trainedMuscleDays with real library ids',
    'chest',
    trainedMuscleDays(
      { 'barbell-bench-press': 2, 'dumbbell-row': 0, 'cable-crunch': 1, 'unknown-id': 1 },
      (id) => EXERCISES_BY_ID.get(id)?.group,
    ).join(',') || '-',
  )

  // 129-141. BODY (batch 4a). Synthetic values only (180 cm, range 70 to 85 kg).
  text(
    '129. navyBodyFat male 180 cm, waist 85, neck 38',
    '16.1',
    String(navyBodyFat({ sex: 'male', heightCm: 180, neckCm: 38, waistCm: 85 })),
  )
  text(
    '130. navyBodyFat female 165 cm, waist 75, hips 100, neck 33',
    '29.4',
    String(navyBodyFat({ sex: 'female', heightCm: 165, neckCm: 33, waistCm: 75, hipsCm: 100 })),
  )
  text(
    '131. navyBodyFat male 175 cm, waist 100, neck 40',
    '26',
    String(navyBodyFat({ sex: 'male', heightCm: 175, neckCm: 40, waistCm: 100 })),
  )
  text(
    '132. navyBodyFat: waist = neck / female without hips',
    'null / null',
    [
      navyBodyFat({ sex: 'male', heightCm: 180, neckCm: 38, waistCm: 38 }),
      navyBodyFat({ sex: 'female', heightCm: 165, neckCm: 33, waistCm: 75 }),
    ]
      .map(String)
      .join(' / '),
  )
  text(
    '133. safe floor (BMI 18.5) and reference line (BMI 24.9) at 180 cm',
    '60.0 / 80.6',
    `${safeFloorKg(180).toFixed(1)} / ${referenceKg(180).toFixed(1)}`,
  )
  const avgEntries = [
    { localDate: '2026-11-02', weightKg: 80 },
    { localDate: '2026-11-05', weightKg: 81 },
    { localDate: '2026-11-10', weightKg: 85 },
  ]
  text(
    '134. average7 on 11-08, 11-10, 11-18',
    '80.5 / 83 / null',
    [average7(avgEntries, '2026-11-08'), average7(avgEntries, '2026-11-10'), average7(avgEntries, '2026-11-18')]
      .map(String)
      .join(' / '),
  )
  const goalText = (r: GoalResult) =>
    `${r.percent} ${r.state}${r.needsWeighIn ? ' needs weigh-in' : ''} min ${r.effectiveMinKg.toFixed(1)}`
  const goal = (startKg: number, weighIns: WeighIn[], today: string, goalMinKg = 70) =>
    goalText(
      goalProgress({ heightCm: 180, goalMinKg, goalMaxKg: 85, startKg, goalSetDate: '2026-11-02', entries: weighIns, today }),
    )
  text(
    '135. goal: average 80 inside 70-85',
    '100 in min 70.0',
    goal(90, [{ localDate: '2026-11-30', weightKg: 80 }], '2026-11-30'),
  )
  text(
    '136. goal: below the range, start 64, average 67 after 4 weeks (cap 2 kg)',
    '33 below min 70.0',
    goal(64, [{ localDate: '2026-11-30', weightKg: 67 }], '2026-11-30'),
  )
  text(
    '137. goal: above the range, start 92, average 89 after 10 weeks',
    '42 above min 70.0',
    goal(92, [{ localDate: '2027-01-11', weightKg: 89 }], '2027-01-11'),
  )
  text(
    '138. goal: range 55-85, start 57, average 58 (below the safe floor 60.0)',
    '0 floor min 60.0',
    goal(57, [{ localDate: '2026-12-14', weightKg: 58 }], '2026-12-14', 55),
  )
  text(
    '139. goal: no weigh-in this week (last 67 on 11-30, today 12-12)',
    '33 below needs weigh-in min 70.0',
    goal(64, [{ localDate: '2026-11-30', weightKg: 67 }], '2026-12-12'),
  )
  const fatText = (estimate: number, min: number, max: number) => {
    const r = bodyFatStatus(estimate, min, max)
    return `${r.status}${r.belowHardFloor ? ' floor' : ''}`
  }
  text(
    '140. bodyFatStatus: 16.1 vs 10-15 / 29.4 vs 25-32 / 5.5 vs 8-15 / 9 vs 8-15',
    'above / in / below floor / in',
    [fatText(16.1, 10, 15), fatText(29.4, 25, 32), fatText(5.5, 8, 15), fatText(9, 8, 15)].join(' / '),
  )
  text(
    '141. chartPoints: three points / one point / equal values (200 x 100)',
    '0,50 50,100 200,0 / 100,50 / 0,50 200,50',
    [
      chartPoints(
        [
          { localDate: '2026-11-02', weightKg: 80 },
          { localDate: '2026-11-03', weightKg: 79 },
          { localDate: '2026-11-06', weightKg: 81 },
        ],
        200,
        100,
      ),
      chartPoints([{ localDate: '2026-11-02', weightKg: 80 }], 200, 100),
      chartPoints(
        [
          { localDate: '2026-11-02', weightKg: 80 },
          { localDate: '2026-11-04', weightKg: 80 },
        ],
        200,
        100,
      ),
    ].join(' / '),
  )

  // 142. A target range entirely below the safe floor (180 cm: floor 60.0 kg).
  text(
    '142. goal: range 50-55 at 180 cm, start 70, weigh-in 70',
    '0 floor min 60.0',
    goalText(
      goalProgress({
        heightCm: 180,
        goalMinKg: 50,
        goalMaxKg: 55,
        startKg: 70,
        goalSetDate: '2026-11-02',
        entries: [{ localDate: '2026-11-30', weightKg: 70 }],
        today: '2026-11-30',
      }),
    ),
  )

  // 143. Backup version 8: day logs and body goal fields (synthetic text only).
  const DAY_LOG_143 = {
    localDate: '2023-11-14', weightKg: 80, neckCm: 38, waistCm: 85, sleepMinutes: 450, sleepQuality: 4,
    mood: 3, moodNote: 'calm', waterMl: 2000, meditationMinutes: 10, updatedAt: T0,
  }
  const BODY_GOALS_143 = {
    sex: 'male', goalMinKg: 70, goalMaxKg: 85, bodyFatMinPct: 12, bodyFatMaxPct: 18,
    goalStartKg: 80, goalSetDate: '2023-11-13',
  }
  // The case-108 v7 file with day logs and body goal fields, at any version.
  const withDayLogs = (version: number, logChange: Record<string, unknown> = {}, bodyChange: Record<string, unknown> = {}) =>
    v7(40, [], (raw) => {
      raw.version = version
      const data = raw.data as unknown as { body: Record<string, unknown>; dayLogs: Record<string, unknown>[] }
      Object.assign(data.body, BODY_GOALS_143, bodyChange)
      data.dayLogs = [{ ...DAY_LOG_143, ...logChange }]
    })
  const dayLogState = (b: BackupFile) =>
    b.data.dayLogs === undefined ? 'day logs untouched' : `${b.data.dayLogs.length} day log`
  const goalState = (b: BackupFile) =>
    b.data.body?.goalMinKg === undefined
      ? 'goal none'
      : `goal ${b.data.body.goalMinKg}-${b.data.body.goalMaxKg}, fat ${b.data.body.bodyFatMinPct}-${
          b.data.body.bodyFatMaxPct
        }, start ${b.data.body.goalStartKg} ${b.data.body.goalSetDate}, sex ${b.data.body.sex}`
  accepts(
    '143a. v8 file with a day log and body goal fields',
    withDayLogs(8),
    'ok, 1 day log, mood 3, goal 70-85, fat 12-18, start 80 2023-11-13, sex male, 0 warnings',
    (b, w) => `ok, ${dayLogState(b)}, mood ${b.data.dayLogs?.[0]?.mood}, ${goalState(b)}, ${w.length} warnings`,
  )
  rejects('143b. v8 file: mood 6', withDayLogs(8, { mood: 6 }), 'mood is not valid')
  rejects('143c. v8 file: sleepMinutes 1500', withDayLogs(8, { sleepMinutes: 1500 }), 'sleep is not valid')
  rejects('143d. v8 file: waterMl 300 (not a multiple of 250)', withDayLogs(8, { waterMl: 300 }), 'water is not valid')
  accepts(
    '143e. v7 file that also contains day logs and goal fields (both ignored)',
    withDayLogs(7),
    'ok, day logs untouched, goal none, 0 warnings',
    (b, w) => `ok, ${dayLogState(b)}, ${goalState(b)}, ${w.length} warnings`,
  )
  accepts(
    '143f. the case-94 v6 file still imports',
    v6(90, 90, [questRow(3, 'quest:workout:2023-11-14', 50, 50)]),
    'ok, 3 awards, 1 quest day, day logs untouched, 0 warnings',
    (b, w) =>
      `ok, ${b.data.xpAwards?.length} awards, ${b.data.questDays?.length} quest day, ${dayLogState(b)}, ${
        w.length
      } warnings`,
  )
  rejects(
    '143g. v8 file: target weight range 85-85 (min not below max)',
    withDayLogs(8, {}, { goalMinKg: 85, goalMaxKg: 85 }),
    'Target weight range',
  )

  const passed = results.filter((r) => r.pass).length
  return { results, passed, total: results.length }
}

function ratingOf(result: LiftResult): number | null {
  return result.status === 'rated' ? result.rating : null
}
