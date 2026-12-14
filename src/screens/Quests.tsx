import { useEffect, useState } from 'react'
import Collapsible from '../components/Collapsible'
import {
  DAILY_QUESTS,
  QUEST_RULES,
  addDays,
  isComplete,
  isWorkoutDone,
  milestoneKey,
  parseQuestKey,
  questXp,
} from '../engine/quests'
import type { Progress, QuestDay, QuestId } from '../engine/quests'
import { useQuestStore } from '../store/questStore'
import type { QuestPayout, QuestView } from '../store/questStore'
import './Quests.css'

// The QUESTS tab: today's daily quests, the streak and its shields.
// Everything shown comes from the quest store (real logged data). Read only:
// this screen never writes; the store pays quest XP.

type Segment = 'todo' | 'done' | 'skipped'

const SEGMENTS: { id: Segment; label: string }[] = [
  { id: 'todo', label: 'TO-DOS' },
  { id: 'done', label: 'DONE' },
  { id: 'skipped', label: 'SKIPPED' },
]

const QUEST_NAMES: Record<QuestId, string> = { workout: 'WORKOUT', cardio: 'CARDIO' }

const PAUSED_TEXT = 'PHYSICAL QUESTS PAUSED. RECOVERY IS PART OF TRAINING. STREAK PROTECTED.'

// One quest of today, as shown on a card.
interface TodayCard {
  id: QuestId
  detail: string // e.g. 'CHEST DAY · 7 / 9 SETS'
  progress: Progress | null // null = cannot progress (no plan)
  line: string // the reward line (approved wording)
  done: boolean // shown under DONE
}

function percent(p: Progress): number {
  if (p.target <= 0) {
    return 0
  }
  return Math.floor((Math.min(p.done, p.target) * 100) / p.target)
}

// The approved card wording.
function rewardLine(id: QuestId, p: Progress): string {
  const xp = questXp(id, p)
  if (isComplete(p)) {
    return `QUEST COMPLETE. +${xp} XP`
  }
  if (id === 'workout' && isWorkoutDone(p)) {
    return `STREAK KEPT. +${xp} XP AT DAY END`
  }
  if (xp > 0) {
    return `PARTIAL REWARD AT DAY END: +${xp} XP`
  }
  return 'NO REWARD BELOW 50 PERCENT.'
}

function todayCards(view: QuestView): TodayCard[] {
  const cards: TodayCard[] = []
  for (const id of DAILY_QUESTS) {
    if (id === 'workout') {
      const w = view.workout
      if (!w) {
        cards.push({ id, detail: 'NO PLAN. BUILD ONE IN TRAIN, PLAN.', progress: null, line: '', done: false })
        continue
      }
      cards.push({
        id,
        detail: `${w.day.toUpperCase()} DAY · ${w.done} / ${w.target} SETS`,
        progress: w,
        line: rewardLine(id, w),
        done: isWorkoutDone(w),
      })
    } else {
      const c = view.cardio
      cards.push({
        id,
        detail: `${Math.min(c.done, 9999)} / ${c.target} MIN`,
        progress: c,
        line: rewardLine(id, c),
        done: isComplete(c),
      })
    }
  }
  return cards
}

function dateLabel(date: string, today: string): string {
  if (date === today) {
    return 'TODAY'
  }
  if (date === addDays(today, -1)) {
    return 'YESTERDAY'
  }
  return date
}

function payoutText(payout: QuestPayout, today: string): string {
  const when = dateLabel(payout.localDate, today)
  const milestone = QUEST_RULES.milestones.find((m) => milestoneKey(m.days) === payout.key)
  if (milestone) {
    return `${when}: ${milestone.days}-DAY STREAK BONUS +${payout.xp} XP, PAID`
  }
  const match = /^quest:(workout|cardio):/.exec(payout.key)
  const id = (match ? match[1] : 'workout') as QuestId
  const partial = payout.xp < QUEST_RULES.reward[id] ? ' PARTIAL' : ''
  return `${when} · ${QUEST_NAMES[id]}: +${payout.xp} XP${partial}, PAID`
}

