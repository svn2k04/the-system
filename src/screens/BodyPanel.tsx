import { useEffect, useRef, useState } from 'react'
import './BodyPanel.css'
import Collapsible from '../components/Collapsible'
import WeightChart from '../components/WeightChart'
import {
  BODY_FAT_HARD_FLOOR,
  GOAL_KG_PER_WEEK,
  REFERENCE_BMI,
  SAFE_FLOOR_BMI,
  bodyFatStatus,
  goalProgress,
  navyBodyFat,
  referenceKg,
  safeFloorKg,
} from '../engine/body'
import type { BodyRecord } from '../storage/db'
import { toLocalDate } from '../storage/logRules'
import { useBodyStore } from '../store/bodyStore'
import { CHART_DAYS, useDayLogStore } from '../store/dayLogStore'

// Body data is never rewarded: no XP, no streak and no quest anywhere here.

interface FormProps {
  body: BodyRecord | null
}

function parse(text: string): number {
  return text.trim() === '' ? NaN : Number(text)
}

function BodyForm({ body }: FormProps) {
  const save = useBodyStore((state) => state.save)
  const errorMessage = useBodyStore((state) => state.errorMessage)
  const [height, setHeight] = useState(body ? String(body.heightCm) : '')
  const [weight, setWeight] = useState(body ? String(body.weightKg) : '')
  const [saved, setSaved] = useState(false)

  function step(current: string, amount: number, start: number, decimals: number): string {
    const value = parse(current)
    const base = Number.isFinite(value) ? value : start
    const next = Math.max(0, base + amount)
    return String(Number(next.toFixed(decimals)))
  }

  async function handleSave() {
    const ok = await save(parse(height), parse(weight))
    setSaved(ok)
    if (ok) {
      // A changed weight is also today's weigh-in: refresh the chart and list.
      void useDayLogStore.getState().load()
    }
  }

  return (
    <>
      <div className="body-field">
        <span className="body-label">HEIGHT (CM)</span>
        <div className="body-row">
          <button
            type="button"
            className="body-step"
            onClick={() => setHeight(step(height, -1, 170, 0))}
          >
            −
          </button>
          <input
            className="body-input"
            type="number"
            inputMode="numeric"
            placeholder="cm"
            value={height}
            onChange={(event) => {
              setHeight(event.target.value)
              setSaved(false)
            }}
          />
          <button
            type="button"
            className="body-step"
            onClick={() => setHeight(step(height, 1, 170, 0))}
          >
            +
          </button>
        </div>
      </div>

      <div className="body-field">
        <span className="body-label">BODYWEIGHT (KG)</span>
        <div className="body-row">
          <button
            type="button"
            className="body-step"
            onClick={() => setWeight(step(weight, -0.5, 70, 1))}
          >
            −
          </button>
          <input
            className="body-input"
            type="number"
            inputMode="decimal"
            placeholder="kg"
            value={weight}
            onChange={(event) => {
              setWeight(event.target.value)
              setSaved(false)
            }}
          />
          <button
            type="button"
            className="body-step"
            onClick={() => setWeight(step(weight, 0.5, 70, 1))}
          >
            +
          </button>
        </div>
      </div>

      <button type="button" className="body-save" onClick={() => void handleSave()}>
        SAVE
      </button>

      {/* Errors are shown by BodyPanel, outside the collapsible section. */}
      {saved && !errorMessage && <p className="body-ok">Saved.</p>}
    </>
  )
}

// ---- Shared stepper row: minus, input, plus (one row at any width) ----

interface StepperProps {
  label: string
  value: string
  onChange: (value: string) => void
  step: number
  start: number // used by − and + while the input is empty (a neutral starting point)
  decimals: number
}

