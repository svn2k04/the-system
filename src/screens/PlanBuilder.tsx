import { useState } from 'react'
import './PlanBuilder.css'
import Collapsible from '../components/Collapsible'
import { EXERCISES_BY_ID, getExercisesByGroup } from '../data'
import { MUSCLE_GROUP_LABELS } from '../data/exerciseTypes'
import type { Equipment, Exercise, ExerciseKind, MuscleGroup } from '../data/exerciseTypes'
import { MUSCLE_DAYS, QUEST_RULES, isScheduleDay } from '../engine/quests'
import type { ScheduleDay } from '../engine/quests'
import type { Pillar } from '../engine/strength'
import type { PlanDay } from '../storage/db'
import { DAY_GROUPS, MAX_EXERCISES_PER_DAY, PLAN_DAYS, dayLabel, missingGatePillars } from '../storage/planRules'
import { useHealthStore } from '../store/healthStore'
import { usePlanStore } from '../store/planStore'

const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
const SCHEDULE_OPTIONS: ScheduleDay[] = [...MUSCLE_DAYS, 'rest']

function scheduleLabel(day: ScheduleDay): string {
  return day === 'rest' ? 'REST' : dayLabel(day)
}

// Which lifts feed each rank-gate pillar (the published standards).
const GATE_LIFTS: Record<Pillar, string> = {
  push: 'PUSH: BARBELL BENCH PRESS OR OVERHEAD PRESS',
  pull: 'PULL: BARBELL ROW OR PULL-UP',
  legs: 'LEGS: BARBELL SQUAT OR DEADLIFT',
}

const KIND_LABELS: Record<ExerciseKind, string> = {
  weighted: 'WEIGHTED',
  bodyweight: 'BODYWEIGHT',
  timed: 'TIMED',
  cardio: 'CARDIO',
}
const KIND_ORDER = Object.keys(KIND_LABELS) as ExerciseKind[]

const EQUIPMENT_LABELS: Record<Equipment, string> = {
  barbell: 'BARBELL',
  dumbbell: 'DUMBBELL',
  machine: 'MACHINE',
  cable: 'CABLE',
  smith: 'SMITH',
  kettlebell: 'KETTLEBELL',
  band: 'BAND',
  bodyweight: 'BODYWEIGHT',
  other: 'OTHER',
}
const EQUIPMENT_ORDER = Object.keys(EQUIPMENT_LABELS) as Equipment[]

// null = browser closed. 'add' adds to the day. 'swap' replaces oldId in place.
type Browser = { mode: 'add' } | { mode: 'swap'; oldId: string } | null
type Filter<T extends string> = T | 'all'

function describe(exercise: Exercise): string {
  return `${KIND_LABELS[exercise.kind]} · ${EQUIPMENT_LABELS[exercise.equipment]}`
}

interface FilterRowProps<T extends string> {
  label: string
  options: T[]
  labels: Record<T, string>
  value: Filter<T>
  onPick: (value: Filter<T>) => void
}

// A row of filter chips: ALL plus each option. Hidden when there is nothing to choose.
function FilterRow<T extends string>({ label, options, labels, value, onPick }: FilterRowProps<T>) {
  if (options.length < 2) {
    return null
  }
  const all: Filter<T>[] = ['all', ...options]
  return (
    <div className="plan-filter">
      <span className="plan-filter-label">{label}</span>
      <div className="plan-chips">
        {all.map((option) => (
          <button
            key={option}
            type="button"
            className={option === value ? 'plan-chip plan-chip-on' : 'plan-chip'}
            aria-pressed={option === value}
            onClick={() => onPick(option)}
          >
            {option === 'all' ? 'ALL' : labels[option]}
          </button>
        ))}
      </div>
    </div>
  )
}