// Quests of closed days that were not completed. Paused days never appear.
function skippedLines(recent: QuestDay[]): string[] {
  const lines: string[] = []
  for (const day of recent) {
    if (day.paused) {
      continue
    }
    for (const id of DAILY_QUESTS) {
      const p = day.progress[id]
      const finished = p !== undefined && (id === 'workout' ? isWorkoutDone(p) : isComplete(p))
      if (finished) {
        continue
      }
      const xp = p ? questXp(id, p) : 0
      lines.push(`${day.localDate} · ${QUEST_NAMES[id]} · NOT COMPLETED${xp > 0 ? ` · +${xp} XP PARTIAL` : ''}`)
    }
  }
  return lines
}

function ProgressBar({ progress }: { progress: Progress }) {
  const value = percent(progress)
  return (
    <div className="quest-bar-row">
      <div
        className="quest-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
      >
        <span className="quest-bar-fill" style={{ width: `${value}%` }} />
      </div>
      <span className="quest-bar-value">{value} %</span>
    </div>
  )
}

function QuestCard({ card, paused }: { card: TodayCard; paused: boolean }) {
  const showPaused = paused && !card.done
  return (
    <article className={card.done ? 'quest-card quest-card-done' : 'quest-card'}>
      <div className="quest-card-head">
        <h3 className="quest-card-title">{QUEST_NAMES[card.id]}</h3>
        {showPaused ? (
          <span className="quest-badge">PAUSED</span>
        ) : (
          <span className="quest-card-xp">+{QUEST_RULES.reward[card.id]} XP</span>
        )}
      </div>
      <p className="quest-card-detail">{card.detail}</p>
      {card.progress && <ProgressBar progress={card.progress} />}
      {!showPaused && card.line && <p className="quest-card-line">{card.line}</p>}
    </article>
  )
}

function ShieldHex({ filled }: { filled: boolean }) {
  return <span className={filled ? 'quest-shield quest-shield-on' : 'quest-shield'} aria-hidden="true" />
}

function StreakPanel({ view }: { view: QuestView }) {
  const { streak } = view
  const reached = new Set(streak.milestones.map((m) => m.key))
  // Milestones pay once ever: the next one is the next NOT yet reached.
  const next = QUEST_RULES.milestones.find((m) => m.days > streak.count && !reached.has(milestoneKey(m.days)))
  const shields = Array.from({ length: QUEST_RULES.maxShields }, (_, i) => i < streak.shields)
  const restAgain = streak.lastRestDate ? addDays(streak.lastRestDate, QUEST_RULES.restWindowDays) : null

  return (
    <section className="panel quest-streak" aria-label="Streak">
      <h2>STREAK</h2>
      <p className="quest-streak-count">
        <span className="quest-streak-number">{streak.count}</span> {streak.count === 1 ? 'DAY' : 'DAYS'} ·
        LONGEST {streak.longest}
      </p>
      <p className="quest-streak-line">
        SHIELDS{' '}
        <span className="quest-shields" role="img" aria-label={`${streak.shields} of ${QUEST_RULES.maxShields}`}>
          {shields.map((on, i) => (
            <ShieldHex key={i} filled={on} />
          ))}
        </span>
      </p>
      <p className="quest-streak-line">
        REST: {view.restAvailable ? 'AVAILABLE' : `USED (AVAILABLE AGAIN ${restAgain ?? ''})`}
      </p>
      <p className="quest-streak-line">
        {next ? `NEXT BONUS: ${next.days} DAYS (+${next.xp} XP)` : 'EVERY STREAK BONUS REACHED'}
      </p>
    </section>
  )
}

