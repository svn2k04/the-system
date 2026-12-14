import { create } from 'zustand'
import { EXERCISES_BY_ID } from '../data'
import {
  QUEST_RULES,
  addDays,
  bankDay,
  cardioProgress,
  closeDayAwards,
  dayFacts,
  dayResult,
  dayTypeOf,
  daysBetween,
  foldStreak,
  generateDailyQuests,
  isTargetSets,
  isWorkoutDone,
  missedDayPaused,
  newAwards,
  normalizeSchedule,
  openDayAwards,
  physicalAllowed,
  planDayProgress,
  questsForDay,
  restAvailableOn,
  scheduledFor,
  trainedMuscleDays,
  walkProgress,
  weekAward,
  weekStart,
  weekStatus,
  workoutProgress,
  workoutQuestXp,
} from '../engine/quests'
import type {
  DayFacts,
  DayType,
  Progress,
  QuestAward,
  QuestDay,
  QuestId,
  ScheduleDay,
  StreakState,
  WeekStatus,
  WorkoutInput,
} from '../engine/quests'
import { db } from '../storage/db'
import type { HealthState } from '../storage/db'
import { toLocalDate } from '../storage/logRules'
import { PLAN_DAYS } from '../storage/planRules'
import { useHealthStore } from './healthStore'
import { useProfileStore } from './profileStore'

// Daily quests, the weekday schedule, the streak, shields and the weekly
// must-do (batches 3a and 3b-1). The rules are pure (engine/quests.ts); this
// store reads the data, closes finished days and pays quest XP, all in ONE
// transaction. Payments are idempotent: the database's unique questKey index
// refuses a second payment of the same key, so a quest can never be paid
// twice. Nothing here deducts XP.

type Status = 'loading' | 'ready' | 'error'

const HEALTH_ID = 1
const PROFILE_ID = 1
const RECENT_DAYS = 7 // closed days shown under SKIPPED, and recent payouts

export interface QuestPayout {
  key: string
  localDate: string // the quest's own day (a week: a day inside it)
  xp: number
  loggedAt: number // when it was paid
}

// One row of TODAY'S SESSION (the scheduled day's checklist).
export interface SessionItem {
  exerciseId: string // 'cardio' for the cardio row
  section: 'muscle' | 'forearms' | 'abs' | 'cardio'
  done: number // sets logged today (cardio: minutes)
  target: number // target sets (cardio: minutes)
}

export type WeekCellState = 'done' | 'partial' | 'missed' | 'rest' | 'protected' | 'open' | 'upcoming'

export interface WeekCell {
  date: string
  scheduled: ScheduleDay
  state: WeekCellState
  isToday: boolean
  walked: boolean // a rest day with the walk complete
}

export interface QuestView {
  today: string
  healthReadable: boolean
  physical: boolean // health readable AND 'normal' now
  scheduled: ScheduleDay // today's schedule
  dayType: DayType
  quests: QuestId[] // today's quests (empty when physical quests are paused)
  // workout, doneDays, cardio, walk: today's BANKED results (they only go up).
  workout: ({ day: string } & Progress) | null // the credited (best-matching) day; null = no plan
  scheduledWorkout: ({ day: string } & Progress) | null // the scheduled day's own progress (live)
  session: SessionItem[] // the scheduled day's checklist, live (empty on a rest day)
  doneDays: string[] // muscle days that reached 80 % today
  cardio: Progress
  walk: Progress
  // The same numbers from the current plan and sets (can be lower than banked).
  live: { workout: ({ day: string } & Progress) | null; cardio: Progress; walk: Progress }
  todayPaused: boolean // today is protected (health was not normal at some point)
  clockBehind: boolean // device date is not after the last closed day
  recent: QuestDay[] // closed days, newest first
  payouts: QuestPayout[] // quest payments of the last days, newest first
  streak: StreakState
  restAvailable: boolean // an unplanned not-done today would be a free REST day
  week: WeekCell[] // Monday to Sunday of this week
  weekly: WeekStatus
}

interface QuestStoreState {
  status: Status
  errorMessage: string | null
  view: QuestView | null
  sync: () => Promise<void>
}

// Runs syncs one at a time.
let queue: Promise<unknown> = Promise.resolve()
function runInQueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task, task)
  queue = result.catch(() => undefined)
  return result
}