function PlanBuilder() {
  const status = usePlanStore((state) => state.status)
  const plans = usePlanStore((state) => state.plans)
  const errorMessage = usePlanStore((state) => state.errorMessage)
  const load = usePlanStore((state) => state.load)
  const addExercise = usePlanStore((state) => state.addExercise)
  const removeExercise = usePlanStore((state) => state.removeExercise)
  const swapExercise = usePlanStore((state) => state.swapExercise)
  const targets = usePlanStore((state) => state.targets)
  const schedule = usePlanStore((state) => state.schedule)
  const setTargetSets = usePlanStore((state) => state.setTargetSets)
  const setWeekday = usePlanStore((state) => state.setWeekday)
  const healthStatus = useHealthStore((state) => state.status)
  const healthState = useHealthStore((state) => state.state)

  const [day, setDay] = useState<PlanDay>('chest')
  const [browser, setBrowser] = useState<Browser>(null)
  const [groupFilter, setGroupFilter] = useState<Filter<MuscleGroup>>('all')
  const [kindFilter, setKindFilter] = useState<Filter<ExerciseKind>>('all')
  const [equipmentFilter, setEquipmentFilter] = useState<Filter<Equipment>>('all')
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Editing is allowed in every health state. This notice only informs.
  let healthNotice: string | null = null
  if (healthStatus === 'error') {
    healthNotice =
      'Your health state could not be read, so physical work stays paused. You can still edit your plan.'
  } else if (healthStatus === 'ready' && healthState !== 'normal') {
    healthNotice =
      'Physical work is paused while you are Restricted or Recovery. You can still edit your plan.'
  }

  function selectDay(next: PlanDay) {
    setDay(next)
    setBrowser(null)
    setNotice(null)
  }

  function openBrowser(next: Browser) {
    setBrowser(next)
    setGroupFilter('all')
    setKindFilter('all')
    setEquipmentFilter('all')
    setNotice(null)
  }

  // Runs one edit. On failure, shows the store's message in plain words.
  async function runEdit(action: () => Promise<boolean>): Promise<boolean> {
    setBusy(true)
    setNotice(null)
    const ok = await action()
    setBusy(false)
    if (!ok) {
      const after = usePlanStore.getState()
      const text = after.status === 'error' ? after.errorMessage : after.validationError
      setNotice(text ?? 'That change could not be saved.')
    }
    return ok
  }

  async function handlePick(exerciseId: string) {
    if (!browser) {
      return
    }
    if (browser.mode === 'add') {
      const ok = await runEdit(() => addExercise(day, exerciseId))
      const count = usePlanStore.getState().plans?.[day].length ?? 0
      if (ok && count >= MAX_EXERCISES_PER_DAY) {
        setBrowser(null)
      }
    } else {
      const ok = await runEdit(() => swapExercise(day, browser.oldId, exerciseId))
      if (ok) {
        setBrowser(null)
      }
    }
  }

  const header = (
    <>
      <h2>TRAIN · PLAN</h2>
      {healthNotice && <p className="plan-health">{healthNotice}</p>}
    </>
  )

  if (status === 'loading') {
    return (
      <section className="panel plan-panel">
        {header}
        <p className="plan-msg">Loading your plan…</p>
      </section>
    )
  }

  // Never pretend the plan is empty when it is not loaded.
  if (status !== 'ready' || plans === null) {
    return (
      <section className="panel plan-panel">
        {header}
        <p className="plan-error">Your plan could not be loaded. Nothing has been changed.</p>
        {errorMessage && <p className="plan-detail">{errorMessage}</p>}
        <button
          type="button"
          className="plan-button plan-button-wide"
          onClick={() => {
            setNotice(null)
            void load()
          }}
        >
          TRY AGAIN
        </button>
      </section>
    )
  }

  const ids = plans[day]
  const full = ids.length >= MAX_EXERCISES_PER_DAY
  const countText = `${ids.length} / ${MAX_EXERCISES_PER_DAY} exercises`

  // Exercise browser: only this day's groups, narrowed by the filters.
  // A filter whose option no longer exists counts as ALL.
  const dayGroups = DAY_GROUPS[day]
  const group = groupFilter !== 'all' && dayGroups.includes(groupFilter) ? groupFilter : 'all'
  const groupPool = (group === 'all' ? dayGroups : [group]).flatMap((g) => getExercisesByGroup(g))
  const kinds = KIND_ORDER.filter((k) => groupPool.some((e) => e.kind === k))
  const kind = kindFilter !== 'all' && kinds.includes(kindFilter) ? kindFilter : 'all'
  const kindPool = kind === 'all' ? groupPool : groupPool.filter((e) => e.kind === kind)
  const equipments = EQUIPMENT_ORDER.filter((q) => kindPool.some((e) => e.equipment === q))
  const equipment =
    equipmentFilter !== 'all' && equipments.includes(equipmentFilter) ? equipmentFilter : 'all'
  const visible = equipment === 'all' ? kindPool : kindPool.filter((e) => e.equipment === equipment)

  const swapName =
    browser?.mode === 'swap'
      ? (EXERCISES_BY_ID.get(browser.oldId)?.name ?? browser.oldId)
      : ''

  // Calm, informational: which gate pillars have none of their lifts in the plan.
  const missingPillars = missingGatePillars(PLAN_DAYS.flatMap((d) => plans[d]))
  const weekSummary = schedule
    ? `${schedule.filter((d) => d !== 'rest').length} TRAINING DAYS · ${
        schedule
          .map((d, i) => (d === 'rest' ? WEEKDAYS[i] : null))
          .filter((d) => d !== null)
          .join(', ') || 'NO'
      } REST`
    : undefined

  return (
    <section className="panel plan-panel">
      {header}

      {missingPillars.length > 0 && (
        <p className="plan-gate">
          RANK GATE ONLY COUNTS THESE LIFTS: {missingPillars.map((p) => GATE_LIFTS[p]).join(' · ')}.
        </p>
      )}

      {schedule && (
        <div className="plan-week">
          <Collapsible id="plan.week" title="WEEK" summary={weekSummary}>
            <ol className="plan-week-list">
              {schedule.map((value, i) => (
                <li key={WEEKDAYS[i]} className="plan-week-row">
                  <label className="plan-week-day" htmlFor={`plan-week-${i}`}>
                    {WEEKDAYS[i]}
                  </label>
                  <select
                    id={`plan-week-${i}`}
                    className="plan-week-select"
                    value={value}
                    disabled={busy}
                    onChange={(event) => {
                      const next = event.target.value
                      if (isScheduleDay(next)) {
                        void runEdit(() => setWeekday(i, next))
                      }
                    }}
                  >
                    {SCHEDULE_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {scheduleLabel(option)}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ol>
            <p className="plan-week-note">
              Picking a muscle day that is already on another weekday swaps the two.
            </p>
          </Collapsible>
        </div>
      )}

      <div className="plan-chips plan-days">
        {PLAN_DAYS.map((d) => (
          <button
            key={d}
            type="button"
            className={d === day ? 'plan-chip plan-chip-on' : 'plan-chip'}
            aria-pressed={d === day}
            onClick={() => selectDay(d)}
          >
            {dayLabel(d)} <span className="plan-chip-count">{plans[d].length}</span>
          </button>
        ))}
      </div>

      {notice && <p className="plan-error">{notice}</p>}

      {browser === null ? (
        <div className="plan-view" key={'day-' + day}>
          <p className="plan-count">
            {dayLabel(day)} · {countText}
          </p>
          {day === 'daily' && <p className="plan-sub">Forearms, abs and 30 min cardio</p>}

          {ids.length === 0 ? (
            <p className="plan-msg">No exercises on {dayLabel(day)} day yet.</p>
          ) : (
            <ol className="plan-list">
              {ids.map((id, index) => {
                const exercise = EXERCISES_BY_ID.get(id)
                const target = targets?.[day][id] ?? QUEST_RULES.defaultTargetSets
                return (
                  <li key={id} className="plan-row">
                    <span className="plan-pos">{index + 1}</span>
                    <div className="plan-info">
                      <span className="plan-name">
                        {exercise ? exercise.name : `Unknown exercise (${id})`}
                      </span>
                      {exercise && <span className="plan-meta">{describe(exercise)}</span>}
                    </div>
                    {exercise && exercise.kind !== 'cardio' && (
                      <div className="plan-sets">
                        <span className="plan-sets-label">TARGET SETS</span>
                        <button
                          type="button"
                          className="plan-step"
                          aria-label={`Fewer target sets for ${exercise.name}`}
                          disabled={busy || target <= 1}
                          onClick={() => void runEdit(() => setTargetSets(day, id, target - 1))}
                        >
                          −
                        </button>
                        <span className="plan-sets-value" aria-live="polite">
                          {target}
                        </span>
                        <button
                          type="button"
                          className="plan-step"
                          aria-label={`More target sets for ${exercise.name}`}
                          disabled={busy || target >= QUEST_RULES.maxTargetSets}
                          onClick={() => void runEdit(() => setTargetSets(day, id, target + 1))}
                        >
                          +
                        </button>
                      </div>
                    )}
                    <div className="plan-row-buttons">
                      {exercise && (
                        <button
                          type="button"
                          className="plan-button"
                          disabled={busy}
                          onClick={() => openBrowser({ mode: 'swap', oldId: id })}
                        >
                          SWAP
                        </button>
                      )}
                      <button
                        type="button"
                        className="plan-button plan-button-remove"
                        disabled={busy}
                        onClick={() => void runEdit(() => removeExercise(day, id))}
                      >
                        REMOVE
                      </button>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}

          <button
            type="button"
            className="plan-button plan-button-wide"
            disabled={full || busy}
            onClick={() => openBrowser({ mode: 'add' })}
          >
            ADD EXERCISE
          </button>
          {full && (
            <p className="plan-msg">
              This day is full ({ids.length} / {MAX_EXERCISES_PER_DAY}). Remove one to add another.
            </p>
          )}
        </div>
      ) : (
        <div className="plan-view" key={'browser-' + day}>
          <div className="plan-browser-head">
            <div className="plan-info">
              <span className="plan-name">
                {browser.mode === 'add' ? `ADD TO ${dayLabel(day)}` : `SWAP OUT: ${swapName}`}
              </span>
              <span className="plan-meta">{countText}</span>
            </div>
            <button
              type="button"
              className="plan-button plan-button-dim"
              onClick={() => {
                setBrowser(null)
                setNotice(null)
              }}
            >
              {browser.mode === 'add' ? 'DONE' : 'CANCEL'}
            </button>
          </div>

          <FilterRow
            label="GROUP"
            options={dayGroups}
            labels={MUSCLE_GROUP_LABELS}
            value={group}
            onPick={setGroupFilter}
          />
          <FilterRow
            label="KIND"
            options={kinds}
            labels={KIND_LABELS}
            value={kind}
            onPick={setKindFilter}
          />
          <FilterRow
            label="EQUIPMENT"
            options={equipments}
            labels={EQUIPMENT_LABELS}
            value={equipment}
            onPick={setEquipmentFilter}
          />

          {visible.length === 0 ? (
            <p className="plan-msg">No exercises match these filters.</p>
          ) : (
            <ul className="plan-list">
              {visible.map((exercise) => {
                const onPlan = ids.includes(exercise.id)
                return (
                  <li key={exercise.id}>
                    <button
                      type="button"
                      className="plan-card"
                      disabled={onPlan || busy || (browser.mode === 'add' && full)}
                      onClick={() => void handlePick(exercise.id)}
                    >
                      <span className="plan-name">{exercise.name}</span>
                      <span className="plan-meta">
                        {describe(exercise)}
                        {onPlan && <span className="plan-tag">ON PLAN</span>}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

export default PlanBuilder
