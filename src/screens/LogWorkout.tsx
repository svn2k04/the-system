import { Fragment, useEffect, useRef, useState } from 'react'
import './LogWorkout.css'
import { EXERCISES_BY_ID } from '../data'
import type { ExerciseKind } from '../data/exerciseTypes'
import { kgText, lastTime } from '../engine/lastTime'
import { getLevelProgress } from '../engine/progression'
import { XP_RULES } from '../engine/xp'
import type { XpBreakdown } from '../engine/xp'
import type { PlanDay, SetRecord } from '../storage/db'
import { SET_LIMITS } from '../storage/logRules'
import type { SetField, SetInput } from '../storage/logRules'
import { PLAN_DAYS, dayLabel } from '../storage/planRules'
import { useHealthStore } from '../store/healthStore'
import { readDayTrainingXp, useLogStore } from '../store/logStore'
import { usePlanStore } from '../store/planStore'
import { useProfileStore } from '../store/profileStore'

const KIND_LABELS: Record<ExerciseKind, string> = {
  weighted: 'WEIGHTED',
  bodyweight: 'BODYWEIGHT',
  timed: 'TIMED',
  cardio: 'CARDIO',
}

interface FieldInfo {
  field: SetField
  label: string
  optional?: boolean
}

// The numbers each kind asks for, in screen order.
const FORM_FIELDS: Record<ExerciseKind, FieldInfo[]> = {
  weighted: [
    { field: 'weightKg', label: 'WEIGHT (KG)' },
    { field: 'reps', label: 'REPS' },
  ],
  bodyweight: [
    { field: 'reps', label: 'REPS' },
    { field: 'addedWeightKg', label: 'ADDED WEIGHT (KG) · OPTIONAL', optional: true },
  ],
  timed: [
    { field: 'seconds', label: 'SECONDS' },
    { field: 'addedWeightKg', label: 'ADDED WEIGHT (KG) · OPTIONAL', optional: true },
  ],
  cardio: [{ field: 'minutes', label: 'MINUTES' }],
}

const WEIGHT_FIELDS: SetField[] = ['weightKg', 'addedWeightKg']

// Dumbbell weights are entered as the weight of ONE dumbbell (text hint only;
// the number is stored and used exactly as typed).
const ONE_ARM_IDS = new Set([
  'dumbbell-row',
  'single-arm-dumbbell-press',
  'concentration-curl',
  'single-arm-overhead-extension',
])

function dumbbellHint(exercise: { id: string; equipment: string }): string | null {
  if (exercise.equipment !== 'dumbbell') {
    return null
  }
  return ONE_ARM_IDS.has(exercise.id) ? 'ONE DUMBBELL, REPS PER ARM' : 'ENTER THE WEIGHT OF ONE DUMBBELL'
}
const WEIGHT_STEPS = [2.5, 1.25, 0.5]
const OTHER_STEPS: Record<SetField, number> = {
  weightKg: 2.5,
  addedWeightKg: 2.5,
  reps: 1,
  seconds: 5,
  minutes: 1,
}

type Form = Record<SetField, string>
const EMPTY_FORM: Form = { weightKg: '', reps: '', addedWeightKg: '', seconds: '', minutes: '' }

const EARLIER_COUNT = 5
const DELETE_CONFIRM_MS = 3000
const FEEDBACK_MS = 4000 // the XP block starts to fade after this
const FEEDBACK_FADE_MS = 400 // the fade itself; matches --anim-view in index.css
const AFTER_SAVE_LOCK_MS = 400 // after a successful save, ignore further taps briefly (a bouncing double tap)
const CONFIRM_MIN_MS = 400 // a delete confirmation tap must come at least this long after arming

// What the last successful log earned, shown under LOG SET for a few seconds.
interface Feedback {
  setId: number
  breakdown: XpBreakdown
  unverified: boolean // the typo guard flagged the set (no record bonus)
  isCardio: boolean
  daySum: number | null // today's training XP after this set; null = could not be read
  levelReached: number | null // the new Hunter Level, only when this set raised it
  leaving: boolean // fading out
}

