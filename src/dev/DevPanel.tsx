import { useState } from 'react'
import type { CSSProperties } from 'react'
import './DevPanel.css'
import {
  MAX_LEVEL,
  getHunterRank,
  getLevelProgress,
  xpRequiredForLevel,
} from '../engine/progression'

const RANK_JUMPS = [
  { label: 'E', level: 1 },
  { label: 'D', level: 10 },
  { label: 'C', level: 25 },
  { label: 'B', level: 40 },
  { label: 'A', level: 60 },
]

// Test tool only. Uses no database and never touches real data.
function DevPanel() {
  const [level, setLevel] = useState(1)
  const [percent, setPercent] = useState(0)

  const start = xpRequiredForLevel(level)
  const span = level >= MAX_LEVEL ? 0 : xpRequiredForLevel(level + 1) - start
  const totalXp = start + Math.floor((percent / 100) * span)

  const progress = getLevelProgress(totalXp)
  const rank = getHunterRank(progress.level)
  const matches = progress.level === level

  const fillStyle = { '--fill': `${progress.fraction * 100}%` } as CSSProperties

  return (
    <section className="panel dev-panel">
      <h2>DEVELOPER MODE</h2>
      <p className="dev-banner">
        TEST ONLY. This simulator uses no database and never changes your real data.
      </p>

      <h3 className="dev-title">XP AND LEVEL SIMULATOR</h3>

      <label className="dev-label" htmlFor="dev-level">
        LEVEL: {level}
      </label>
      <input
        id="dev-level"
        className="dev-slider"
        type="range"
        min={1}
        max={MAX_LEVEL}
        value={level}
        onChange={(event) => setLevel(Number(event.target.value))}
      />

      <label className="dev-label" htmlFor="dev-percent">
        PROGRESS INTO LEVEL: {percent}%
      </label>
      <input
        id="dev-percent"
        className="dev-slider"
        type="range"
        min={0}
        max={99}
        value={percent}
        onChange={(event) => setPercent(Number(event.target.value))}
      />

      <div className="dev-jumps">
        {RANK_JUMPS.map((jump) => (
          <button
            key={jump.label}
            type="button"
            className="dev-jump"
            onClick={() => {
              setLevel(jump.level)
              setPercent(0)
            }}
          >
            RANK {jump.label}
          </button>
        ))}
      </div>

      <div className="dev-result">
        <p className="dev-line">TOTAL XP: {totalXp}</p>
        <p className="dev-line">ENGINE LEVEL: {progress.level}</p>
        <p className="dev-line">ENGINE RANK: {rank}</p>
        <p className="dev-line">
          {progress.xpForNext === null
            ? 'MAX LEVEL'
            : `${progress.xpIntoLevel} / ${progress.xpForNext} XP`}
        </p>
        <div className="dev-bar">
          <div className="dev-fill" style={fillStyle} />
        </div>
        <p className={matches ? 'dev-check dev-pass' : 'dev-check dev-fail'}>
          {matches ? 'CHECK PASSED: engine level matches slider' : 'CHECK FAILED: engine level differs from slider'}
        </p>
      </div>
    </section>
  )
}

export default DevPanel