// Daily quests, the streak and shields. PURE: no React, no database, no writes.
//
// PROVISIONAL GAME DESIGN: every number in QUEST_RULES is a first proposal and
// may be tuned. Tune it here only, and record every change in the project docs.
//
// Principles: consistency over intensity; rest and recovery never cost
// anything; quests come from real logged data; nothing is punished; no XP is
// ever deducted. All maths is in WHOLE NUMBERS (no float comparisons).

export type QuestId = 'workout' | 'cardio'

// The quests of one normal-health day, in display order. Batch 4 adds habit
// quests (sleep, mood, water) as new ids: the per-day progress map needs no
// database change for that.
export const DAILY_QUESTS: readonly QuestId[] = ['workout', 'cardio']

export const QUEST_RULES = {
  // The plan stores no set counts: each planned exercise asks for this many
  // sets, and at most this many count per exercise.
  setsPerExercise: 3,
  cardioTargetMinutes: 30,
  // Full reward at 100 %. Bonus ON TOP of the XP of each logged set.
  reward: { workout: 50, cardio: 15 } satisfies Record<QuestId, number>,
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
  // Automatic rest: at most 1 not-done day in any 7 consecutive days is a
  // protected REST day (matches a 6-day split). Rest never costs anything.
  restWindowDays: 7,
} as const

// Backups are checked against this ceiling: the quest XP of one day (all quests
// plus the largest milestone) must stay below it. NEVER lower it, or older
// genuine backups would be rejected.
export const HIGHEST_QUEST_XP_PER_DAY_EVER = 500

// Upper limit for a stored progress number (minutes in a day).
export const MAX_PROGRESS_VALUE = 1440

// ---- Types ----

// Whole numbers. workout: credited sets / target sets. cardio: minutes / 30.
export interface Progress {
  done: number
  target: number
}

export type DayProgress = Partial<Record<QuestId, Progress>>

// One stored day (database table questDays, key localDate).
export interface QuestDay {
  localDate: string // 'YYYY-MM-DD'
  progress: DayProgress // latest values seen that day
  paused: boolean // health was not ready + normal that day (or not provably normal)
  closedAt: number | null // set once when the day closes; never changed after
}

export type DayResult = 'done' | 'paused' | 'notdone'
export type DayOutcome = 'kept' | 'protected' | 'rest' | 'shield' | 'reset'

export interface QuestAward {
  key: string // idempotency key: one payment per key, ever
  localDate: string // the quest's OWN day (or the day a milestone was reached)
  xp: number // whole number > 0
  physical: boolean // true: also added to Physical Evolution
}

// ---- Small helpers ----

function whole(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

// ---- Generation ----

// Physical quests only with a readable health state that is 'normal'.
export function physicalAllowed(health: { ready: boolean; state: string }): boolean {
  return health.ready && health.state === 'normal'
}

// Today's quests. Deterministic: the same health always gives the same list.
// Restricted, Recovery or an unreadable state: no physical quests (none else yet).
export function generateDailyQuests(health: { ready: boolean; state: string }): QuestId[] {
  return physicalAllowed(health) ? [...DAILY_QUESTS] : []
}

// ---- Progress ----

export interface WorkoutInput {
  // The six muscle days in display order (the 'daily' day is NOT in this list).
  muscleDays: readonly { day: string; exerciseIds: readonly string[] }[]
  // The daily forearm and ab exercises (cardio is its own quest).
  dailyStrengthIds: readonly string[]
  // Sets logged today, per exercise id.
  setsToday: Readonly<Record<string, number>>
}

// The best-matching plan day today: the split is done in any order, so the
// quest follows whichever day is trained. null = no muscle day has exercises.
export function workoutProgress(input: WorkoutInput): ({ day: string } & Progress) | null {
  let best: ({ day: string } & Progress) | null = null
  for (const { day, exerciseIds } of input.muscleDays) {
    if (exerciseIds.length === 0) {
      continue
    }
    const planned = [...new Set([...exerciseIds, ...input.dailyStrengthIds])]
    let done = 0
    for (const id of planned) {
      done += Math.min(whole(input.setsToday[id]), QUEST_RULES.setsPerExercise)
    }
    const target = planned.length * QUEST_RULES.setsPerExercise
    // Strictly better (cross-multiplied, whole numbers): ties keep the first day.
    if (best === null || done * best.target > best.done * target) {
      best = { day, done, target }
    }
  }
  return best
}

export function cardioProgress(minutesToday: number): Progress {
  return {
    done: Math.min(whole(minutesToday), MAX_PROGRESS_VALUE),
    target: QUEST_RULES.cardioTargetMinutes,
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

// One closed day's result. A finished workout wins over a pause.
export function dayResult(day: Pick<QuestDay, 'progress' | 'paused'>): DayResult {
  if (isWorkoutDone(day.progress.workout)) {
    return 'done'
  }
  return day.paused ? 'paused' : 'notdone'
}

export function questKey(id: QuestId, localDate: string): string {
  return `quest:${id}:${localDate}`
}

// TODAY (still open): only quests at 100 % pay at once.
export function openDayAwards(localDate: string, progress: DayProgress): QuestAward[] {
  const awards: QuestAward[] = []
  for (const id of DAILY_QUESTS) {
    const p = progress[id]
    if (p && isComplete(p)) {
      awards.push({ key: questKey(id, localDate), localDate, xp: QUEST_RULES.reward[id], physical: true })
    }
  }
  return awards
}

// A day that has just CLOSED: every quest pays its (partial) reward once.
export function closeDayAwards(localDate: string, progress: DayProgress): QuestAward[] {
  const awards: QuestAward[] = []
  for (const id of DAILY_QUESTS) {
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
  lastRestDate: string | null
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

// True if a not-done `date` would be a free REST day (no rest in the 6 days before).
export function restAvailableOn(date: string, lastRestDate: string | null): boolean {
  return lastRestDate === null || dayDiff(lastRestDate, date) >= QUEST_RULES.restWindowDays
}

// The next milestone above the current count, or null after the last one.
export function nextMilestone(count: number): { days: number; xp: number } | null {
  return QUEST_RULES.milestones.find((m) => m.days > count) ?? null
}

// ---- Backup checks (pure) ----

const QUEST_KEY_PATTERN = /^quest:(workout|cardio):(\d{4}-\d{2}-\d{2})$/

// What a quest ledger key means, or null if it is not a known key.
// date = the quest's day (null for milestones). physical = Physical XP too.
export function parseQuestKey(key: unknown): { date: string | null; physical: boolean } | null {
  if (typeof key !== 'string') {
    return null
  }
  const quest = QUEST_KEY_PATTERN.exec(key)
  if (quest) {
    return { date: quest[2], physical: true }
  }
  if (QUEST_RULES.milestones.some((m) => key === milestoneKey(m.days))) {
    return { date: null, physical: false }
  }
  return null
}
