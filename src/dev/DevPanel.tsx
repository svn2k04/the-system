import { useState } from 'react'
import type { CSSProperties } from 'react'
import './DevPanel.css'
import Collapsible from '../components/Collapsible'
import HunterAvatar from '../components/HunterAvatar'
import {
  LEVEL_RANKS,
  MAX_LEVEL,
  TRIAL_CEILING_THIS_BATCH,
  getLevelProgress,
  hunterRank,
  levelToRank,
  xpRequiredForLevel,
} from '../engine/progression'
import { RANK_THEMES, getRankTheme } from '../data/rankThemes'
import { useRankPreview } from '../theme/rankTheme'
import { runEngineSelfCheck } from './engineSelfCheck'
import type { CheckReport } from './engineSelfCheck'

// One jump button per rank, read from the engine's level-to-rank table.
const RANK_JUMPS = LEVEL_RANKS.map((step) => ({ label: step.rank, level: step.minLevel }))

// Test tool only. Uses no database and never touches real data.
function DevPanel() {
  const [level, setLevel] = useState(1)
  const [percent, setPercent] = useState(0)
  // Engine self-check result (memory only; synthetic numbers, no database).
  const [report, setReport] = useState<CheckReport | null>(null)
  const previewRank = useRankPreview((state) => state.previewRank)
  const setPreview = useRankPreview((state) => state.setPreview)
  const clearPreview = useRankPreview((state) => state.clearPreview)
  const previewXp = useRankPreview((state) => state.previewXp)
  const setPreviewXp = useRankPreview((state) => state.setPreviewXp)

  const start = xpRequiredForLevel(level)
  const span = level >= MAX_LEVEL ? 0 : xpRequiredForLevel(level + 1) - start
  const totalXp = start + Math.floor((percent / 100) * span)

  const progress = getLevelProgress(totalXp)
  const levelRank = levelToRank(progress.level)
  // The real rule, with the strength gate unproven (E) and this batch's trial ceiling.
  const realRank = hunterRank({
    level: progress.level,
    gateRank: 'E',
    trialCeiling: TRIAL_CEILING_THIS_BATCH,
  })
  const matches = progress.level === level

  const fillStyle = { '--fill': `${progress.fraction * 100}%` } as CSSProperties

  return (
    <section className="panel dev-panel">
      <Collapsible
        id="more.dev"
        title="DEVELOPER MODE"
        headingLevel={2}
        summary="SIMULATOR, THEME PREVIEW, SELF-CHECK"
      >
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
        style={{ '--slider-fill': (level - 1) / (MAX_LEVEL - 1) } as CSSProperties}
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
        style={{ '--slider-fill': percent / 99 } as CSSProperties}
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
        <p className="dev-line">LEVEL RANK: {getRankTheme(levelRank).name}</p>
        <p className="dev-line">
          REAL RANK: {getRankTheme(realRank).name} (strength unproven, trials not yet available)
        </p>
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
        <p className="dev-line">
          {previewXp !== null
            ? `HEADER BAR SHOWS SIMULATED XP: ${previewXp} (REAL RANK resets)`
            : 'HEADER BAR SHOWS YOUR REAL XP'}
        </p>
        <div className="dev-jumps">
          <button type="button" className="dev-jump" onClick={() => setPreviewXp(totalXp)}>
            SHOW IN HEADER
          </button>
        </div>
      </div>

      <h3 className="dev-title">RANK THEME PREVIEW</h3>
      <p className="dev-line">
        {previewRank
          ? `PREVIEWING: ${getRankTheme(previewRank).name} (not your real rank)`
          : 'SHOWING YOUR REAL RANK'}
      </p>
      <div className="dev-jumps">
        {RANK_THEMES.map((theme) => (
          <button
            key={theme.id}
            type="button"
            className="dev-jump"
            aria-pressed={previewRank === theme.id}
            onClick={() => setPreview(theme.id)}
          >
            {theme.name}
          </button>
        ))}
        <button type="button" className="dev-jump" onClick={clearPreview}>
          REAL RANK
        </button>
      </div>

      {/* The avatar of the previewed rank (else the simulator's rank), next to
          the theme colours. Display only: no data. */}
      <div style={{ display: 'flex', justifyContent: 'center', margin: '22px 0 10px' }}>
        <HunterAvatar rank={previewRank ?? realRank} size={120} />
      </div>

      <h3 className="dev-title" style={{ marginTop: 24 }}>
        ENGINE SELF-CHECK
      </h3>
      <p className="dev-line">
        Strength, level and rank engine. Synthetic numbers; no database, never touches real data.
      </p>
      <div className="dev-jumps">
        <button type="button" className="dev-jump" onClick={() => setReport(runEngineSelfCheck())}>
          RUN
        </button>
      </div>
      {report && (
        <div className="dev-result">
          <p className={report.passed === report.total ? 'dev-check dev-pass' : 'dev-check dev-fail'}>
            {report.passed === report.total ? 'ALL PASSED' : 'SOME FAILED'}: {report.passed} / {report.total}
          </p>
          {report.results.map((r, i) => (
            <p key={i} className={r.pass ? 'dev-check dev-pass' : 'dev-check dev-fail'}>
              {r.pass ? 'PASS' : 'FAIL'} {r.name}
              {r.pass ? '' : ` | expected ${r.expected} | got ${r.actual}`}
            </p>
          ))}
        </div>
      )}
      </Collapsible>
    </section>
  )
}

export default DevPanel