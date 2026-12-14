import { useEffect, useState } from 'react'
import Collapsible from '../components/Collapsible'
import { EXERCISES_BY_ID } from '../data'
import {
  DAILY_QUESTS,
  MUSCLE_DAYS,
  QUEST_RULES,
  addDays,
  isComplete,
  isWorkoutDone,
  milestoneKey,
  parseQuestKey,
  questXp,
  weekdayIndex,
} from '../engine/quests'
import type { Progress, QuestDay, QuestId, ScheduleDay } from '../engine/quests'
import { useQuestStore } from '../store/questStore'
import type { QuestPayout, QuestView, SessionItem, WeekCell } from '../store/questStore'
import './Quests.css'

// The QUESTS tab: today's session, today's quests, this week, the streak.
// Everything shown comes from the quest store (real logged data). Read only:
// this screen never writes; the store pays quest XP.

type Segment = 'todo' | 'done' | 'skipped'

const SEGMENTS: { id: Segment; label: string }[] = [
  { id: 'todo', label: 'TO-DOS' },
  { id: 'done', label: 'DONE' },
  { id: 'skipped', label: 'SKIPPED' },
]

const QUEST_NAMES: Record<QuestId, string> = { workout: 'WORKOUT', cardio: 'CARDIO', walk: 'WALK' }
const WEEKDAY_NAMES = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']
const WEEKDAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const SHORT: Record<ScheduleDay, string> = {
  chest: 'CHE',
  back: 'BAC',
  legs: 'LEG',
  shoulders: 'SHO',
  biceps: 'BIC',
  triceps: 'TRI',
  rest: 'REST',
}

const PAUSED_TEXT = 'PHYSICAL QUESTS PAUSED. RECOVERY IS PART OF TRAINING. STREAK PROTECTED.'
const REST_DAY_TEXT = `REST DAY. A WALK IS OPTIONAL: ${QUEST_RULES.walkTargetMinutes} TO ${QUEST_RULES.walkOptionalMinutes} MIN. STREAK PROTECTED.`

function dayName(day: string): string {
  return day.toUpperCase()
}

// One quest of today, as shown on a card.
interface TodayCard {
  id: QuestId
  detail: string // e.g. 'CHEST DAY · 7 / 9 SETS'
  progress: Progress | null // null = cannot progress (no plan)
  line: string // the reward line (approved wording)
  note: string // an extra calm line (rest day, catch-up)
  done: boolean // shown under DONE
}

function percent(p: Progress): number {
  if (p.target <= 0) {
    return 0
  }
  return Math.floor((Math.min(p.done, p.target) * 100) / p.target)
}

// The approved card wording. The walk is optional: below 50 % it shows no
// reward line at all (never "failed").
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
  return id === 'walk' ? '' : 'NO REWARD BELOW 50 PERCENT.'
}

const KEPT_TEXT = 'KEPT FROM EARLIER TODAY. PLAN CHANGES AND DELETED SETS DO NOT LOWER IT.'

// true when the live share (current plan and sets) is below the banked one.
// Whole-number cross-multiplication, as in the engine.
function liveBelowBanked(live: Progress | null, banked: Progress): boolean {
  if (banked.target <= 0) {
    return false
  }
  if (live === null || live.target <= 0) {
    return true
  }
  const credited = (p: Progress) => Math.min(p.done, p.target)
  return credited(live) * banked.target < credited(banked) * live.target
}

function todayCards(view: QuestView): TodayCard[] {
  if (view.dayType === 'rest') {
    const w = view.walk
    const kept = liveBelowBanked(view.live.walk, w)
    return [
      {
        id: 'walk',
        detail: `${Math.min(w.done, 9999)} / ${w.target} MIN`,
        progress: w,
        line: rewardLine('walk', w),
        note: kept ? KEPT_TEXT : isComplete(w) ? '' : REST_DAY_TEXT,
        done: isComplete(w),
      },
    ]
  }
  const cards: TodayCard[] = []
  const w = view.workout
  if (!w) {
    cards.push({
      id: 'workout',
      detail: 'NO PLAN. BUILD ONE IN TRAIN, PLAN.',
      progress: null,
      line: '',
      note: '',
      done: false,
    })
  } else {
    const catchUp = view.scheduled !== 'rest' && w.day !== view.scheduled && w.done > 0
    cards.push({
      id: 'workout',
      detail: catchUp
        ? `CREDITED AS ${dayName(w.day)} DAY (CATCH-UP) · ${w.done} / ${w.target} SETS`
        : `${dayName(w.day)} DAY · ${w.done} / ${w.target} SETS`,
      progress: w,
      line: rewardLine('workout', w),
      note: liveBelowBanked(view.live.workout, w) ? KEPT_TEXT : '',
      done: isWorkoutDone(w),
    })
  }
  const c = view.cardio
  cards.push({
    id: 'cardio',
    detail: `${Math.min(c.done, 9999)} / ${c.target} MIN`,
    progress: c,
    line: rewardLine('cardio', c),
    note: liveBelowBanked(view.live.cardio, c) ? KEPT_TEXT : '',
    done: isComplete(c),
  })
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
  const meaning = parseQuestKey(payout.key)
  if (meaning?.kind === 'week') {
    return `${when}: WEEKLY MUST-DO +${payout.xp} XP, PAID`
  }
  const id: QuestId = meaning?.id ?? 'workout'
  const partial = payout.xp < QUEST_RULES.reward[id] ? ' PARTIAL' : ''
  return `${when} · ${QUEST_NAMES[id]}: +${payout.xp} XP${partial}, PAID`
}

