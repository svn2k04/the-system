import './SystemHeader.css'

interface SystemHeaderProps {
  // Progress into the current level, 0 to 1 (same value as the STATUS XP
  // bar). null = no profile data: the faint line only, nothing filled.
  fraction: number | null
  level: number | null // null = no profile data: empty chips
  rankName: string | null
}

// Display only: the values come from App.tsx (same level maths as STATUS).
function SystemHeader({ fraction, level, rankName }: SystemHeaderProps) {
  const clamped = fraction === null ? null : Math.min(Math.max(fraction, 0), 1)

  return (
    <header className="shell-header sys-header">
      <div className="sys-row">
        <h1 className="sys-title">
          <span className="sys-corner sys-corner-tl" aria-hidden="true" />
          <span className="sys-title-text">THE SYSTEM</span>
          <span className="sys-corner sys-corner-br" aria-hidden="true" />
        </h1>
      </div>

      <div className="sys-meta">
        <span className="sys-chip sys-chip-rank">{rankName !== null ? `RANK ${rankName}` : ''}</span>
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
        <span className="sys-chip">{level !== null ? `LV ${level}` : ''}</span>
      </div>
    </header>
  )
}

export default SystemHeader