function isWholeXp(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

// A quest payment as a ledger row. The quest's OWN day is its localDate.
function awardRow(award: QuestAward, loggedAt: number) {
  return {
    loggedAt,
    localDate: award.localDate,
    source: 'quest' as const,
    questKey: award.key,
    questXp: award.xp,
    setId: null,
    exerciseId: null,
    group: null,
    setXp: 0,
    exerciseXp: 0,
    workoutXp: 0,
    cardioXp: 0,
    prXp: 0,
    hunter: award.xp,
    physical: award.physical ? award.xp : 0,
  }
}

// One day of the week strip.
function weekCell(date: string, record: QuestDay | undefined, scheduleNow: ScheduleDay[], today: string): WeekCell {
  const isToday = date === today
  const scheduled = record?.scheduled ?? scheduledFor(date, scheduleNow)
  const rest = scheduled === 'rest'
  const walk = record?.progress.walk
  const walked = rest && walk !== undefined && walk.target > 0 && walk.done >= walk.target
  let state: WeekCellState
  if (date > today) {
    state = 'upcoming'
  } else if (!record) {
    state = 'protected' // a past day the app never saw: never counted against you
  } else if (isWorkoutDone(record.progress.workout)) {
    state = 'done'
  } else if (record.paused) {
    state = 'protected'
  } else if (rest) {
    state = 'rest'
  } else if (record.progress.workout && workoutQuestXp(record.progress.workout) > 0) {
    state = 'partial'
  } else {
    state = isToday ? 'open' : 'missed'
  }
  return { date, scheduled, state, isToday, walked }
}

interface SyncResult {
  view: QuestView
  paid: number // payments written by this sync
}

async function syncOnce(): Promise<SyncResult> {
  return db.transaction(
    'rw',
    [db.health, db.plans, db.sets, db.profile, db.xpAwards, db.questDays],
    async (): Promise<SyncResult> => {
      const now = Date.now()
      const today = toLocalDate(now)

      // HEALTH SAFETY RULE: only a readable 'normal' state allows physical quests.
      let healthReadable = true
      let state: HealthState = 'normal'
      let changedAt: number | null = null
      try {
        const record = await db.health.get(HEALTH_ID)
        // No record means no restriction was ever declared (same as healthStore).
        state = record?.state ?? 'normal'
        changedAt = record?.changedAt ?? null
      } catch {
        healthReadable = false
      }
      const health = { ready: healthReadable, state, changedAt }
      const physical = physicalAllowed(health)

      // The XP totals must be readable whole numbers. Never "repaired": throwing
      // rolls the whole sync back, so nothing is half-written.
      const profile = await db.profile.get(PROFILE_ID)
      if (profile && (!isWholeXp(profile.hunterXp) || !isWholeXp(profile.physicalXp))) {
        throw new Error('Could not read your hunter profile, so the quests were not updated.')
      }
      const schedule = normalizeSchedule(profile?.weekSchedule)
      const scheduled = scheduledFor(today, schedule)
      const dayType = dayTypeOf(scheduled)

      // Today's progress, from the logged sets (a deleted set no longer counts).
      const plans = await db.plans.toArray()
      const todaySets = await db.sets.where('localDate').equals(today).toArray()
      const setsToday: Record<string, number> = {}
      let cardioMinutes = 0
      for (const set of todaySets) {
        const exercise = EXERCISES_BY_ID.get(set.exerciseId)
        if (exercise?.kind === 'cardio') {
          cardioMinutes += set.minutes ?? 0
        } else {
          setsToday[set.exerciseId] = (setsToday[set.exerciseId] ?? 0) + 1
        }
      }
      const planIds = (day: string) => plans.find((plan) => plan.day === day)?.exerciseIds ?? []
      const targets: Record<string, number> = {}
      for (const plan of plans) {
        Object.assign(targets, plan.targetSets ?? {})
      }
      const dailyIds = planIds('daily')
      const input: WorkoutInput = {
        muscleDays: PLAN_DAYS.filter((day) => day !== 'daily').map((day) => ({
          day,
          exerciseIds: planIds(day),
        })),
        dailyStrengthIds: dailyIds.filter((id) => EXERCISES_BY_ID.get(id)?.kind !== 'cardio'),
        setsToday,
        targetFor: (id) => targets[id],
      }
      // LIVE values (the current plan and today's sets). The stored day keeps
      // the best of them (high-water mark, see bankDay).
      const workout = workoutProgress(input)
      const scheduledWorkout = scheduled === 'rest' ? null : planDayProgress(input, scheduled)
      const cardio = cardioProgress(cardioMinutes)
      const walk = walkProgress(cardioMinutes)
      const fresh = dayFacts(input, cardioMinutes, dayType)

      // TODAY'S SESSION: the scheduled day, then forearms, abs and cardio.
      const targetOf = (id: string) => (isTargetSets(targets[id]) ? targets[id] : QUEST_RULES.defaultTargetSets)
      const session: SessionItem[] = []
      if (scheduled !== 'rest') {
        for (const id of planIds(scheduled)) {
          session.push({ exerciseId: id, section: 'muscle', done: setsToday[id] ?? 0, target: targetOf(id) })
        }
        for (const section of ['forearms', 'abs'] as const) {
          for (const id of dailyIds.filter((d) => EXERCISES_BY_ID.get(d)?.group === section)) {
            session.push({ exerciseId: id, section, done: setsToday[id] ?? 0, target: targetOf(id) })
          }
        }
        session.push({ exerciseId: 'cardio', section: 'cardio', done: cardio.done, target: cardio.target })
      }

      // Stored days, oldest first (primary key order).
      const stored = await db.questDays.toArray()
      const lastClosed = [...stored].reverse().find((day) => day.closedAt !== null)?.localDate ?? null
      const clockBehind = lastClosed !== null && today <= lastClosed

      let days = stored
      const candidates: QuestAward[] = []
      const previous = stored.find((day) => day.localDate === today)
      // What today has achieved, as shown: the stored record when nothing can
      // be written (or the live values when there is none yet).
      let banked: DayFacts = previous
        ? { progress: previous.progress, workoutDay: previous.workoutDay, doneDays: previous.doneDays ?? [] }
        : fresh
      // Nothing is written while health cannot be read (no day may close on a
      // guess), while the device date is not after the last closed day, or
      // before a hunter profile exists.
      const canWrite = healthReadable && !clockBehind && profile !== undefined
      if (canWrite) {
        // HIGH-WATER MARK: today's open record only ever goes up (plan edits
        // and deleted sets never lower it). Closed days are never re-read here.
        // A banked muscle day whose sets were ALL deleted is dropped. The group
        // comes from the library (each exercise's own group), never the plan.
        const trained = trainedMuscleDays(setsToday, (id) => EXERCISES_BY_ID.get(id)?.group)
        banked = bankDay(previous && previous.closedAt === null ? previous : undefined, fresh, trained)
        const todayRecord: QuestDay = {
          localDate: today,
          progress: banked.progress,
          paused: (previous?.paused ?? false) || !physical,
          closedAt: null,
          scheduled,
          ...(banked.workoutDay !== undefined ? { workoutDay: banked.workoutDay } : {}),
          doneDays: banked.doneDays,
        }

        // Close every day before today, in order, with its frozen schedule.
        // Days the app was never opened get a closed record too (protected
        // unless provably normal).
        const firstDate = stored.length > 0 ? stored[0].localDate : today
        const byDate = new Map(stored.map((day) => [day.localDate, day]))
        const closing: QuestDay[] = []
        for (const date of daysBetween(firstDate, today)) {
          const day = byDate.get(date)
          if (day && day.closedAt !== null) {
            continue
          }
          if (day) {
            const frozen: QuestDay = { ...day, scheduled: day.scheduled ?? scheduledFor(date, schedule), closedAt: now }
            closing.push(frozen)
            candidates.push(...closeDayAwards(date, day.progress, questsForDay(dayTypeOf(frozen.scheduled))))
          } else {
            closing.push({
              localDate: date,
              progress: {},
              paused: missedDayPaused(date, health) !== false,
              closedAt: now,
              scheduled: scheduledFor(date, schedule),
            })
          }
        }
        await db.questDays.bulkPut([...closing, todayRecord])
        for (const day of [...closing, todayRecord]) {
          byDate.set(day.localDate, day)
        }
        days = [...byDate.values()].sort((a, b) => (a.localDate < b.localDate ? -1 : 1))
        // Today's quests that reached 100 % pay at once (the rest at day close).
        candidates.push(...openDayAwards(today, banked.progress, questsForDay(dayType)))

        // Weekly must-do: every week from the first quest day's week to this one.
        if (days.length > 0) {
          for (let monday = weekStart(days[0].localDate); monday <= today; monday = addDays(monday, 7)) {
            const status = weekStatus(monday, days, schedule, today)
            const award = weekAward(monday, status.status === 'met', today)
            if (award) {
              candidates.push(award)
            }
          }
        }
      }

      const closed = days.filter((day) => day.closedAt !== null)
      const streak = foldStreak(closed.map((day) => ({ date: day.localDate, result: dayResult(day) })))

      let paid = 0
      if (canWrite && profile) {
        candidates.push(...streak.milestones)
        const keys = candidates.map((award) => award.key)
        const alreadyPaid =
          keys.length === 0 ? [] : await db.xpAwards.where('questKey').anyOf(keys).toArray()
        const toPay = newAwards(candidates, new Set(alreadyPaid.map((row) => row.questKey ?? '')))
        if (toPay.length > 0) {
          let hunter = 0
          let physicalXp = 0
          for (const award of toPay) {
            const row = awardRow(award, now)
            // The unique questKey index refuses a repeat: the transaction then rolls back.
            await db.xpAwards.add(row)
            hunter += row.hunter
            physicalXp += row.physical
          }
          // Only ever ADDS whole numbers.
          await db.profile.update(PROFILE_ID, {
            hunterXp: profile.hunterXp + hunter,
            physicalXp: profile.physicalXp + physicalXp,
          })
          paid = toPay.length
        }
      }

      const since = addDays(today, -(RECENT_DAYS + 1))
      const payoutRows = await db.xpAwards
        .where('localDate')
        .between(since, today, true, true)
        .filter((row) => row.source === 'quest')
        .toArray()
      const todayRecord = days.find((day) => day.localDate === today)
      // The banked workout as a card value; its day is the banked credit.
      const bankedPair = banked.progress.workout
      const bankedWorkout =
        bankedPair && bankedPair.target > 0
          ? { day: banked.workoutDay ?? workout?.day ?? String(scheduled), ...bankedPair }
          : workout
      const monday = weekStart(today)
      const byDate = new Map(days.map((day) => [day.localDate, day]))
      const week = Array.from({ length: 7 }, (_, i) => {
        const date = addDays(monday, i)
        return weekCell(date, byDate.get(date), schedule, today)
      })

      return {
        paid,
        view: {
          today,
          healthReadable,
          physical,
          scheduled,
          dayType,
          quests: generateDailyQuests(health, dayType),
          workout: bankedWorkout,
          scheduledWorkout,
          session,
          doneDays: banked.doneDays,
          cardio: banked.progress.cardio ?? cardio,
          walk: banked.progress.walk ?? walk,
          live: { workout, cardio, walk },
          todayPaused: todayRecord?.paused ?? !physical,
          clockBehind,
          recent: closed.slice(-RECENT_DAYS).reverse(),
          payouts: payoutRows
            .map((row) => ({
              key: row.questKey ?? '',
              localDate: row.localDate,
              xp: row.questXp ?? row.hunter,
              loggedAt: row.loggedAt,
            }))
            .sort((a, b) => b.loggedAt - a.loggedAt),
          streak,
          restAvailable: restAvailableOn(today, streak.lastRestDate),
          week,
          weekly: weekStatus(monday, days, schedule, today),
        },
      }
    },
  )
}

export const useQuestStore = create<QuestStoreState>((set) => ({
  status: 'loading',
  errorMessage: null,
  view: null,

  sync: () =>
    runInQueue(async () => {
      let result: SyncResult
      try {
        result = await syncOnce()
      } catch (error) {
        set({ status: 'error', errorMessage: 'Could not update the quests: ' + String(error) })
        return
      }
      set({ status: 'ready', errorMessage: null, view: result.view })
      if (result.paid > 0) {
        // The header and STATUS read the profile store: reload it from the database.
        await useProfileStore.getState().load()
      }
    }),
}))

// A health change (chosen by the user in MORE) updates today's quests at once:
// physical quests become PAUSED and today is protected.
useHealthStore.subscribe((next, prev) => {
  if (next.state !== prev.state || next.status !== prev.status) {
    void useQuestStore.getState().sync()
  }
})
