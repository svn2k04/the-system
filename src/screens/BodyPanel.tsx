import { useState } from 'react'
import './BodyPanel.css'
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

      {errorMessage && <p className="body-error">{errorMessage}</p>}
      {saved && !errorMessage && <p className="body-ok">Saved.</p>}
    </>
  )
}

function BodyPanel() {
  const status = useBodyStore((state) => state.status)
  const body = useBodyStore((state) => state.body)

  return (
    <section className="panel body-panel">
      <h2>BODY</h2>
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
    </section>
  )
}

export default BodyPanel