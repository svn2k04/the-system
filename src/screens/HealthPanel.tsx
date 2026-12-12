import { useState } from 'react'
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

function HealthPanel() {
  const status = useHealthStore((state) => state.status)
  const current = useHealthStore((state) => state.state)
  const changedAt = useHealthStore((state) => state.changedAt)
  const errorMessage = useHealthStore((state) => state.errorMessage)
  const setState = useHealthStore((state) => state.setState)
  const [pending, setPending] = useState<HealthState | null>(null)

  const pendingInfo = STATES.find((s) => s.id === pending)

  async function handleConfirm() {
    if (!pending) {
      return
    }
    await setState(pending)
    setPending(null)
  }

  return (
    <section className="panel health-panel">
      <h2>HEALTH</h2>
      <p className="health-note">
        You decide your state, based on what your own doctor told you. This app gives no medical
        advice and never changes your state by date.
      </p>

      {status === 'error' && <p className="health-error">{errorMessage}</p>}

      <div className="health-cards">
        {STATES.map((info) => {
          const selected = status === 'ready' && info.id === current
          return (
            <button
              key={info.id}
              type="button"
              className={
                'health-card health-' + info.id + (selected ? ' health-selected' : '')
              }
              disabled={status !== 'ready'}
              onClick={() => (info.id === current ? setPending(null) : setPending(info.id))}
            >
              <span className="health-label">{info.label}</span>
              <span className="health-summary">{info.summary}</span>
            </button>
          )
        })}
      </div>

      {status === 'ready' && (
        <p className="health-since">
          {changedAt === null
            ? 'No state has been set yet.'
            : 'Last changed: ' + formatDate(changedAt)}
        </p>
      )}

      {pendingInfo && (
        <div className="health-confirm">
          <p className="health-confirm-text">Change your state to {pendingInfo.label}?</p>
          {pendingInfo.id === 'normal' && (
            <p className="health-warning">
              Only choose Normal if you are medically cleared. The app cannot check this for you.
            </p>
          )}
          <div className="health-buttons">
            <button type="button" className="health-button" onClick={() => void handleConfirm()}>
              CONFIRM
            </button>
            <button
              type="button"
              className="health-button health-button-dim"
              onClick={() => setPending(null)}
            >
              CANCEL
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

export default HealthPanel