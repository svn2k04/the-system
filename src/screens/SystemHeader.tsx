import { useState, useSyncExternalStore } from 'react'
import { getViewportDebugState, subscribeViewportDebug } from './viewportProbe'
import './SystemHeader.css'

// ---- TEMPORARY DIAGNOSTIC (blurred title on iPhone) --- remove after use ----
// Only while the hidden readout is on (5 taps on the version line in MORE):
// tapping the title cycles these looks; a label shows the active one.
// Kept in memory only. With the readout off: no class, handler or label.
const DIAG_LOOKS = [
  'CURRENT',
  'NO TEXT SHADOW',
  'NO BOOT ANIM',
  'PLAIN TITLE BOX',
  'PLAIN FONT SIZE',
  'EVERYTHING OFF',
  'LOWER HEADER',
]
// ---- END TEMPORARY DIAGNOSTIC ----

interface SystemHeaderProps {
  // Progress into the current level, 0 to 1 (same value as the STATUS XP
  // bar). null = no profile data: the faint line only, nothing filled.
  fraction: number | null
}

// Display only: the value comes from App.tsx (same level maths as STATUS).
function SystemHeader({ fraction }: SystemHeaderProps) {
  const clamped = fraction === null ? null : Math.min(Math.max(fraction, 0), 1)

  // ---- TEMPORARY DIAGNOSTIC ----
  const debugOn = useSyncExternalStore(subscribeViewportDebug, getViewportDebugState) !== null
  const [look, setLook] = useState(0)
  const diagClass = debugOn ? ` sys-diag-${look + 1}` : ''
  const nextLook = debugOn ? () => setLook((look + 1) % DIAG_LOOKS.length) : undefined
  // ---- END TEMPORARY DIAGNOSTIC ----

  return (
    <header className={`shell-header sys-header${diagClass}`}>
      <div className="sys-row">
        <h1 className="sys-title" onClick={nextLook}>
          <span className="sys-corner sys-corner-tl" aria-hidden="true" />
          <span className="sys-title-text">THE SYSTEM</span>
          <span className="sys-corner sys-corner-br" aria-hidden="true" />
        </h1>
      </div>

      <div
        className="sys-xp"
        role="progressbar"
        aria-label="Hunter XP to next level"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped === null ? undefined : Math.round(clamped * 100)}
      >
        {/* Not rendered at 0 %, so an empty line has no glow smudge. */}
        {clamped !== null && clamped > 0 && (
          <span className="sys-xp-fill" style={{ width: `${clamped * 100}%` }} />
        )}
      </div>

      {/* TEMPORARY DIAGNOSTIC label */}
      {debugOn && (
        <p className="sys-diag-label">
          DIAG {look + 1}/{DIAG_LOOKS.length} · {DIAG_LOOKS[look]}
        </p>
      )}
    </header>
  )
}

export default SystemHeader
