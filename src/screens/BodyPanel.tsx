import { useState } from 'react'
import './BodyPanel.css'
import Collapsible from '../components/Collapsible'
import type { BodyRecord } from '../storage/db'
import { useBodyStore } from '../store/bodyStore'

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

// bodyStore.load() starts its message with this. Read only: used to tell a
// failed READ (calm line below) from a failed save (shown as the store says).
const LOAD_ERROR_START = 'Could not read body data'

function BodyPanel() {
  const status = useBodyStore((state) => state.status)
  const body = useBodyStore((state) => state.body)
  const errorMessage = useBodyStore((state) => state.errorMessage)
  const loadFailed = status === 'error' && errorMessage?.startsWith(LOAD_ERROR_START) === true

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
          </>
        )}
      </Collapsible>

      {/* Outside the section: closing it can never hide a problem. */}
      {loadFailed && (
        <p className="body-error">BODY DATA COULD NOT BE READ. YOUR SAVED DATA IS UNCHANGED.</p>
      )}
      {errorMessage && !loadFailed && <p className="body-error">{errorMessage}</p>}
    </section>
  )
}

export default BodyPanel