function Stepper({ label, value, onChange, step, start, decimals }: StepperProps) {
  function move(amount: number) {
    const current = parse(value)
    const base = Number.isFinite(current) ? current : start
    onChange(String(Number(Math.max(0, base + amount).toFixed(decimals))))
  }
  return (
    <div className="body-field">
      <span className="body-label">{label}</span>
      <div className="body-row">
        <button type="button" className="body-step" aria-label={`${label} down`} onClick={() => move(-step)}>
          −
        </button>
        <input
          className="body-input"
          type="number"
          inputMode="decimal"
          aria-label={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <button type="button" className="body-step" aria-label={`${label} up`} onClick={() => move(step)}>
          +
        </button>
      </div>
    </div>
  )
}

function asText(value: number | undefined): string {
  return value === undefined ? '' : String(value)
}

const DELETE_CONFIRM_MS = 3000 // "TAP AGAIN" goes back to normal after this
const CONFIRM_MIN_MS = 400 // a confirmation tap must come at least this long after arming
const LIST_SHORT = 5 // weigh-ins shown by default
const LIST_LONG = 10 // after SHOW 10

// ---- 1. History: chart, today's weigh-in, newest weigh-ins ----

function WeightHistory({ body }: FormProps) {
  const weighIns = useDayLogStore((state) => state.weighIns)
  const chart = useDayLogStore((state) => state.chart)
  const saveWeight = useDayLogStore((state) => state.saveWeight)
  const deleteWeighIn = useDayLogStore((state) => state.deleteWeighIn)
  const [weight, setWeight] = useState(body ? String(body.weightKg) : '')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [armed, setArmed] = useState<string | null>(null)
  const [showLong, setShowLong] = useState(false)
  const armedAt = useRef(0)

  useEffect(() => {
    if (armed === null) {
      return
    }
    const timer = setTimeout(() => setArmed(null), DELETE_CONFIRM_MS)
    return () => clearTimeout(timer)
  }, [armed])

  async function handleWeighIn() {
    setBusy(true)
    setSaved(await saveWeight(parse(weight)))
    setBusy(false)
  }

  async function handleDelete(localDate: string, tapTime: number) {
    if (busy) {
      return
    }
    if (armed !== localDate) {
      armedAt.current = tapTime
      setArmed(localDate)
      setSaved(false)
      return
    }
    if (tapTime - armedAt.current < CONFIRM_MIN_MS) {
      return // too quick to be a deliberate second tap: stay armed
    }
    setArmed(null)
    setBusy(true)
    await deleteWeighIn(localDate)
    setBusy(false)
  }

  return (
    <>
      <WeightChart entries={chart} />
      <p className="body-note">LAST {CHART_DAYS} DAYS.</p>

      <Stepper
        label="TODAY'S WEIGHT (KG)"
        value={weight}
        onChange={(value) => {
          setWeight(value)
          setSaved(false)
        }}
        step={0.1}
        start={body?.weightKg ?? 70}
        decimals={1}
      />
      <button type="button" className="body-save" disabled={busy} onClick={() => void handleWeighIn()}>
        WEIGH IN TODAY
      </button>
      {saved && <p className="body-ok">WEIGH-IN SAVED. IT IS ALSO YOUR CURRENT WEIGHT.</p>}

      {weighIns.length > 0 && (
        <ul className="body-list">
          {weighIns.slice(0, showLong ? LIST_LONG : LIST_SHORT).map((entry) => {
            const isArmed = armed === entry.localDate
            return (
              <li key={entry.localDate} className="body-list-row">
                <span className="body-list-text">
                  {entry.localDate} · {entry.weightKg.toFixed(1)} KG
                </span>
                <button
                  type="button"
                  className={isArmed ? 'body-delete body-delete-armed' : 'body-delete'}
                  disabled={busy}
                  onClick={(event) => void handleDelete(entry.localDate, event.timeStamp)}
                >
                  {isArmed ? 'TAP AGAIN TO DELETE' : 'DELETE'}
                </button>
                {isArmed && (
                  <p className="body-list-confirm">
                    DELETES THIS WEIGH-IN ONLY. YOUR CURRENT WEIGHT STAYS UNCHANGED.
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {weighIns.length > LIST_SHORT && (
        <button
          type="button"
          className="body-more"
          aria-expanded={showLong}
          onClick={() => {
            setShowLong(!showLong)
            setArmed(null)
          }}
        >
          {showLong ? `SHOW ${LIST_SHORT}` : `SHOW ${LIST_LONG}`}
        </button>
      )}
    </>
  )
}

// ---- 2. Body fat estimate (US Navy formula) ----

const STATUS_TEXT = { in: 'IN RANGE', above: 'ABOVE', below: 'BELOW' } as const

function BodyFat({ body }: FormProps) {
  const today = useDayLogStore((state) => state.today)
  const saveMeasurements = useDayLogStore((state) => state.saveMeasurements)
  const setSex = useDayLogStore((state) => state.setSex)
  const setBodyFatRange = useDayLogStore((state) => state.setBodyFatRange)
  const [neck, setNeck] = useState(asText(today?.neckCm))
  const [waist, setWaist] = useState(asText(today?.waistCm))
  const [hips, setHips] = useState(asText(today?.hipsCm))
  const [minPct, setMinPct] = useState(asText(body?.bodyFatMinPct))
  const [maxPct, setMaxPct] = useState(asText(body?.bodyFatMaxPct))
  const [savedWhat, setSavedWhat] = useState<string | null>(null)

  if (!body) {
    return <p className="body-note">SAVE YOUR HEIGHT AND WEIGHT FIRST.</p>
  }
  const sex = body.sex
  const female = sex === 'female'
  const estimate =
    sex === undefined
      ? null
      : navyBodyFat({
          sex,
          heightCm: body.heightCm,
          neckCm: parse(neck),
          waistCm: parse(waist),
          ...(female ? { hipsCm: parse(hips) } : {}),
        })
  const range =
    body.bodyFatMinPct !== undefined && body.bodyFatMaxPct !== undefined
      ? { min: body.bodyFatMinPct, max: body.bodyFatMaxPct }
      : null
  const status = estimate !== null && range ? bodyFatStatus(estimate, range.min, range.max) : null

  async function handleMeasurements() {
    const ok = await saveMeasurements({
      neckCm: parse(neck),
      waistCm: parse(waist),
      ...(female ? { hipsCm: parse(hips) } : {}),
    })
    setSavedWhat(ok ? 'MEASUREMENTS SAVED FOR TODAY.' : null)
  }

  async function handleRange() {
    const ok = await setBodyFatRange(parse(minPct), parse(maxPct))
    setSavedWhat(ok ? 'TARGET RANGE SAVED.' : null)
  }

  const change = (setter: (value: string) => void) => (value: string) => {
    setter(value)
    setSavedWhat(null)
  }

  return (
    <>
      <span className="body-label">SEX (USED ONLY BY THE FORMULA)</span>
      <div className="body-chips">
        {(['male', 'female'] as const).map((option) => (
          <button
            key={option}
            type="button"
            className={sex === option ? 'body-chip body-chip-on' : 'body-chip'}
            aria-pressed={sex === option}
            onClick={() => void setSex(option)}
          >
            {option.toUpperCase()}
          </button>
        ))}
        <button type="button" className="body-chip" disabled={sex === undefined} onClick={() => void setSex(null)}>
          CLEAR
        </button>
      </div>

      <Stepper label="NECK (CM)" value={neck} onChange={change(setNeck)} step={0.5} start={38} decimals={1} />
      <Stepper label="WAIST (CM)" value={waist} onChange={change(setWaist)} step={0.5} start={85} decimals={1} />
      {female && (
        <Stepper label="HIPS (CM)" value={hips} onChange={change(setHips)} step={0.5} start={100} decimals={1} />
      )}

      <p className="body-result">
        {sex === undefined
          ? 'CHOOSE MALE OR FEMALE FOR AN ESTIMATE.'
          : estimate === null
            ? 'ENTER NECK AND WAIST' + (female ? ' AND HIPS' : '') + ' FOR AN ESTIMATE.'
            : `ESTIMATE ≈ ${estimate.toFixed(1)} % (US NAVY FORMULA). AN ESTIMATE, NOT A DIAGNOSIS.`}
      </p>
      <button type="button" className="body-save" onClick={() => void handleMeasurements()}>
        SAVE MEASUREMENTS
      </button>

      <span className="body-label body-label-gap">TARGET BODY FAT RANGE (%)</span>
      <div className="body-pair">
        <Stepper label="MIN %" value={minPct} onChange={change(setMinPct)} step={0.5} start={10} decimals={1} />
        <Stepper label="MAX %" value={maxPct} onChange={change(setMaxPct)} step={0.5} start={20} decimals={1} />
      </div>
      <button type="button" className="body-save" onClick={() => void handleRange()}>
        SAVE TARGET RANGE
      </button>

      {estimate !== null && range && status && (
        <p className="body-result">
          ESTIMATE ≈ {estimate.toFixed(1)} %. TARGET {range.min} TO {range.max} %. STATUS: {STATUS_TEXT[status.status]}.
        </p>
      )}
      {status?.belowHardFloor && (
        <p className="body-note">BELOW {BODY_FAT_HARD_FLOOR} %: NOTHING IS COUNTED FOR THIS ESTIMATE.</p>
      )}
      <p className="body-note">ESTIMATE ERROR IS ABOUT 3 TO 4 POINTS. WATCH THE TREND, NOT ONE READING.</p>
      {savedWhat && <p className="body-ok">{savedWhat}</p>}
    </>
  )
}

// ---- 3. Target weight range and goal progress ----

function WeightGoal({ body }: FormProps) {
  const weighIns = useDayLogStore((state) => state.weighIns)
  const setWeightRange = useDayLogStore((state) => state.setWeightRange)
  const [minKg, setMinKg] = useState(asText(body?.goalMinKg))
  const [maxKg, setMaxKg] = useState(asText(body?.goalMaxKg))
  const [started, setStarted] = useState(false)
  // Today's date, read once when the section appears (never during a redraw).
  const [todayDate] = useState(() => toLocalDate(Date.now()))

  if (!body) {
    return <p className="body-note">SAVE YOUR HEIGHT AND WEIGHT FIRST.</p>
  }
  const floorKg = safeFloorKg(body.heightCm)
  const topKg = referenceKg(body.heightCm)
  const goal =
    body.goalMinKg !== undefined &&
    body.goalMaxKg !== undefined &&
    body.goalStartKg !== undefined &&
    body.goalSetDate !== undefined
      ? goalProgress({
          heightCm: body.heightCm,
          goalMinKg: body.goalMinKg,
          goalMaxKg: body.goalMaxKg,
          startKg: body.goalStartKg,
          goalSetDate: body.goalSetDate,
          entries: weighIns,
          today: todayDate,
        })
      : null

  let goalLabel = ''
  if (goal) {
    if (goal.state === 'in') {
      goalLabel = 'IN TARGET RANGE'
    } else if (goal.state === 'floor') {
      goalLabel = 'BELOW THE SAFE FLOOR. NO PROGRESS COUNTED.'
    } else if (goal.state === 'none') {
      goalLabel = 'NO PROGRESS YET.'
    } else {
      goalLabel = `${goal.percent} % OF THE WAY ${goal.state === 'above' ? 'DOWN' : 'UP'} TO THE RANGE`
    }
  }

  async function handleRange() {
    setStarted(await setWeightRange(parse(minKg), parse(maxKg)))
  }

  return (
    <>
      <p className="body-note">
        SAFE FLOOR AT {body.heightCm} CM: {floorKg.toFixed(1)} KG (BMI {SAFE_FLOOR_BMI}).
      </p>
      <p className="body-note">
        REFERENCE RANGE (BMI {SAFE_FLOOR_BMI} TO {REFERENCE_BMI}): {floorKg.toFixed(1)} TO {topKg.toFixed(1)} KG.
        REFERENCE ONLY. NOT A LIMIT.
      </p>

      <span className="body-label">TARGET WEIGHT RANGE (KG)</span>
      <div className="body-pair">
        <Stepper
          label="MIN KG"
          value={minKg}
          onChange={(value) => {
            setMinKg(value)
            setStarted(false)
          }}
          step={0.5}
          start={floorKg}
          decimals={1}
        />
        <Stepper
          label="MAX KG"
          value={maxKg}
          onChange={(value) => {
            setMaxKg(value)
            setStarted(false)
          }}
          step={0.5}
          start={topKg}
          decimals={1}
        />
      </div>
      <p className="body-note">SAVING A NEW RANGE STARTS A NEW GOAL FROM TODAY.</p>
      <button type="button" className="body-save" onClick={() => void handleRange()}>
        SAVE RANGE
      </button>
      {started && body.goalStartKg !== undefined && (
        <p className="body-ok">
          NEW GOAL STARTED ON {body.goalSetDate} FROM {body.goalStartKg.toFixed(1)} KG.
        </p>
      )}

      {goal && (
        <div className="body-goal">
          <p className="body-result">
            TARGET {body.goalMinKg?.toFixed(1)} TO {body.goalMaxKg?.toFixed(1)} KG
            {goal.effectiveMinKg !== body.goalMinKg ? ` (COUNTED FROM ${goal.effectiveMinKg.toFixed(1)} KG)` : ''}.
          </p>
          <div
            className="body-bar"
            role="progressbar"
            aria-label="Goal progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={goal.percent}
          >
            <div className="body-bar-fill" style={{ width: `${goal.percent}%` }} />
          </div>
          <p className="body-result">{goalLabel}</p>
          {goal.needsWeighIn && <p className="body-note">NEEDS A WEIGH-IN THIS WEEK</p>}
          <p className="body-note">
            START {body.goalStartKg?.toFixed(1)} KG ON {body.goalSetDate}
            {goal.averageKg !== null ? ` · 7-DAY AVERAGE ${goal.averageKg.toFixed(1)} KG` : ''}.
          </p>
        </div>
      )}
      <p className="body-note">
        PROGRESS COUNTS AT MOST {GOAL_KG_PER_WEEK} KG PER WEEK. NOTHING COUNTS BELOW THE SAFE FLOOR.
      </p>
    </>
  )
}

// bodyStore.load() starts its message with this. Read only: used to tell a
// failed READ (calm line below) from a failed save (shown as the store says).
const LOAD_ERROR_START = 'Could not read body data'

function BodyPanel() {
  const status = useBodyStore((state) => state.status)
  const body = useBodyStore((state) => state.body)
  const errorMessage = useBodyStore((state) => state.errorMessage)
  const loadFailed = status === 'error' && errorMessage?.startsWith(LOAD_ERROR_START) === true
  const logStatus = useDayLogStore((state) => state.status)
  const logError = useDayLogStore((state) => state.errorMessage)
  const logRefused = useDayLogStore((state) => state.validationError)
  const loadLogs = useDayLogStore((state) => state.load)

  // The sections below start from the saved values: they only appear once
  // the day logs have been read.
  useEffect(() => {
    void loadLogs()
  }, [loadLogs])

  let summary: string
  if (status === 'loading') {
    summary = 'LOADING…'
  } else if (body) {
    const day = new Date(body.updatedAt).toLocaleDateString([], { day: 'numeric', month: 'short' })
    summary = `${body.weightKg} KG · UPDATED ${day}`
  } else {
    summary = 'NO BODY DATA YET'
  }

  return (
    <section className="panel body-panel">
      <Collapsible id="more.body" title="BODY" headingLevel={2} defaultOpen summary={summary}>
        <p className="body-note">
          Used to compare your lifts with your bodyweight. Stored only on this device. Update your
          weight whenever it changes.
        </p>

        {status === 'loading' && <p className="body-note">Loading...</p>}

        {status !== 'loading' && (
          <>
            <p className="body-status">
              {body
                ? 'Last updated: ' + new Date(body.updatedAt).toLocaleString()
                : 'No body data yet.'}
            </p>
            <BodyForm key={body ? body.updatedAt : 'none'} body={body} />

            {logStatus === 'loading' && <p className="body-note">LOADING WEIGH-INS…</p>}
            {logStatus !== 'loading' && (
              <>
                <Collapsible id="more.body.history" title="WEIGHT HISTORY" headingLevel={3} defaultOpen>
                  <WeightHistory body={body} />
                </Collapsible>
                <Collapsible id="more.body.fat" title="BODY FAT ESTIMATE" headingLevel={3}>
                  <BodyFat body={body} />
                </Collapsible>
                <Collapsible id="more.body.goal" title="TARGET WEIGHT RANGE" headingLevel={3}>
                  <WeightGoal body={body} />
                </Collapsible>
              </>
            )}
          </>
        )}
      </Collapsible>

      {/* Outside the section: closing it can never hide a problem. */}
      {loadFailed && (
        <p className="body-error">BODY DATA COULD NOT BE READ. YOUR SAVED DATA IS UNCHANGED.</p>
      )}
      {errorMessage && !loadFailed && <p className="body-error">{errorMessage}</p>}
      {logError && <p className="body-error">{logError}</p>}
      {logRefused && <p className="body-error">{logRefused}</p>}
    </section>
  )
}

export default BodyPanel