function Rules() {
  const r = QUEST_RULES
  const bonuses = r.milestones.map((m) => `${m.days} days +${m.xp} XP`).join(', ')
  return (
    <section className="panel quest-rules">
      <Collapsible id="quests.rules" title="HOW QUESTS WORK" headingLevel={2}>
        <ul className="quest-rules-list">
          <li>
            WORKOUT follows the plan day you train today, plus your daily forearm and ab exercises:{' '}
            {r.setsPerExercise} sets per exercise. CARDIO asks for {r.cardioTargetMinutes} minutes.
          </li>
          <li>
            100 %: +{r.reward.workout} XP (workout) and +{r.reward.cardio} XP (cardio) at once. From 50 %: a
            partial reward when the day ends. Below 50 %: no reward.
          </li>
          <li>A day with at least 80 % of the workout keeps your streak.</li>
          <li>
            One missed day in any {r.restWindowDays} is a free REST day. After that, a shield protects the
            streak. You earn a shield every {r.shieldEvery} days, up to {r.maxShields}.
          </li>
          <li>Restricted or Recovery pauses physical quests. The streak is protected and nothing is punished.</li>
          <li>Streak bonuses, once each: {bonuses}. XP is never taken away.</li>
        </ul>
      </Collapsible>
    </section>
  )
}

function Quests() {
  const status = useQuestStore((state) => state.status)
  const view = useQuestStore((state) => state.view)
  const errorMessage = useQuestStore((state) => state.errorMessage)
  const sync = useQuestStore((state) => state.sync)
  const [segment, setSegment] = useState<Segment>('todo')

  // Opening QUESTS brings the day up to date.
  useEffect(() => {
    void sync()
  }, [sync])

  if (!view) {
    return (
      <section className="panel" key="quests">
        <h2>DAILY QUESTS</h2>
        {status === 'error' ? (
          <p className="quest-error">{errorMessage}</p>
        ) : (
          <p role="status">LOADING...</p>
        )}
      </section>
    )
  }

  const paused = !view.physical
  const cards = todayCards(view)
  const todo = cards.filter((card) => !card.done)
  const done = cards.filter((card) => card.done)
  const skipped = skippedLines(view.recent)
  const earlierPayouts = view.payouts.filter((payout) => payout.localDate < view.today && parseQuestKey(payout.key))
  const counts: Record<Segment, number> = { todo: todo.length, done: done.length, skipped: skipped.length }

  return (
    <>
      <section className="panel quest-panel" key="quests">
        <div className="quest-head">
          <h2>DAILY QUESTS</h2>
          <span className="quest-date">{view.today}</span>
        </div>

        {status === 'error' && errorMessage && <p className="quest-error">{errorMessage}</p>}
        {view.clockBehind && <p className="quest-note">DEVICE DATE IS BEFORE THE LAST CLOSED DAY.</p>}

        <div className="quest-segments" role="group" aria-label="Quest list">
          {SEGMENTS.map((s) => (
            <button
              key={s.id}
              type="button"
              className={s.id === segment ? 'quest-segment quest-segment-on' : 'quest-segment'}
              aria-pressed={s.id === segment}
              onClick={() => setSegment(s.id)}
            >
              {s.label} ({counts[s.id]})
            </button>
          ))}
        </div>

        {segment === 'todo' && (
          <div className="quest-list">
            {paused && <p className="quest-calm">{PAUSED_TEXT}</p>}
            {!paused && view.todayPaused && <p className="quest-note">TODAY IS PROTECTED. STREAK SAFE.</p>}
            {todo.map((card) => (
              <QuestCard key={card.id} card={card} paused={paused} />
            ))}
            {todo.length === 0 && <p className="quest-empty">EVERY QUEST OF TODAY IS DONE.</p>}
          </div>
        )}

        {segment === 'done' && (
          <div className="quest-list">
            {done.map((card) => (
              <QuestCard key={card.id} card={card} paused={false} />
            ))}
            {done.length === 0 && <p className="quest-empty">NO QUEST DONE YET TODAY.</p>}
            {earlierPayouts.length > 0 && (
              <ul className="quest-payouts" aria-label="Recent payments">
                {earlierPayouts.map((payout) => (
                  <li key={payout.key}>{payoutText(payout, view.today)}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {segment === 'skipped' && (
          <div className="quest-list">
            {skipped.length === 0 ? (
              <p className="quest-empty">NOTHING SKIPPED IN THE LAST 7 DAYS.</p>
            ) : (
              <ul className="quest-skipped">
                {skipped.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <StreakPanel view={view} />
      <Rules />
    </>
  )
}

export default Quests
