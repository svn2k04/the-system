import { useEffect, useRef, useState } from 'react'
import './HealthPanel.css'
import type { HealthState } from '../storage/db'
import { useHealthStore } from '../store/healthStore'

interface StateInfo {
  id: HealthState
  label: string
  summary: string
}

const STATES: StateInfo[] = [
  {
    id: 'normal',
    label: 'NORMAL',
    summary: 'No medical limits declared. Physical quests are allowed.',
  },
  {
    id: 'restricted',
    label: 'RESTRICTED',
    summary:
      'Limited activity. Physical quests are paused, streaks and penalties are frozen, and mental and study quests are lightened.',
  },
  {
    id: 'recovery',
    label: 'RECOVERY',
    summary:
      'Rest only. Physical quests are paused, streaks and penalties are frozen, and mental and study quests are lightened.',
  },
]

function formatDate(time: number): string {
  return new Date(time).toLocaleString()
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// The state changes ONLY when the user taps CONFIRM. Tapping a card just
// selects it (pending); tapping the current card again or CANCEL undoes that.
function HealthPanel() {
  const status = useHealthStore((state) => state.status)
  const current = useHealthStore((state) => state.state)
  const changedAt = useHealthStore((state) => state.changedAt)
  const errorMessage = useHealthStore((state) => state.errorMessage)
  const setState = useHealthStore((state) => state.setState)
  const [pending, setPending] = useState<HealthState | null>(null)
  const [saving, setSaving] = useState(false)
  const confirmRef = useRef<HTMLDivElement>(null)
  const radioRefs = useRef<Partial<Record<HealthState, HTMLInputElement | null>>>({})
  // After CONFIRM or CANCEL, focus goes back to the checked card (keyboard users).
  const refocusRef = useRef(false)

  const ready = status === 'ready'
  const shown = pending ?? (ready ? current : null) // the checked card
  const pendingInfo = STATES.find((s) => s.id === pending)

  // Bring CONFIRM into view when a state is selected. scroll-margin-bottom in
  // the CSS keeps it above the floating dock.
  useEffect(() => {
    if (pending === null) {
      return
    }
    confirmRef.current?.scrollIntoView({
      block: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    })
  }, [pending])

  // Runs after every render; only acts once the cards are enabled again.
  useEffect(() => {
    if (!refocusRef.current || pending !== null || saving) {
      return
    }
    refocusRef.current = false
    if (ready) {
      radioRefs.current[current]?.focus({ preventScroll: true })
    }
  })

  function choose(next: HealthState) {
    setPending(next === current ? null : next)
  }

  function cancel() {
    setPending(null)
    refocusRef.current = true
  }

  async function handleConfirm() {
    if (pending === null || saving) {
      return
    }
    const next = pending
    setSaving(true)
    try {
      await setState(next)
    } finally {
      setSaving(false)
      setPending(null)
      refocusRef.current = true
    }
  }

  return (
    <section className="panel health-panel">
      <h2>HEALTH</h2>
      <p className="health-note">
        You decide your state, based on what your own doctor told you. This app gives no medical
        advice and never changes your state by date.
      </p>

      {status === 'error' && <p className="health-error">{errorMessage}</p>}

      <fieldset className="health-cards" disabled={!ready || saving}>
        <legend className="health-legend">YOUR STATE</legend>
        {STATES.map((info) => {
          const isCurrent = ready && info.id === current
          const isPending = info.id === pending
          return (
            <label
              key={info.id}
              className={
                'health-card health-' +
                info.id +
                (isCurrent ? ' health-selected' : '') +
                (isPending ? ' health-pending' : '')
              }
            >
              <input
                ref={(element) => {
                  radioRefs.current[info.id] = element
                }}
                type="radio"
                className="health-radio"
                name="health-state"
                value={info.id}
                checked={shown === info.id}
                onChange={() => choose(info.id)}
              />
              <span className="health-head">
                <span className="health-label">{info.label}</span>
                {isCurrent && <span className="health-tag health-tag-current">CURRENT</span>}
                {isPending && <span className="health-tag health-tag-pending">SELECTED</span>}
              </span>
              <span className="health-summary">{info.summary}</span>
            </label>
          )
        })}
      </fieldset>

      {/* Always rendered, so the line is announced once, politely. */}
      <div className="health-status" role="status" aria-live="polite">
        {pendingInfo && (
          <>
            <p className="health-pending-line">
              <span className="health-pending-name">{pendingInfo.label}</span> SELECTED. NOT
              ACTIVE UNTIL YOU CONFIRM.
            </p>
            {pendingInfo.id === 'normal' && (
              <p className="health-warning">
                Only choose Normal if you are medically cleared. The app cannot check this for you.
              </p>
            )}
          </>
        )}
      </div>

      {pendingInfo && (
        <div className="health-buttons" ref={confirmRef}>
          <button
            type="button"
            className="health-button"
            disabled={saving}
            onClick={() => void handleConfirm()}
          >
            CONFIRM
          </button>
          <button
            type="button"
            className="health-button health-button-dim"
            disabled={saving}
            onClick={cancel}
          >
            CANCEL
          </button>
        </div>
      )}

      {ready && (
        <p className="health-since">
          {changedAt === null
            ? 'No state has been set yet.'
            : 'Last changed: ' + formatDate(changedAt)}
        </p>
      )}
    </section>
  )
}

export default HealthPanel
