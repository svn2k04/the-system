// Daily quests, the weekday schedule, the streak, shields and the weekly
// must-do. PURE: no React, no database, no writes.
//
// PROVISIONAL GAME DESIGN: every number in QUEST_RULES is a first proposal and
// may be tuned. Tune it here only, and record every change in the project docs.
//
// Principles: consistency over intensity; rest and recovery never cost
// anything; quests come from real logged data; nothing is punished; no XP is
// ever deducted. All maths is in WHOLE NUMBERS (no float comparisons).

export type QuestId = 'workout' | 'cardio' | 'walk'

// The quests of a normal-health TRAINING day, in display order.
export const DAILY_QUESTS: readonly QuestId[] = ['workout', 'cardio']
// The quest of a normal-health scheduled REST day (optional, never punished).
export const REST_DAY_QUESTS: readonly QuestId[] = ['walk']
export const ALL_QUEST_IDS: readonly QuestId[] = ['workout', 'cardio', 'walk']

// The six muscle days (same order as the plan) and the weekday schedule.
export type MuscleDay = 'chest' | 'biceps' | 'triceps' | 'shoulders' | 'back' | 'legs'
export const MUSCLE_DAYS: readonly MuscleDay[] = ['chest', 'biceps', 'triceps', 'shoulders', 'back', 'legs']
export type ScheduleDay = MuscleDay | 'rest'
export type DayType = 'training' | 'rest'

// Monday first. Used whenever no valid schedule is stored.
export const DEFAULT_WEEK_SCHEDULE: readonly ScheduleDay[] = [
  'chest',
  'back',
  'legs',
  'shoulders',
  'biceps',
  'triceps',
  'rest',
]

export const QUEST_RULES = {
  // Target sets per planned exercise when the plan sets none (editable per
  // exercise in PLAN, 1 to maxTargetSets). At most the target counts.
  defaultTargetSets: 2,
  maxTargetSets: 10,
  cardioTargetMinutes: 30,
  walkTargetMinutes: 30,
  walkOptionalMinutes: 45, // shown as text only; no extra quest XP
  // Full reward at 100 %. Bonus ON TOP of the XP of each logged set.
  // A typical full day (5 x 2 + forearm 1 x 2 + abs 2 x 2) earns 175 set XP:
  // WORKOUT 50 = 28.6 % of it.
  reward: { workout: 50, cardio: 15, walk: 10 } satisfies Record<QuestId, number>,
  // A day is DONE (streak kept) at 80 %: done x 5 >= target x 4.
  doneShare: { num: 4, den: 5 },
  // Partial reward from 50 %: done x 2 >= target x 1. Below it: no reward.
  partialShare: { num: 1, den: 2 },
  // Streak milestones: one ledger row each, ONCE EVER (never repeated).
  milestones: [
    { days: 7, xp: 50 },
    { days: 30, xp: 100 },
    { days: 100, xp: 250 },
  ],
  shieldEvery: 7, // one shield per 7 kept days in the current streak
  maxShields: 2,
  // Automatic rest: at most 1 UNPLANNED not-done day in any 7 consecutive days
  // is a protected REST day. Scheduled rest days never use it.
  restWindowDays: 7,
  // Weekly must-do (Monday to Sunday, local time). Bonus only, never a penalty.
  weeklyReward: 100,
  weeklyCardio: { countedPerDay: 30, neededPerDay: 25 }, // 150 of 180 for 6 days
} as const

// Backups are checked against this ceiling: the quest XP of one day (all quests
// plus the weekly bonus and the largest milestone) must stay below it. NEVER
// lower it, or older genuine backups would be rejected.
export const HIGHEST_QUEST_XP_PER_DAY_EVER = 500

// Upper limit for a stored progress number (minutes in a day).
export const MAX_PROGRESS_VALUE = 1440

// ---- Types ----

// Whole numbers. workout: credited sets / target sets. cardio, walk: minutes.
export interface Progress {
  done: number
  target: number
}

export type DayProgress = Partial<Record<QuestId, Progress>>

