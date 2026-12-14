import { create } from 'zustand'
import { EXERCISES_BY_ID } from '../data'
import {
  addDays,
  cardioProgress,
  closeDayAwards,
  dayResult,
  daysBetween,
  foldStreak,
  generateDailyQuests,
  missedDayPaused,
  newAwards,
  openDayAwards,
  physicalAllowed,
  restAvailableOn,
  workoutProgress,
} from '../engine/quests'
import type { DayProgress, Progress, QuestAward, QuestDay, QuestId, StreakState } from '../engine/quests'
import { db } from '../storage/db'
import type { HealthState } from '../storage/db'
import { toLocalDate } from '../storage/logRules'
import { PLAN_DAYS } from '../storage/planRules'
import { useHealthStore } from './healthStore'
import { useProfileStore } from './profileStore'

// Daily quests, the streak and shields (batch 3a). The rules are pure
// (engine/quests.ts); this store reads the data, closes finished days and pays
// quest XP, all in ONE transaction. Payments are idempotent: the database's
// unique questKey index refuses a second payment of the same key, so a quest
// can never be paid twice. Nothing here deducts XP.

type Status = 'loading' | 'ready' | 'error'

const HEALTH_ID = 1
const PROFILE_ID = 1
const RECENT_DAYS = 7 // closed days shown under SKIPPED, and recent payouts

export interface QuestPayout {
  key: string
  localDate: string // the quest's own day
  xp: number
  loggedAt: number // when it was paid
}

export interface QuestView {
  today: string
  healthReadable: boolean
  physical: boolean // health readable AND 'normal' now
  quests: QuestId[] // today's quests (empty when physical quests are paused)
  workout: ({ day: string } & Progress) | null // null = no plan day has exercises
  cardio: Progress
  todayPaused: boolean // today is protected (health was not normal at some point)
  clockBehind: boolean // device date is not after the last closed day
  recent: QuestDay[] // closed days, newest first
  payouts: QuestPayout[] // quest payments of the last days, newest first
  streak: StreakState
  restAvailable: boolean // a not-done today would be a free REST day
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
      const workout = workoutProgress({
        muscleDays: PLAN_DAYS.filter((day) => day !== 'daily').map((day) => ({
          day,
          exerciseIds: planIds(day),
        })),
        dailyStrengthIds: planIds('daily').filter((id) => EXERCISES_BY_ID.get(id)?.kind !== 'cardio'),
        setsToday,
      })
      const cardio = cardioProgress(cardioMinutes)
      const todayProgress: DayProgress = {
        workout: workout ? { done: workout.done, target: workout.target } : { done: 0, target: 0 },
        cardio,
      }

      // Stored days, oldest first (primary key order).
      const stored = await db.questDays.toArray()
      const lastClosed = [...stored].reverse().find((day) => day.closedAt !== null)?.localDate ?? null
      const clockBehind = lastClosed !== null && today <= lastClosed

      // The XP totals must be readable whole numbers. Never "repaired": throwing
      // rolls the whole sync back, so nothing is half-written.
      const profile = await db.profile.get(PROFILE_ID)
      if (profile && (!isWholeXp(profile.hunterXp) || !isWholeXp(profile.physicalXp))) {
        throw new Error('Could not read your hunter profile, so the quests were not updated.')
      }

      let days = stored
      const candidates: QuestAward[] = []
      // Nothing is written while health cannot be read (no day may close on a
      // guess), while the device date is not after the last closed day, or
      // before a hunter profile exists.
      const canWrite = healthReadable && !clockBehind && profile !== undefined
      if (canWrite) {
        const previous = stored.find((day) => day.localDate === today)
        const todayRecord: QuestDay = {
          localDate: today,
          progress: todayProgress,
          paused: (previous?.paused ?? false) || !physical,
          closedAt: null,
        }

        // Close every day before today, in order. Days the app was never
        // opened get a closed record too (protected unless provably normal).
        const firstDate = stored.length > 0 ? stored[0].localDate : today
        const byDate = new Map(stored.map((day) => [day.localDate, day]))
        const closing: QuestDay[] = []
        for (const date of daysBetween(firstDate, today)) {
          const day = byDate.get(date)
          if (day && day.closedAt !== null) {
            continue
          }
          if (day) {
            closing.push({ ...day, closedAt: now })
            candidates.push(...closeDayAwards(date, day.progress))
          } else {
            closing.push({ localDate: date, progress: {}, paused: missedDayPaused(date, health) !== false, closedAt: now })
          }
        }
        await db.questDays.bulkPut([...closing, todayRecord])
        for (const day of [...closing, todayRecord]) {
          byDate.set(day.localDate, day)
        }
        days = [...byDate.values()].sort((a, b) => (a.localDate < b.localDate ? -1 : 1))
        // Today's quests that reached 100 % pay at once (the rest at day close).
        candidates.push(...openDayAwards(today, todayProgress))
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

      return {
        paid,
        view: {
          today,
          healthReadable,
          physical,
          quests: generateDailyQuests(health),
          workout,
          cardio,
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