const XP_PART_LABELS: [keyof XpBreakdown, string][] = [
  ['setXp', 'SET'],
  ['exerciseXp', 'NEW EXERCISE'],
  ['workoutXp', 'WORKOUT BONUS'],
  ['cardioXp', 'CARDIO'],
  ['prXp', 'RECORD'],
]

// Only the parts that gave something, e.g. "SET 10 · NEW EXERCISE 5".
function xpParts(breakdown: XpBreakdown): string[] {
  return XP_PART_LABELS.filter(([key]) => breakdown[key] > 0).map(
    ([key, label]) => `${label} ${breakdown[key]}`,
  )
}

// Why a set earned less or nothing, or null when there is nothing to say.
function limitNote(feedback: Feedback): string | null {
  if (feedback.daySum !== null && feedback.daySum >= XP_RULES.dailyCap) {
    return 'DAILY TRAINING LIMIT REACHED. NO FURTHER XP TODAY.'
  }
  if (feedback.breakdown.total > 0) {
    return null
  }
  if (feedback.daySum === null) {
    return 'NO XP FOR THIS SET.'
  }
  return feedback.isCardio
    ? 'CARDIO XP LIMIT FOR TODAY REACHED.'
    : 'SET LIMIT FOR THIS MUSCLE GROUP REACHED TODAY.'
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

// '' -> null. Otherwise a number (a comma counts as a decimal point). Bad text becomes NaN,
// which the store refuses with a clear message.
function parseBox(text: string): number | null {
  const trimmed = text.trim()
  return trimmed === '' ? null : Number(trimmed.replace(',', '.'))
}

function formatSet(set: SetRecord): string {
  if (set.minutes !== null) {
    return `${set.minutes} min`
  }
  const extra = set.addedWeightKg !== null ? ` + ${set.addedWeightKg} kg` : ''
  if (set.seconds !== null) {
    return `${set.seconds} s${extra}`
  }
  if (set.weightKg !== null) {
    return `${set.weightKg} kg × ${set.reps}`
  }
  return `${set.reps} reps${extra}`
}

function formatTime(time: number): string {
  return new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function formatDay(localDate: string): string {
  const [year, month, day] = localDate.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString([], { day: 'numeric', month: 'short' })
}

interface StepperProps {
  info: FieldInfo
  value: string
  step: number
  onChange: (value: string) => void
}

// [ − ] [ number ] [ + ]. Typing is allowed; the store checks everything on save.
function Stepper({ info, value, step, onChange }: StepperProps) {
  const { min, max } = SET_LIMITS[info.field]
  const whole = !WEIGHT_FIELDS.includes(info.field)
  const current = parseBox(value)
  const known = current !== null && Number.isFinite(current)

  function increase() {
    const next = known ? round2(current + step) : step
    onChange(String(Math.min(Math.max(next, min), max)))
  }

  function decrease() {
    if (!known) {
      return
    }
    const next = round2(current - step)
    if (next < min) {
      onChange(info.optional ? '' : String(min))
    } else {
      onChange(String(Math.min(next, max)))
    }
  }

  return (
    <div className="log-stepper">
      <span className="log-label">{info.label}</span>
      <div className="log-stepper-row">
        <button
          type="button"
          className="log-step-button"
          aria-label={'Less ' + info.label}
          onClick={decrease}
        >
          −
        </button>
        <input
          className="log-step-input"
          type="text"
          inputMode={whole ? 'numeric' : 'decimal'}
          aria-label={info.label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className="log-step-button"
          aria-label={'More ' + info.label}
          onClick={increase}
        >
          +
        </button>
      </div>
    </div>
  )
}

function LogWorkout() {
  const planStatus = usePlanStore((state) => state.status)
  const plans = usePlanStore((state) => state.plans)
  const healthStatus = useHealthStore((state) => state.status)
  const healthState = useHealthStore((state) => state.state)
  const today = useLogStore((state) => state.today)
  const history = useLogStore((state) => state.history)
  const logErrorMessage = useLogStore((state) => state.errorMessage)
  const loadToday = useLogStore((state) => state.loadToday)
  const loadForExercise = useLogStore((state) => state.loadForExercise)
  const logSet = useLogStore((state) => state.logSet)
  const deleteSet = useLogStore((state) => state.deleteSet)

  const [day, setDay] = useState<PlanDay>('chest')
  const [selected, setSelected] = useState<string | null>(null)
  const [form, setForm] = useState<Form>(EMPTY_FORM)
  const [weightStep, setWeightStep] = useState(WEIGHT_STEPS[0])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [armedId, setArmedId] = useState<number | null>(null)
  // The store has one shared status, so the screen remembers which loads have finished.
  const [todayDone, setTodayDone] = useState(false)
  const [historyDoneFor, setHistoryDoneFor] = useState<string | null>(null)
  // Checked at the very start of a tap, so even two taps before a redraw save only once.
  const busyRef = useRef(false)
  const armedAtRef = useRef(0) // when DELETE was armed
  // Goes up whenever messages are cleared, so XP feedback that arrives late is never shown.
  const feedbackTokenRef = useRef(0)

  useEffect(() => {
    let active = true
    void loadToday().then(() => {
      if (active) {
        setTodayDone(true)
      }
    })
    return () => {
      active = false
    }
  }, [loadToday])

  // "TAP AGAIN TO DELETE" goes back to normal after a few seconds.
  useEffect(() => {
    if (armedId === null) {
      return
    }
    const timer = setTimeout(() => setArmedId(null), DELETE_CONFIRM_MS)
    return () => clearTimeout(timer)
  }, [armedId])

  // The XP block fades out after a few seconds, then is removed.
  const feedbackId = feedback?.setId ?? null
  useEffect(() => {
    if (feedbackId === null) {
      return
    }
    const fade = setTimeout(
      () => setFeedback((old) => (old !== null && old.setId === feedbackId ? { ...old, leaving: true } : old)),
      FEEDBACK_MS,
    )
    const clear = setTimeout(
      () => setFeedback((old) => (old !== null && old.setId === feedbackId ? null : old)),
      FEEDBACK_MS + FEEDBACK_FADE_MS,
    )
    return () => {
      clearTimeout(fade)
      clearTimeout(clear)
    }
  }, [feedbackId])

  // Convenience only: the real decision is made inside logStore.logSet.
  const loggingPaused = healthStatus !== 'ready' || healthState !== 'normal'
  let healthNotice: string | null = null
  if (healthStatus === 'error') {
    healthNotice =
      'Your health state could not be read, so logging is paused. You can still look at your history.'
  } else if (healthStatus === 'ready' && healthState !== 'normal') {
    healthNotice =
      'Logging is paused while you are Restricted or Recovery. You can still look at your history.'
  }

  function clearMessages() {
    setMessage(null)
    setFeedback(null)
    feedbackTokenRef.current += 1
  }

  function selectDay(next: PlanDay) {
    setDay(next)
    setSelected(null)
    setArmedId(null)
    clearMessages()
  }

  async function openExercise(exerciseId: string) {
    setSelected(exerciseId)
    setForm(EMPTY_FORM) // always starts empty, never prefilled
    setArmedId(null)
    clearMessages()
    setHistoryDoneFor(null)
    await loadForExercise(exerciseId)
    setHistoryDoneFor(exerciseId)
  }

  async function retryToday() {
    setTodayDone(false)
    await loadToday()
    setTodayDone(true)
  }

  // Shows the store's own words after a refused or failed save or delete.
  function showStoreProblem(before: { status: string; errorMessage: string | null }) {
    const after = useLogStore.getState()
    const newFailure =
      after.status === 'error' &&
      after.errorMessage !== null &&
      (before.status !== 'error' || after.errorMessage !== before.errorMessage)
    setMessage(
      (newFailure ? after.errorMessage : after.validationError) ??
        after.errorMessage ??
        'That could not be saved.',
    )
  }

  function releaseLock() {
    busyRef.current = false
    setBusy(false)
  }

  async function handleLog(exerciseId: string, kind: ExerciseKind) {
    if (busyRef.current) {
      return
    }
    busyRef.current = true
    setBusy(true)
    clearMessages()
    const token = feedbackTokenRef.current

    const input: SetInput = { exerciseId }
    for (const { field } of FORM_FIELDS[kind]) {
      input[field] = parseBox(form[field])
    }
    const before = useLogStore.getState()
    // The Hunter XP just before this log, for the "LEVEL N REACHED" line. Read only.
    const profileBefore = useProfileStore.getState()
    const xpBefore =
      profileBefore.status === 'ready' && profileBefore.profile !== null
        ? profileBefore.profile.hunterXp
        : null
    let ok: boolean
    try {
      ok = await logSet(input)
    } catch {
      ok = false
    }
    if (!ok) {
      releaseLock() // a refused or failed save never locks the button
      showStoreProblem(before)
      return
    }
    // Numbers stay in the boxes for the next set.
    setTimeout(releaseLock, AFTER_SAVE_LOCK_MS) // the lock holds until the save is done + 400 ms

    const award = useLogStore.getState().lastAward
    if (award === null) {
      return
    }
    const daySum = await readDayTrainingXp(award.setId)
    if (token !== feedbackTokenRef.current) {
      return // the user moved on (BACK, another day or exercise) while this was read
    }
    let levelReached: number | null = null
    if (xpBefore !== null) {
      const levelBefore = getLevelProgress(xpBefore).level
      const levelAfter = getLevelProgress(xpBefore + award.breakdown.total).level
      if (levelAfter > levelBefore) {
        levelReached = levelAfter
      }
    }
    setFeedback({
      setId: award.setId,
      breakdown: award.breakdown,
      unverified: award.unverified,
      isCardio: kind === 'cardio',
      daySum,
      levelReached,
      leaving: false,
    })
  }

  // tapTime is the click's own timestamp (event.timeStamp), in milliseconds.
  async function handleDelete(id: number, tapTime: number) {
    if (busyRef.current) {
      return
    }
    if (armedId !== id) {
      armedAtRef.current = tapTime
      setArmedId(id)
      return
    }
    if (tapTime - armedAtRef.current < CONFIRM_MIN_MS) {
      return // too quick to be a deliberate second tap: stay armed
    }
    setArmedId(null)
    busyRef.current = true
    setBusy(true)
    clearMessages()
    const before = useLogStore.getState()
    let ok: boolean
    try {
      ok = await deleteSet(id)
    } catch {
      ok = false
    }
    releaseLock()
    if (!ok) {
      showStoreProblem(before)
    }
  }

  function fillFromLastSet(last: SetRecord) {
    clearMessages()
    setForm({
      weightKg: last.weightKg === null ? '' : String(last.weightKg),
      reps: last.reps === null ? '' : String(last.reps),
      addedWeightKg: last.addedWeightKg === null ? '' : String(last.addedWeightKg),
      seconds: last.seconds === null ? '' : String(last.seconds),
      minutes: last.minutes === null ? '' : String(last.minutes),
    })
  }

  const header = (
    <>
      <h2>TRAIN · LOG</h2>
      {healthNotice && <p className="log-health">{healthNotice}</p>}
    </>
  )

  if (planStatus === 'loading') {
    return (
      <section className="panel log-panel">
        {header}
        <p className="log-msg">Loading your plan…</p>
      </section>
    )
  }

  // Never pretend the plan is empty when it is not loaded.
  if (planStatus !== 'ready' || plans === null) {
    return (
      <section className="panel log-panel">
        {header}
        <p className="log-error">
          Your plan could not be loaded, so there is nothing to log from yet.
        </p>
      </section>
    )
  }

  const todayFailed = todayDone && today === null
  const ids = plans[day]

  function todayCount(exerciseId: string): string {
    if (today === null) {
      return '–'
    }
    return String(today.sets.filter((set) => set.exerciseId === exerciseId).length)
  }

  const exercise = selected ? EXERCISES_BY_ID.get(selected) : undefined
  const historyLoaded = history !== null && history.exerciseId === selected
  const historyFailed = selected !== null && historyDoneFor === selected && !historyLoaded
  const lastSet = historyLoaded && history.sets.length > 0 ? history.sets[0] : null
  // LAST TIME (display only): from the history and today's date already loaded.
  const lastInfo =
    exercise && history !== null && history.exerciseId === selected && today !== null
      ? lastTime({ kind: exercise.kind, equipment: exercise.equipment, sets: history.sets, today: today.date })
      : null

  function renderSetRow(set: SetRecord, label: string) {
    const armed = armedId === set.id
    return (
      <li key={set.id} className="log-set">
        <span className="log-set-pos">{label}</span>
        <span className="log-set-text">
          {formatSet(set)}
          <span className="log-set-time">{formatTime(set.loggedAt)}</span>
        </span>
        <button
          type="button"
          className={armed ? 'log-delete log-delete-armed' : 'log-delete'}
          disabled={busy}
          onClick={(event) => void handleDelete(set.id, event.timeStamp)}
        >
          {armed ? 'TAP AGAIN TO DELETE' : 'DELETE'}
        </button>
      </li>
    )
  }

  function renderSets(exerciseId: string) {
    if (todayFailed) {
      return (
        <div className="log-problem">
          <p className="log-error">Today&apos;s sets could not be loaded.</p>
          {logErrorMessage && <p className="log-detail">{logErrorMessage}</p>}
          <button type="button" className="log-button" onClick={() => void retryToday()}>
            TRY AGAIN
          </button>
        </div>
      )
    }
    if (historyFailed) {
      return (
        <div className="log-problem">
          <p className="log-error">Earlier sets could not be loaded.</p>
          {logErrorMessage && <p className="log-detail">{logErrorMessage}</p>}
          <button type="button" className="log-button" onClick={() => void openExercise(exerciseId)}>
            TRY AGAIN
          </button>
        </div>
      )
    }
    if (today === null || !historyLoaded) {
      return <p className="log-msg">Loading…</p>
    }

    const todaySets = today.sets.filter((set) => set.exerciseId === exerciseId)
    const earlier = history.sets.filter((set) => set.localDate !== today.date).slice(0, EARLIER_COUNT)
    return (
      <>
        <h3 className="log-heading">TODAY</h3>
        {todaySets.length === 0 ? (
          <p className="log-msg">No sets logged today.</p>
        ) : (
          <ol className="log-sets">{todaySets.map((set, index) => renderSetRow(set, String(index + 1)))}</ol>
        )}
        <h3 className="log-heading">EARLIER</h3>
        {earlier.length === 0 ? (
          <p className="log-msg">No earlier sets.</p>
        ) : (
          <ol className="log-sets">{earlier.map((set) => renderSetRow(set, formatDay(set.localDate)))}</ol>
        )}
      </>
    )
  }

  // Always rendered, so screen readers announce new XP text once (politely).
  // The slot keeps its height, so the lists below do not jump.
  function renderFeedback() {
    const total = feedback?.breakdown.total ?? 0
    const parts = feedback ? xpParts(feedback.breakdown) : []
    const note = feedback ? limitNote(feedback) : null
    return (
      <div className="log-xp" role="status" aria-live="polite" aria-atomic="true">
        {feedback && (
          <div
            key={feedback.setId}
            className={feedback.leaving ? 'log-xp-block log-xp-leaving' : 'log-xp-block'}
          >
            <p className={total > 0 ? 'log-xp-total' : 'log-xp-total log-xp-zero'}>
              {total > 0 ? `+${total} XP` : 'SET LOGGED'}
            </p>
            {parts.length > 0 && <p className="log-xp-parts">{parts.join(' · ')}</p>}
            {note && <p className="log-xp-note">{note}</p>}
            {feedback.unverified && (
              <p className="log-xp-note">SET NOT COUNTED TOWARD RECORDS. CHECK THE NUMBERS.</p>
            )}
            {feedback.levelReached !== null && (
              <p className="log-xp-level">LEVEL {feedback.levelReached} REACHED</p>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <section className="panel log-panel">
      {header}

      <div className="log-days">
        {PLAN_DAYS.map((d) => (
          <button
            key={d}
            type="button"
            className={d === day ? 'log-chip log-chip-on' : 'log-chip'}
            aria-pressed={d === day}
            onClick={() => selectDay(d)}
          >
            {dayLabel(d)}
          </button>
        ))}
      </div>

      {selected === null || !exercise ? (
        <div className="log-view" key={'list-' + day}>
          {ids.length === 0 ? (
            <p className="log-msg">No exercises on {dayLabel(day)} day yet. Add some in PLAN.</p>
          ) : (
            <ul className="log-list">
              {ids.map((id) => {
                const item = EXERCISES_BY_ID.get(id)
                if (!item) {
                  return (
                    <li key={id}>
                      <button type="button" className="log-card" disabled>
                        <span className="log-name">Unknown exercise ({id})</span>
                        <span className="log-meta">CANNOT BE LOGGED</span>
                      </button>
                    </li>
                  )
                }
                return (
                  <li key={id}>
                    <button type="button" className="log-card" onClick={() => void openExercise(id)}>
                      <span className="log-name">{item.name}</span>
                      <span className="log-meta">
                        {KIND_LABELS[item.kind]} · {todayCount(id)} TODAY
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {todayFailed && (
            <div className="log-problem">
              <p className="log-error">Today&apos;s sets could not be loaded.</p>
              {logErrorMessage && <p className="log-detail">{logErrorMessage}</p>}
              <button type="button" className="log-button" onClick={() => void retryToday()}>
                TRY AGAIN
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="log-view" key={'form-' + exercise.id}>
          <div className="log-form-head">
            <div className="log-form-title">
              <span className="log-name">{exercise.name}</span>
              <span className="log-meta">{KIND_LABELS[exercise.kind]}</span>
            </div>
            <button
              type="button"
              className="log-button log-button-dim"
              onClick={() => {
                setSelected(null)
                setArmedId(null)
                clearMessages()
              }}
            >
              BACK
            </button>
          </div>

          {lastSet && (
            <button
              type="button"
              className="log-button log-button-dim log-button-wide"
              onClick={() => fillFromLastSet(lastSet)}
            >
              USE LAST SET ({formatSet(lastSet)})
            </button>
          )}

          {FORM_FIELDS[exercise.kind].map((info) => {
            const hint = WEIGHT_FIELDS.includes(info.field) ? dumbbellHint(exercise) : null
            return (
              <Fragment key={info.field}>
                <Stepper
                  info={info}
                  value={form[info.field]}
                  step={WEIGHT_FIELDS.includes(info.field) ? weightStep : OTHER_STEPS[info.field]}
                  onChange={(value) => setForm((old) => ({ ...old, [info.field]: value }))}
                />
                {hint && <p className="log-hint">{hint}</p>}
              </Fragment>
            )
          })}

          {lastInfo && (
            <div className="log-last">
              {lastInfo.lastDate !== null && (
                <p>
                  <span className="log-label">LAST SESSION · {formatDay(lastInfo.lastDate).toUpperCase()}</span>
                  {lastInfo.lastSets.map(formatSet).join(' · ')}
                </p>
              )}
              {lastInfo.best && (
                <p>
                  <span className="log-label">BEST SET · LAST 50 SETS</span>
                  {formatSet(lastInfo.best.set)}
                  {lastInfo.best.basis === 'e1rm' && lastInfo.best.e1rm !== null
                    ? ` · EST. 1RM ${kgText(lastInfo.best.e1rm)} KG (EPLEY)`
                    : lastInfo.best.basis === 'reps'
                      ? ' · MOST REPS'
                      : ' · LONGEST'}
                </p>
              )}
              {lastInfo.suggestion && (
                <p>
                  {lastInfo.lastDate !== null && <span className="log-label">NEXT</span>}
                  {lastInfo.suggestion}
                </p>
              )}
            </div>
          )}

          {FORM_FIELDS[exercise.kind].some((info) => WEIGHT_FIELDS.includes(info.field)) && (
            <div className="log-steps">
              <span className="log-label">WEIGHT STEP</span>
              <div className="log-steps-row">
                {WEIGHT_STEPS.map((step) => (
                  <button
                    key={step}
                    type="button"
                    className={step === weightStep ? 'log-chip log-chip-on' : 'log-chip'}
                    aria-pressed={step === weightStep}
                    onClick={() => setWeightStep(step)}
                  >
                    {step} KG
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            className="log-button log-button-wide log-save"
            disabled={busy || loggingPaused}
            onClick={() => void handleLog(exercise.id, exercise.kind)}
          >
            LOG SET
          </button>

          {message && <p className="log-error">{message}</p>}
          {renderFeedback()}

          {renderSets(exercise.id)}
        </div>
      )}
    </section>
  )
}

export default LogWorkout
