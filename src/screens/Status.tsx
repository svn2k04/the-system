import type { CSSProperties } from 'react'
import './Status.css'
import type { Profile } from '../storage/db'
import { TRIAL_CEILING_THIS_BATCH, getLevelProgress, hunterRank } from '../engine/progression'
import type { LevelProgress } from '../engine/progression'
import { getRankTheme } from '../data/rankThemes'

interface StatusProps {
  profile: Profile
}

function XpBar({ progress }: { progress: LevelProgress }) {
  const style = { '--fill': `${progress.fraction * 100}%` } as CSSProperties
  return (
    <div className="xp-bar">
      <div className="xp-fill" style={style} />
    </div>
  )
}

function xpText(progress: LevelProgress): string {
  if (progress.xpForNext === null) {
    return 'MAX LEVEL'
  }
  return `${progress.xpIntoLevel} / ${progress.xpForNext} XP`
}

function Status({ profile }: StatusProps) {
  const hunter = getLevelProgress(profile.hunterXp)
  const physical = getLevelProgress(profile.physicalXp)
  // Same rule as App.tsx: strength gate not connected yet (unproven = E),
  // trial ceiling E until batch 3.
  const rank = hunterRank({
    level: hunter.level,
    gateRank: 'E',
    trialCeiling: TRIAL_CEILING_THIS_BATCH,
  })

  return (
    <>
      <section className="panel status-panel">
        <p className="status-name">{profile.hunterName}</p>
        <h2>HUNTER LEVEL</h2>
        <div className="status-row">
          <span className="status-level">LV {hunter.level}</span>
          <span className="status-rank">RANK {getRankTheme(rank).name}</span>
        </div>
        <XpBar progress={hunter} />
        <p className="status-xp">{xpText(hunter)}</p>
      </section>

      <section className="panel status-panel status-panel-second">
        <h2>PHYSICAL EVOLUTION</h2>
        <div className="status-row">
          <span className="status-level">LV {physical.level}</span>
          <span className="status-rank status-rank-pending">RANK NOT YET DEFINED</span>
        </div>
        <XpBar progress={physical} />
        <p className="status-xp">{xpText(physical)}</p>
      </section>
    </>
  )
}

export default Status