// One stored day (database table questDays, key localDate).
export interface QuestDay {
  localDate: string // 'YYYY-MM-DD'
  progress: DayProgress // best values seen while the day was open (never lowered)
  paused: boolean // health was not ready + normal that day (or not provably normal)
  closedAt: number | null // set once when the day closes; never changed after
  // Batch 3b-1 (absent on older rows = a training day):
  scheduled?: ScheduleDay // the weekday's schedule; frozen when the day closes
  workoutDay?: MuscleDay // the best-matching muscle day (the WORKOUT quest's credit)
  doneDays?: MuscleDay[] // every muscle day that reached 80 % that date (week view)
}

export type DayResult = 'done' | 'paused' | 'restday' | 'notdone'
export type DayOutcome = 'kept' | 'protected' | 'restday' | 'rest' | 'shield' | 'reset'

export interface QuestAward {
  key: string // idempotency key: one payment per key, ever
  localDate: string // the quest's OWN day (or the day a milestone or week was reached)
  xp: number // whole number > 0
  physical: boolean // true: also added to Physical Evolution
}

// ---- Small helpers ----

function whole(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

export function isMuscleDay(value: unknown): value is MuscleDay {
  return typeof value === 'string' && (MUSCLE_DAYS as readonly string[]).includes(value)
}

export function isScheduleDay(value: unknown): value is ScheduleDay {
  return value === 'rest' || isMuscleDay(value)
}

// A valid schedule: 7 entries, Monday first, no muscle day twice.
export function isValidSchedule(value: unknown): value is ScheduleDay[] {
  if (!Array.isArray(value) || value.length !== 7 || !value.every(isScheduleDay)) {
    return false
  }
  const muscles = value.filter((day) => day !== 'rest')
  return new Set(muscles).size === muscles.length
}

// The stored schedule, or the default when it is missing or not valid.
export function normalizeSchedule(value: unknown): ScheduleDay[] {
  return isValidSchedule(value) ? [...value] : [...DEFAULT_WEEK_SCHEDULE]
}

// A target-set count, or null if it is not a whole number from 1 to the max.
export function isTargetSets(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= QUEST_RULES.maxTargetSets
}

// ---- Generation ----

// Physical quests only with a readable health state that is 'normal'.
export function physicalAllowed(health: { ready: boolean; state: string }): boolean {
  return health.ready && health.state === 'normal'
}

// The quests of a kind of day (before the health check).
export function questsForDay(dayType: DayType): readonly QuestId[] {
  return dayType === 'rest' ? REST_DAY_QUESTS : DAILY_QUESTS
}

export function dayTypeOf(scheduled: ScheduleDay | undefined): DayType {
  return scheduled === 'rest' ? 'rest' : 'training'
}

// Today's quests. Deterministic: the same health and day type give the same
// list. Restricted, Recovery or an unreadable state: no physical quests (the
// walk is physical too).
export function generateDailyQuests(
  health: { ready: boolean; state: string },
  dayType: DayType = 'training',
): QuestId[] {
  return physicalAllowed(health) ? [...questsForDay(dayType)] : []
}

// ---- Progress ----

export interface WorkoutInput {
  // The six muscle days in display order (the 'daily' day is NOT in this list).
  muscleDays: readonly { day: string; exerciseIds: readonly string[] }[]
  // The daily forearm and ab exercises (cardio is its own quest).
  dailyStrengthIds: readonly string[]
  // Sets logged today, per exercise id.
  setsToday: Readonly<Record<string, number>>
  // Target sets of one exercise (from the plan). Missing or not valid: defaultTarget.
  targetFor?: (exerciseId: string) => number | undefined
  // Target when the plan sets none. Missing: QUEST_RULES.defaultTargetSets.
  defaultTarget?: number
}

function targetOf(input: WorkoutInput, id: string): number {
  const own = input.targetFor?.(id)
  if (isTargetSets(own)) {
    return own
  }
  return isTargetSets(input.defaultTarget) ? input.defaultTarget : QUEST_RULES.defaultTargetSets
}

// Progress of one plan day: its exercises plus the daily strength exercises.
// null = the day has no exercises of its own.
export function planDayProgress(input: WorkoutInput, day: string): ({ day: string } & Progress) | null {
  const entry = input.muscleDays.find((d) => d.day === day)
  if (!entry || entry.exerciseIds.length === 0) {
    return null
  }
  const planned = [...new Set([...entry.exerciseIds, ...input.dailyStrengthIds])]
  let done = 0
  let target = 0
  for (const id of planned) {
    const t = targetOf(input, id)
    done += Math.min(whole(input.setsToday[id]), t)
    target += t
  }
  return { day, done, target }
}

// The best-matching plan day today: the WORKOUT quest follows whichever day is
// trained (catching up counts). null = no muscle day has exercises.
export function workoutProgress(input: WorkoutInput): ({ day: string } & Progress) | null {
  let best: ({ day: string } & Progress) | null = null
  for (const { day } of input.muscleDays) {
    const p = planDayProgress(input, day)
    // Strictly better (cross-multiplied, whole numbers): ties keep the first day.
    if (p !== null && (best === null || p.done * best.target > best.done * p.target)) {
      best = p
    }
  }
  return best
}

// Every muscle day that reached the DONE share (80 %) today, in plan order.
export function muscleDaysDone(input: WorkoutInput): string[] {
  const done: string[] = []
  for (const { day } of input.muscleDays) {
    const p = planDayProgress(input, day)
    if (p !== null && isWorkoutDone(p)) {
      done.push(day)
    }
  }
  return done
}

export function cardioProgress(minutesToday: number): Progress {
  return {
    done: Math.min(whole(minutesToday), MAX_PROGRESS_VALUE),
    target: QUEST_RULES.cardioTargetMinutes,
  }
}

export function walkProgress(minutesToday: number): Progress {
  return {
    done: Math.min(whole(minutesToday), MAX_PROGRESS_VALUE),
    target: QUEST_RULES.walkTargetMinutes,
  }
}

// ---- Today's facts and the high-water mark ----

// What a day has achieved: the facts stored in its questDays record.
export interface DayFacts {
  progress: DayProgress
  workoutDay?: MuscleDay
  doneDays: MuscleDay[]
}

// The LIVE facts of a day, from the current plan and the day's sets. Cardio
// minutes count as CARDIO on training days, WALK on rest days. The workout is
// always kept (training on a rest day still keeps the streak).
export function dayFacts(input: WorkoutInput, cardioMinutes: number, dayType: DayType): DayFacts {
  const workout = workoutProgress(input)
  const progress: DayProgress = {
    workout: workout ? { done: workout.done, target: workout.target } : { done: 0, target: 0 },
    ...(dayType === 'rest' ? { walk: walkProgress(cardioMinutes) } : { cardio: cardioProgress(cardioMinutes) }),
  }
  return {
    progress,
    ...(workout && isMuscleDay(workout.day) ? { workoutDay: workout.day } : {}),
    doneDays: muscleDaysDone(input).filter(isMuscleDay),
  }
}

// true when the fresh pair should replace the stored one: its share is at
// least as high (whole-number cross-multiplication; ties go to fresh so a plan
// change before training shows at once), and an empty plan (target 0) never
// replaces a real target.
function freshWins(stored: Progress, fresh: Progress): boolean {
  if (fresh.target <= 0) {
    return stored.target <= 0
  }
  if (stored.target <= 0) {
    return true
  }
  const credited = (p: Progress) => Math.min(whole(p.done), p.target)
  return credited(fresh) * stored.target >= credited(stored) * fresh.target
}

// The muscle days with at least one set logged today, by each exercise's own
// muscle group (a plan day only holds its own group, so plan edits do not
// matter). groupOf: the exercise's group, or undefined for an unknown id.
export function trainedMuscleDays(
  setsToday: Readonly<Record<string, number>>,
  groupOf: (exerciseId: string) => string | undefined,
): MuscleDay[] {
  const trained = new Set<string>()
  for (const [id, count] of Object.entries(setsToday)) {
    if (whole(count) > 0) {
      const group = groupOf(id)
      if (group !== undefined) {
        trained.add(group)
      }
    }
  }
  return MUSCLE_DAYS.filter((day) => trained.has(day))
}

// HIGH-WATER MARK for the day that is still open: what it has achieved only
// goes up. Plan edits and deleted sets never lower it. Per quest the best share
// seen is kept (cardio and walk: the most minutes); a muscle day that reached
// 80 % on this date stays in doneDays. Closed days never pass through here.
// trainedDays (optional): the muscle days that still have sets today. A banked
// muscle day whose sets were ALL deleted is dropped (its workout credit and its
// doneDays entry); a partial deletion keeps it. Left out: no such check.
export function bankDay(
  previous: Pick<QuestDay, 'progress' | 'workoutDay' | 'doneDays'> | undefined,
  fresh: DayFacts,
  trainedDays?: readonly MuscleDay[],
): DayFacts {
  const stillTrained = (day: MuscleDay) => trainedDays === undefined || trainedDays.includes(day)
  if (previous) {
    const dropWorkout = previous.workoutDay !== undefined && !stillTrained(previous.workoutDay)
    const { workout: storedWorkout, ...otherProgress } = previous.progress
    previous = {
      progress: dropWorkout ? otherProgress : { ...otherProgress, ...(storedWorkout ? { workout: storedWorkout } : {}) },
      ...(dropWorkout || previous.workoutDay === undefined ? {} : { workoutDay: previous.workoutDay }),
      doneDays: (previous.doneDays ?? []).filter(stillTrained),
    }
  }
  if (!previous) {
    return {
      progress: { ...fresh.progress },
      ...(fresh.workoutDay !== undefined ? { workoutDay: fresh.workoutDay } : {}),
      doneDays: [...fresh.doneDays],
    }
  }
  const progress: DayProgress = {}
  let workoutFromFresh = true
  for (const id of ALL_QUEST_IDS) {
    const stored = previous.progress[id]
    const now = fresh.progress[id]
    if (stored && now) {
      const useFresh = freshWins(stored, now)
      progress[id] = useFresh ? { ...now } : { ...stored }
      if (id === 'workout') {
        workoutFromFresh = useFresh
      }
    } else if (now) {
      progress[id] = { ...now }
    } else if (stored) {
      progress[id] = { ...stored }
      if (id === 'workout') {
        workoutFromFresh = false
      }
    }
  }
  const workoutDay = workoutFromFresh ? fresh.workoutDay : (previous.workoutDay ?? fresh.workoutDay)
  const done = new Set<MuscleDay>([...(previous.doneDays ?? []), ...fresh.doneDays])
  return {
    progress,
    ...(workoutDay !== undefined ? { workoutDay } : {}),
    doneDays: MUSCLE_DAYS.filter((day) => done.has(day)),
  }
}

// ---- Rewards and the DONE threshold (whole numbers only) ----

function atLeastShare(p: Progress, share: { num: number; den: number }): boolean {
  return p.target > 0 && Math.min(p.done, p.target) * share.den >= share.num * p.target
}

export function isComplete(p: Progress): boolean {
  return p.target > 0 && p.done >= p.target
}

// The workout keeps the streak from 80 %.
export function isWorkoutDone(p: Progress | undefined): boolean {
  return p !== undefined && atLeastShare(p, QUEST_RULES.doneShare)
}

// floor(full x done / target), full at 100 %, 0 below 50 %.
export function questXp(id: QuestId, p: Progress): number {
  const full = QUEST_RULES.reward[id]
  if (p.target <= 0) {
    return 0
  }
  if (isComplete(p)) {
    return full
  }
  if (!atLeastShare(p, QUEST_RULES.partialShare)) {
    return 0
  }
  return Math.floor((full * Math.min(p.done, p.target)) / p.target)
}

export function workoutQuestXp(p: Progress): number {
  return questXp('workout', p)
}

export function cardioQuestXp(minutes: number): number {
  return questXp('cardio', cardioProgress(minutes))
}

export function walkQuestXp(minutes: number): number {
  return questXp('walk', walkProgress(minutes))
}

// One closed day's result: done > paused > restday > notdone. A finished
// workout wins over a pause and over a scheduled rest day.
export function dayResult(day: Pick<QuestDay, 'progress' | 'paused' | 'scheduled'>): DayResult {
  if (isWorkoutDone(day.progress.workout)) {
    return 'done'
  }
  if (day.paused) {
    return 'paused'
  }
  return day.scheduled === 'rest' ? 'restday' : 'notdone'
}

export function questKey(id: QuestId, localDate: string): string {
  return `quest:${id}:${localDate}`
}

// TODAY (still open): only quests at 100 % pay at once.
export function openDayAwards(
  localDate: string,
  progress: DayProgress,
  quests: readonly QuestId[] = DAILY_QUESTS,
): QuestAward[] {
  const awards: QuestAward[] = []
  for (const id of quests) {
    const p = progress[id]
    if (p && isComplete(p)) {
      awards.push({ key: questKey(id, localDate), localDate, xp: QUEST_RULES.reward[id], physical: true })
    }
  }
  return awards
}

// A day that has just CLOSED: every quest of that day pays its (partial) reward once.
export function closeDayAwards(
  localDate: string,
  progress: DayProgress,
  quests: readonly QuestId[] = DAILY_QUESTS,
): QuestAward[] {
  const awards: QuestAward[] = []
  for (const id of quests) {
    const p = progress[id]
    const xp = p ? questXp(id, p) : 0
    if (xp > 0) {
      awards.push({ key: questKey(id, localDate), localDate, xp, physical: true })
    }
  }
  return awards
}

// Idempotency: drops every candidate whose key was already paid (or repeats).
export function newAwards(candidates: readonly QuestAward[], paidKeys: ReadonlySet<string>): QuestAward[] {
  const seen = new Set(paidKeys)
  const result: QuestAward[] = []
  for (const award of candidates) {
    if (!seen.has(award.key)) {
      seen.add(award.key)
      result.push(award)
    }
  }
  return result
}

// ---- Dates ('YYYY-MM-DD'; day arithmetic in UTC, so no daylight-saving errors) ----

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 86_400_000

function utcDay(date: string): number | null {
  const match = DATE_PATTERN.exec(date)
  if (!match) {
    return null
  }
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

function formatUtc(time: number): string {
  const d = new Date(time)
  const month = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${d.getUTCFullYear()}-${month}-${day}`
}

export function addDays(date: string, days: number): string {
  const t = utcDay(date)
  return t === null ? date : formatUtc(t + days * DAY_MS)
}

// Whole days from a to b (b later = positive). 0 for an invalid date.
export function dayDiff(a: string, b: string): number {
  const ta = utcDay(a)
  const tb = utcDay(b)
  return ta === null || tb === null ? 0 : Math.round((tb - ta) / DAY_MS)
}

// Every date from start up to (not including) end, in order.
export function daysBetween(start: string, endExclusive: string): string[] {
  const from = utcDay(start)
  const to = utcDay(endExclusive)
  const result: string[] = []
  if (from === null || to === null) {
    return result
  }
  for (let t = from; t < to && result.length < 100_000; t += DAY_MS) {
    result.push(formatUtc(t))
  }
  return result
}

// Monday = 0 ... Sunday = 6. 0 for an invalid date.
export function weekdayIndex(date: string): number {
  const t = utcDay(date)
  return t === null ? 0 : (new Date(t).getUTCDay() + 6) % 7
}

// The Monday of the week that holds this date (weeks run Monday to Sunday).
export function weekStart(date: string): string {
  return addDays(date, -weekdayIndex(date))
}

// What the schedule says for this date.
export function scheduledFor(date: string, schedule: readonly ScheduleDay[]): ScheduleDay {
  return normalizeSchedule(schedule)[weekdayIndex(date)]
}

// Local midnight at the start of a date, in epoch ms (the device's time zone).
export function localDayStart(date: string): number | null {
  const match = DATE_PATTERN.exec(date)
  if (!match) {
    return null
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime()
}

// A day the app was never opened: was it paused? It counts as normal ONLY if
// the state is normal now and has not changed since before that day began;
// anything that cannot be proven normal is protected. 'unknown' = health not
// readable: do not close the day yet.
export function missedDayPaused(
  date: string,
  health: { ready: boolean; state: string; changedAt: number | null },
): boolean | 'unknown' {
  if (!health.ready) {
    return 'unknown'
  }
  if (health.state !== 'normal') {
    return true
  }
  if (health.changedAt === null) {
    return false
  }
  const start = localDayStart(date)
  return start === null || health.changedAt > start
}

// ---- The streak (a pure fold over CLOSED days, oldest first) ----

export interface StreakState {
  count: number
  longest: number
  shields: number
  lastRestDate: string | null // the last UNPLANNED rest (the allowance)
  outcomes: DayOutcome[]
  milestones: QuestAward[] // every milestone reached, each key once
}

export function milestoneKey(days: number): string {
  return `streak:${days}`
}

export function foldStreak(days: readonly { date: string; result: DayResult }[]): StreakState {
  let count = 0
  let longest = 0
  let shields = 0
  let lastRestDate: string | null = null
  const outcomes: DayOutcome[] = []
  const milestones: QuestAward[] = []
  const reached = new Set<string>()

  for (const { date, result } of days) {
    if (result === 'done') {
      count += 1
      if (count % QUEST_RULES.shieldEvery === 0) {
        shields = Math.min(QUEST_RULES.maxShields, shields + 1)
      }
      for (const m of QUEST_RULES.milestones) {
        const key = milestoneKey(m.days)
        if (count === m.days && !reached.has(key)) {
          reached.add(key)
          milestones.push({ key, localDate: date, xp: m.xp, physical: false })
        }
      }
      longest = Math.max(longest, count)
      outcomes.push('kept')
    } else if (result === 'paused') {
      outcomes.push('protected')
    } else if (result === 'restday') {
      // A scheduled rest day: protected, and it never uses the allowance.
      outcomes.push('restday')
    } else if (lastRestDate === null || dayDiff(lastRestDate, date) >= QUEST_RULES.restWindowDays) {
      lastRestDate = date
      outcomes.push('rest')
    } else if (shields > 0) {
      shields -= 1
      outcomes.push('shield')
    } else {
      count = 0
      shields = 0
      outcomes.push('reset')
    }
  }
  return { count, longest, shields, lastRestDate, outcomes, milestones }
}

// True if an unplanned not-done `date` would be a free REST day.
export function restAvailableOn(date: string, lastRestDate: string | null): boolean {
  return lastRestDate === null || dayDiff(lastRestDate, date) >= QUEST_RULES.restWindowDays
}

// The next milestone above the current count, or null after the last one.
export function nextMilestone(count: number): { days: number; xp: number } | null {
  return QUEST_RULES.milestones.find((m) => m.days > count) ?? null
}

// ---- The weekly must-do (Monday to Sunday) ----

export type WeekDayRecord = Pick<QuestDay, 'localDate' | 'progress' | 'paused' | 'scheduled' | 'doneDays'>

export interface WeekStatus {
  monday: string
  // 'none': nothing is required this week (everything paused): no quest at all.
  status: 'met' | 'open' | 'none'
  muscleDays: { done: number; required: number; days: string[] }
  cardio: { counted: number; target: number }
  walk: { required: boolean; done: boolean }
}

// The must-do of the week starting `monday`. `days` = the stored records (any
// order; other weeks are ignored). Future days of the week use the current
// schedule and count as available. Past days with no record count as paused
// (before the feature started, or not provable): they lower what is required.
export function weekStatus(
  monday: string,
  days: readonly WeekDayRecord[],
  scheduleNow: readonly ScheduleDay[],
  today: string,
): WeekStatus {
  const byDate = new Map(days.map((day) => [day.localDate, day]))
  const schedule = normalizeSchedule(scheduleNow)
  const done = new Set<string>()
  let trainingDays = 0
  let cardioCounted = 0
  let walkRequired = false
  let walkDone = false

  for (let i = 0; i < 7; i += 1) {
    const date = addDays(monday, i)
    const record = byDate.get(date)
    for (const day of record?.doneDays ?? []) {
      if (isMuscleDay(day)) {
        done.add(day)
      }
    }
    let scheduled: ScheduleDay
    let paused: boolean
    if (record) {
      scheduled = record.scheduled ?? 'chest' // older rows: a training day
      paused = record.paused
    } else if (date >= today) {
      scheduled = schedule[i]
      paused = false
    } else {
      continue // a past day with no record: treated as paused
    }
    if (scheduled === 'rest') {
      walkRequired = walkRequired || !paused
      const walk = record?.progress.walk
      walkDone = walkDone || (walk !== undefined && isComplete(walk))
    } else {
      if (!paused) {
        trainingDays += 1
      }
      cardioCounted += Math.min(whole(record?.progress.cardio?.done), QUEST_RULES.weeklyCardio.countedPerDay)
    }
  }

  const baseRequired = Math.min(trainingDays, MUSCLE_DAYS.length)
  const target = trainingDays * QUEST_RULES.weeklyCardio.neededPerDay
  const doneList = MUSCLE_DAYS.filter((day) => done.has(day))
  let status: WeekStatus['status'] = 'open'
  if (trainingDays === 0 && !walkRequired) {
    status = 'none'
  } else if (doneList.length >= baseRequired && cardioCounted >= target && (!walkRequired || walkDone)) {
    status = 'met'
  }
  // Work on a paused day can lift the shown requirement up to what was done,
  // never above it; it never changes whether the week is met (done >= the
  // larger of the two is true exactly when done >= baseRequired).
  const required = Math.max(baseRequired, doneList.length)
  return {
    monday,
    status,
    muscleDays: { done: doneList.length, required, days: doneList },
    cardio: { counted: cardioCounted, target },
    walk: { required: walkRequired, done: walkDone },
  }
}

export function weekKey(monday: string): string {
  return `week:${monday}`
}

// The weekly bonus, once met. Its date: today while the week is running,
// otherwise the week's Sunday (paid when the app returns). Always inside the week.
export function weekAward(monday: string, met: boolean, today: string): QuestAward | null {
  if (!met) {
    return null
  }
  const sunday = addDays(monday, 6)
  const localDate = today >= monday && today <= sunday ? today : sunday
  return { key: weekKey(monday), localDate, xp: QUEST_RULES.weeklyReward, physical: true }
}

// ---- Backup checks (pure) ----

const QUEST_KEY_PATTERN = /^quest:(workout|cardio|walk):(\d{4}-\d{2}-\d{2})$/
const WEEK_KEY_PATTERN = /^week:(\d{4}-\d{2}-\d{2})$/

export interface QuestKeyMeaning {
  kind: 'quest' | 'week' | 'streak'
  id: QuestId | null // the daily quest (kind 'quest' only)
  date: string | null // the quest's day, or the week's Monday; null for milestones
  physical: boolean // true: Physical XP too
}

// What a quest ledger key means, or null if it is not a known key.
export function parseQuestKey(key: unknown): QuestKeyMeaning | null {
  if (typeof key !== 'string') {
    return null
  }
  const quest = QUEST_KEY_PATTERN.exec(key)
  if (quest) {
    return { kind: 'quest', id: quest[1] as QuestId, date: quest[2], physical: true }
  }
  const week = WEEK_KEY_PATTERN.exec(key)
  if (week) {
    return { kind: 'week', id: null, date: week[1], physical: true }
  }
  if (QUEST_RULES.milestones.some((m) => key === milestoneKey(m.days))) {
    return { kind: 'streak', id: null, date: null, physical: false }
  }
  return null
}