// Quests of closed TRAINING days that were not completed. Paused days and
// scheduled rest days (and so the optional walk) never appear.
function skippedLines(recent: QuestDay[]): string[] {
  const lines: string[] = []
  for (const day of recent) {
    if (day.paused || day.scheduled === 'rest') {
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
      <div className="quest-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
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
      {!showPaused && card.note && <p className="quest-card-note">{card.note}</p>}
      <p className="quest-card-detail">{card.detail}</p>
      {card.progress && <ProgressBar progress={card.progress} />}
      {!showPaused && card.line && <p className="quest-card-line">{card.line}</p>}
    </article>
  )
}

// ---- TODAY'S SESSION ----

function itemName(item: SessionItem): string {
  if (item.section === 'cardio') {
    return 'CARDIO'
  }
  return EXERCISES_BY_ID.get(item.exerciseId)?.name ?? `Unknown exercise (${item.exerciseId})`
}

function SessionPanel({ view }: { view: QuestView }) {
  const weekday = WEEKDAY_NAMES[weekdayIndex(view.today)]
  const rest = view.scheduled === 'rest'
  const title = rest ? 'REST DAY' : `${dayName(view.scheduled)} DAY`
  const credited = view.workout
  const otherDay =
    !rest && credited !== null && credited.day !== view.scheduled && credited.done > 0 ? credited.day : null
  const trainedOnRest = rest && view.doneDays.length > 0
  const muscleItems = view.session.filter((item) => item.section === 'muscle')

  return (
    <section className="panel quest-session" aria-label="Today's session">
      <h2>TODAY&apos;S SESSION</h2>
      <p className="quest-session-day">
        {weekday} · {title}
      </p>
      {rest ? (
        <p className="quest-note">REST DAY. RECOVERY IS PART OF TRAINING.</p>
      ) : (
        <>
          {muscleItems.length === 0 && (
            <p className="quest-note">NO EXERCISES ON {title}. ADD THEM IN TRAIN → PLAN.</p>
          )}
          <ol className="quest-session-list">
            {view.session.map((item, index) => {
              const done = item.done >= item.target && item.target > 0
              return (
                <li key={item.exerciseId} className={done ? 'quest-item quest-item-done' : 'quest-item'}>
                  <span className="quest-item-pos">{index + 1}</span>
                  <span className="quest-item-name">{itemName(item)}</span>
                  <span className="quest-item-count">
                    {Math.min(item.done, 9999)} / {item.target} {item.section === 'cardio' ? 'MIN' : 'SETS'}
                  </span>
                  <span className={done ? 'quest-check quest-check-on' : 'quest-check'} aria-hidden="true" />
                  <span className="quest-sr">{done ? 'done' : 'not done yet'}</span>
                </li>
              )
            })}
          </ol>
          <p className="quest-hint">LOG SETS IN TRAIN → LOG.</p>
        </>
      )}
      {otherDay && (
        <p className="quest-note">
          {view.doneDays.includes(otherDay)
            ? `YOU TRAINED ${dayName(otherDay)} TODAY. IT COUNTS FOR TODAY'S QUEST AND FOR ${dayName(otherDay)} THIS WEEK.`
            : `YOU TRAINED ${dayName(otherDay)} TODAY. IT COUNTS FOR TODAY'S QUEST.`}
        </p>
      )}
      {trainedOnRest && (
        <p className="quest-note">YOU TRAINED ON A REST DAY. IT KEEPS YOUR STREAK AND COUNTS THIS WEEK.</p>
      )}
    </section>
  )
}

// ---- THIS WEEK ----

const CELL_TEXT: Record<WeekCell['state'], { mark: string; words: string }> = {
  done: { mark: '✓', words: 'done' },
  partial: { mark: '½', words: 'partial' },
  missed: { mark: '·', words: 'not done' },
  rest: { mark: '–', words: 'rest day' },
  protected: { mark: '◇', words: 'protected' },
  open: { mark: '', words: 'today, open' },
  upcoming: { mark: '', words: 'coming up' },
}

function WeekPanel({ view }: { view: QuestView }) {
  const { weekly } = view
  const summary =
    weekly.status === 'none'
      ? 'NOTHING REQUIRED'
      : `${weekly.muscleDays.done} / ${weekly.muscleDays.required} DAYS · ${weekly.cardio.counted} / ${weekly.cardio.target} MIN`
  const parts = weekly.walk.required ? 'ALL THREE ARE' : 'BOTH ARE'

  return (
    <section className="panel quest-week-panel">
      <Collapsible id="quests.week" title="THIS WEEK" headingLevel={2} defaultOpen summary={summary}>
        <ol className="quest-strip" aria-label="This week, Monday to Sunday">
          {view.week.map((cell, i) => {
            const text = CELL_TEXT[cell.state]
            const mark = cell.scheduled === 'rest' && cell.walked ? '✓' : text.mark
            const classes = ['quest-cell', `quest-cell-${cell.state}`, cell.isToday ? 'quest-cell-today' : '']
            return (
              <li key={cell.date} className={classes.join(' ').trim()}>
                <span className="quest-cell-day" aria-hidden="true">
                  {WEEKDAY_LETTERS[i]}
                </span>
                <span className="quest-cell-muscle" aria-hidden="true">
                  {SHORT[cell.scheduled]}
                </span>
                <span className="quest-cell-mark" aria-hidden="true">
                  {mark}
                </span>
                <span className="quest-sr">
                  {WEEKDAY_NAMES[i]}, {cell.scheduled === 'rest' ? 'rest day' : dayName(cell.scheduled)}:{' '}
                  {cell.walked ? 'walk done' : text.words}
                  {cell.isToday ? ', today' : ''}
                </span>
              </li>
            )
          })}
        </ol>

        <h3 className="quest-must-title">WEEKLY MUST-DO</h3>
        {weekly.status === 'none' ? (
          <p className="quest-note">NO WEEKLY MUST-DO THIS WEEK. EVERYTHING IS PAUSED, NOTHING IS MISSED.</p>
        ) : (
          <>
            <p className="quest-must-line">
              MUSCLE DAYS {weekly.muscleDays.done} / {weekly.muscleDays.required}
            </p>
            <ul className="quest-muscles" aria-label="Muscle days done this week">
              {MUSCLE_DAYS.map((day) => {
                const on = weekly.muscleDays.days.includes(day)
                return (
                  <li key={day} className={on ? 'quest-muscle quest-muscle-on' : 'quest-muscle'}>
                    {SHORT[day]}
                    <span className="quest-sr">{on ? ' done' : ' not yet'}</span>
                  </li>
                )
              })}
            </ul>
            <p className="quest-must-line">
              CARDIO {weekly.cardio.counted} / {weekly.cardio.target} MIN (UP TO{' '}
              {QUEST_RULES.weeklyCardio.countedPerDay} PER DAY COUNT)
            </p>
            {weekly.walk.required && (
              <p className="quest-must-line">REST-DAY WALK: {weekly.walk.done ? 'DONE' : 'NOT YET'}</p>
            )}
            <p className={weekly.status === 'met' ? 'quest-must-status quest-must-met' : 'quest-must-status'}>
              {weekly.status === 'met'
                ? `WEEKLY MUST-DO COMPLETE. +${QUEST_RULES.weeklyReward} XP`
                : `+${QUEST_RULES.weeklyReward} XP WHEN ${parts} DONE. MISSED DAYS CAN BE MADE UP THIS WEEK.`}
            </p>
          </>
        )}
      </Collapsible>
    </section>
  )
}

// ---- STREAK ----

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
        UNPLANNED REST: {view.restAvailable ? 'AVAILABLE' : `USED (AVAILABLE AGAIN ${restAgain ?? ''})`}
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
            Your week follows the schedule in TRAIN → PLAN → WEEK. Each exercise asks for its target sets
            (default {r.defaultTargetSets}); CARDIO asks for {r.cardioTargetMinutes} minutes.
          </li>
          <li>
            WORKOUT counts the plan day you train most today, so catching up counts too. At least 80 % keeps your
            streak.
          </li>
          <li>
            100 %: +{r.reward.workout} XP (workout) and +{r.reward.cardio} XP (cardio) at once. From 50 %: a
            partial reward when the day ends. Below 50 %: no reward.
          </li>
          <li>RESULTS FOR TODAY ONLY GO UP. PLAN EDITS AND DELETED SETS DO NOT LOWER THEM.</li>
          <li>
            A scheduled rest day is protected. The WALK is optional: {r.walkTargetMinutes} to{' '}
            {r.walkOptionalMinutes} minutes, +{r.reward.walk} XP.
          </li>
          <li>
            One unplanned missed day in any {r.restWindowDays} is a free REST day. After that, a shield protects the
            streak. You earn a shield every {r.shieldEvery} days, up to {r.maxShields}.
          </li>
          <li>
            WEEKLY MUST-DO: every scheduled muscle day, {r.weeklyCardio.neededPerDay} of {r.weeklyCardio.countedPerDay}{' '}
            cardio minutes per training day, and the rest-day walk: +{r.weeklyReward} XP once per week.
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
        {status === 'error' ? <p className="quest-error">{errorMessage}</p> : <p role="status">LOADING...</p>}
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
      <SessionPanel view={view} />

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

      <WeekPanel view={view} />
      <StreakPanel view={view} />
      <Rules />
    </>
  )
}

export default Quests
