import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import './Status.css'
import type { Profile } from '../storage/db'
import { TRIAL_CEILING_THIS_BATCH, getLevelProgress, rankRequirements } from '../engine/progression'
import type { LevelProgress, Requirement } from '../engine/progression'
import { getRankTheme } from '../data/rankThemes'
import type { RankId } from '../data/rankThemes'
import { BASIS_LABELS } from '../data/exerciseScoring'
import {
  GAME_TIERS_NOTE,
  MAIN_LIFTS,
  STANDARDS_CREDIT,
  STRENGTH_STANDARDS,
} from '../data/strengthStandards'
import type { MainLift } from '../data/strengthStandards'
import {
  ESTIMATED_RATING_CAP,
  PERSONAL_RATING_CAP,
  PILLARS,
  ratingToRank,
} from '../engine/strength'
import type { LiftResult, Pillar, SkipCounts } from '../engine/strength'
import { formatRating, ratingTierName } from '../engine/strengthSummary'
import type { OtherExerciseLine } from '../engine/strengthSummary'
import { useStrengthStore } from '../store/strengthStore'
import { readStatsTotals, readTodayHunterXp } from '../store/logStore'
import { STAT_INFO, STAT_ORDER, computeStats, statValueText, statsSummary } from '../engine/stats'
import StatsHex from '../components/StatsHex'
import { useRankPreview } from '../theme/rankTheme'
import Collapsible from '../components/Collapsible'
import HunterAvatar from '../components/HunterAvatar'

interface StatusProps {
  profile: Profile
}

const MAX_RATING = 7 // MONARCH
const PILLAR_LABELS: Record<Pillar, string> = { push: 'PUSH', pull: 'PULL', legs: 'LEGS' }
const REQUIREMENT_NAMES: Record<Requirement, string> = {
  level: 'LEVEL',
  strength: 'PHYSICAL GATE',
  trial: 'BOSS TRIALS',
}

// "A", "A AND B", "A, B AND C"
function joinNames(names: string[]): string {
  if (names.length <= 1) {
    return names.join('')
  }
  return names.slice(0, -1).join(', ') + ' AND ' + names[names.length - 1]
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

function rankName(id: RankId): string {
  return getRankTheme(id).name
}

function liftName(lift: MainLift): string {
  return STRENGTH_STANDARDS[lift].name
}

// Rounded DOWN to 0.1, so the screen never shows more than was lifted.
function formatAmount(value: number): string {
  return String(Math.floor(value * 10 + 1e-9) / 10)
}

function setWord(count: number): string {
  return count === 1 ? 'SET' : 'SETS'
}

function ratedLine(rating: number): string {
  return `${formatRating(rating)} / ${MAX_RATING} · ${ratingTierName(rating)} · RANK ${rankName(ratingToRank(rating))}`
}

// Calm reasons for sets that did not count. Only counts above 0 are listed.
function skipReasons(lift: MainLift, skipped: SkipCounts, withNoBodyweight: boolean): string[] {
  const lines: string[] = []
  if (skipped.unverified > 0) {
    lines.push(
      `${skipped.unverified} ${setWord(skipped.unverified)} NOT COUNTED: FAR ABOVE THE EXPECTED RANGE. IF THIS WAS A TYPO, YOU CAN DELETE IT IN TRAIN → LOG.`,
    )
  }
  if (skipped.overLimit > 0) {
    lines.push(`${skipped.overLimit} ${setWord(skipped.overLimit)} NOT COUNTED: ABOVE THE POSSIBLE LIMIT.`)
  }
  if (withNoBodyweight && skipped.noBodyweight > 0) {
    lines.push(
      `${skipped.noBodyweight} ${setWord(skipped.noBodyweight)} LOGGED WITHOUT A BODYWEIGHT: NOT RATED.`,
    )
  }
  if (skipped.notApplicable > 0) {
    lines.push(
      lift === 'pullup'
        ? `${skipped.notApplicable} WEIGHTED ${setWord(skipped.notApplicable)} NOT USED: THIS STANDARD COUNTS BODYWEIGHT REPS.`
        : `${skipped.notApplicable} ${setWord(skipped.notApplicable)} COULD NOT BE RATED.`,
    )
  }
  return lines
}

function liftLines(lift: MainLift, result: LiftResult): string[] {
  if (result.status === 'not-logged') {
    return ['NOT LOGGED YET.']
  }
  if (result.status === 'no-bodyweight') {
    return ['NOT RATED. LOGGED WITHOUT A BODYWEIGHT.']
  }
  if (result.status === 'no-valid-set') {
    return ['NOT COUNTED.', ...skipReasons(lift, result.skipped, true)]
  }
  const lines = [
    ratedLine(result.rating),
    lift === 'pullup'
      ? `BEST: ${formatAmount(result.value)} REPS`
      : `BEST ESTIMATED 1RM: ${formatAmount(result.value)} KG`,
  ]
  if (result.clamped !== null) {
    lines.push('BODYWEIGHT OUTSIDE THE TABLE: NEAREST ROW USED.')
  }
  return [...lines, ...skipReasons(lift, result.skipped, true)]
}

// Sets the typo guard kept out (unverified or over the limit), over all six lifts.
function notCountedSets(lifts: Readonly<Record<MainLift, LiftResult>>): number {
  let count = 0
  for (const lift of MAIN_LIFTS) {
    const result = lifts[lift]
    if (result.status === 'rated' || result.status === 'no-valid-set') {
      count += result.skipped.unverified + result.skipped.overLimit
    }
  }
  return count
}

// Closed MAIN LIFTS row, e.g. "3 OF 6 RATED" or "3 OF 6 RATED · ! 1 SET NOT COUNTED".
function mainLiftsSummary(lifts: Readonly<Record<MainLift, LiftResult>>): string {
  const rated = MAIN_LIFTS.filter((lift) => lifts[lift].status === 'rated').length
  const notCounted = notCountedSets(lifts)
  const base = `${rated} OF ${MAIN_LIFTS.length} RATED`
  return notCounted > 0 ? `${base} · ! ${notCounted} ${setWord(notCounted)} NOT COUNTED` : base
}

function otherLines(line: OtherExerciseLine): string[] {
  if (line.basis === 'estimated') {
    const result = line.result
    return result.status === 'rated'
      ? [`${formatRating(result.rating)} / ${ESTIMATED_RATING_CAP} · FROM ${liftName(line.relatedLift)}`]
      : ['NOT RATED.']
  }
  const lines: string[] = []
  if (line.rating === null || line.first === null || line.best === null) {
    lines.push('NOT RATED.')
  } else {
    const percent = Math.floor((line.best / line.first - 1) * 100 + 1e-9)
    lines.push(
      `${formatRating(line.rating)} / ${PERSONAL_RATING_CAP} · +${percent} % OVER YOUR FIRST LOG${line.atCap ? ' · CAP REACHED' : ''}`,
    )
  }
  if (line.ratioPending && line.relatedLift !== null) {
    lines.push(`${liftName(line.relatedLift)} RATIO PENDING. SCORED AS PERSONAL PROGRESS.`)
  }
  return lines
}

function ItemLines({ lines }: { lines: string[] }) {
  return (
    <>
      {lines.map((text, index) => (
        <span key={index} className="status-line">
          {text}
        </span>
      ))}
    </>
  )
}

function Status({ profile }: StatusProps) {
  const strengthStatus = useStrengthStore((state) => state.status)
  const summary = useStrengthStore((state) => state.summary)
  const bodyRecorded = useStrengthStore((state) => state.bodyRecorded)
  const loadStrength = useStrengthStore((state) => state.load)

  // Read the strength data every time STATUS opens (also after logging or
  // deleting a set on TRAIN, or a backup import on MORE). Read only.
  useEffect(() => {
    void loadStrength()
  }, [loadStrength])

  // Developer Mode preview (memory only). In a production build
  // import.meta.env.DEV is the constant false, so the avatar always shows the
  // real rank there. Only the AVATAR follows the preview: numeral, RANK chip
  // and everything else keep their real values.
  const previewRank = useRankPreview((state) => state.previewRank)

  // Today's Hunter XP for the pill: read only, every time STATUS opens.
  // null = not read (yet, or the read failed): the pill is simply not shown.
  const [todayXp, setTodayXp] = useState<number | null>(null)
  useEffect(() => {
    let active = true
    void readTodayHunterXp().then((value) => {
      if (active) {
        setTodayXp(value)
      }
    })
    return () => {
      active = false
    }
  }, [])

  // Lifetime totals for the stats hex: read only, every time STATUS opens.
  const [totals, setTotals] = useState<{ cardioMinutes: number; trainingDays: number } | null>(null)
  useEffect(() => {
    let active = true
    void readStatsTotals().then((value) => {
      if (active) {
        setTotals(value)
      }
    })
    return () => {
      active = false
    }
  }, [])

  // REAL data only (never the dev preview). null = the empty grid (loading or
  // not readable; no error text).
  const stats =
    summary && totals
      ? computeStats({
          pillars: {
            push: summary.gate.pillars.push.rating,
            pull: summary.gate.pillars.pull.rating,
            legs: summary.gate.pillars.legs.rating,
          },
          cardioMinutes: totals.cardioMinutes,
          trainingDays: totals.trainingDays,
        })
      : null

  const hunter = getLevelProgress(profile.hunterXp)
  const physical = getLevelProgress(profile.physicalXp)
  const gateRank: RankId = summary ? summary.gate.rank : 'E' // unproven until read
  // NOTE for batch 3: App.tsx still passes gateRank 'E' for the theme and
  // header. The result is the same while TRIAL_CEILING_THIS_BATCH is 'E'. When
  // trials arrive, App.tsx MUST use the strength store too, or the theme and
  // this screen would show different ranks.
  const reqs = rankRequirements({
    level: hunter.level,
    gateRank,
    trialCeiling: TRIAL_CEILING_THIS_BATCH,
  })
  const holding = (requirement: Requirement) =>
    reqs.heldBy.includes(requirement) && <span className="status-tag">HOLDING</span>
  // Same rule as the rows: the gate only "holds" once the strength data is read.
  const heldByNames = reqs.heldBy
    .filter((requirement) => requirement !== 'strength' || summary !== null)
    .map((requirement) => REQUIREMENT_NAMES[requirement])

  let gateText: string
  let physicalRank: string
  if (summary) {
    gateText = `QUALIFIES FOR ${rankName(summary.gate.rank)}`
    physicalRank = `RANK ${rankName(summary.gate.rank)}`
  } else if (strengthStatus === 'error') {
    gateText = 'UNAVAILABLE'
    physicalRank = 'RANK UNAVAILABLE'
  } else {
    gateText = 'CHECKING…'
    physicalRank = 'RANK …'
  }

  return (
    <>
      <section className="panel status-panel">
        <p className="status-name">{profile.hunterName}</p>
        <h2>HUNTER LEVEL</h2>
        <div className="hunter-top">
          <div className="hunter-main">
            <div className="hunter-block">
              <StatsHex stats={stats} variant="mini" />
              {/* "LV" + numeral as one block; data-digits lets the CSS shrink
                  the numeral so it fits beside the hex (wide layout only). */}
              <span className="hunter-lvblock">
                <span className="hunter-lv-label" aria-hidden="true">
                  LV
                </span>
                <span className="hunter-lv" data-digits={String(hunter.level).length}>
                  <span className="hunter-sr">LEVEL </span>
                  {hunter.level}
                </span>
              </span>
              <span className="hunter-rank">RANK {rankName(reqs.rank)}</span>
            </div>
          </div>
          {/* The REAL rank; in the dev build only, the previewed rank. */}
          <HunterAvatar
            rank={import.meta.env.DEV && previewRank ? previewRank : reqs.rank}
            size={140}
          />
        </div>
        <XpBar progress={hunter} />
        <div className="hunter-foot">
          {todayXp !== null && <span className="hunter-today">TODAY +{todayXp} XP</span>}
          <p className="status-xp">{xpText(hunter)}</p>
        </div>
        {hunter.xpForNext !== null && (
          <p className="hunter-next">
            {hunter.xpForNext - hunter.xpIntoLevel} XP TO LEVEL {hunter.level + 1}
          </p>
        )}

        <Collapsible
          id="status.requirements"
          title="RANK REQUIREMENTS"
          summary={`RANK ${rankName(reqs.rank)} · HELD BY ${joinNames(heldByNames)}`}
        >
        <p className="status-note">
          RANK {rankName(reqs.rank)}: HELD. THE LOWEST REQUIREMENT DECIDES YOUR RANK. LEVEL,
          PHYSICAL GATE AND BOSS TRIAL MUST ALL REACH THE NEXT RANK.
        </p>
        <dl className="status-reqs">
          <div className="status-req">
            <dt>LEVEL</dt>
            <dd>
              QUALIFIES FOR {rankName(reqs.levelRank)} {holding('level')}
            </dd>
          </div>
          <div className="status-req">
            <dt>PHYSICAL GATE</dt>
            <dd>
              {gateText} {summary && holding('strength')}
            </dd>
          </div>
          <div className="status-req">
            <dt>BOSS TRIALS</dt>
            <dd>
              NOT YET AVAILABLE {holding('trial')}
            </dd>
          </div>
        </dl>
        </Collapsible>
      </section>

      {/* STATS: the same `stats` as the card (no second calculation). The big
          hex is aria-hidden; the list below carries the stats as real text. */}
      <section className="panel status-panel">
        <Collapsible
          id="status.stats"
          title="STATS"
          headingLevel={2}
          defaultOpen
          summary={stats ? statsSummary(stats) : 'CHECKING…'}
        >
          <StatsHex stats={stats} variant="full" />
          <ul className="stats-list">
            {STAT_ORDER.map(({ id }, i) => {
              const info = STAT_INFO[id]
              return (
                <li key={id} className={info.locked ? 'stats-row stats-row-locked' : 'stats-row'}>
                  <span className="stats-row-head">
                    <span className="stats-row-name">{info.name.toUpperCase()}</span>
                    <span className="stats-row-value">{stats ? statValueText(stats[i]) : '…'}</span>
                  </span>
                  <span className="stats-row-explain">{info.explain}</span>
                </li>
              )
            })}
          </ul>
        </Collapsible>
      </section>

      <section className="panel status-panel">
        <h2>PHYSICAL EVOLUTION</h2>
        <div className="status-row">
          <span className="status-level">LV {physical.level}</span>
          <span className={summary ? 'status-rank' : 'status-rank status-rank-pending'}>
            {physicalRank}
          </span>
        </div>
        <XpBar progress={physical} />
        <p className="status-xp">{xpText(physical)}</p>

        <p className="status-note">PHYSICAL GATE: THE WEAKEST PILLAR DECIDES.</p>

        {strengthStatus === 'error' && (
          <p className="status-note">
            STRENGTH DATA COULD NOT BE READ. YOUR LOGGED SETS ARE UNCHANGED.
          </p>
        )}

        {bodyRecorded === false && (
          <div className="status-alert">
            <p className="status-note">
              NO BODYWEIGHT RECORDED. STRENGTH RATINGS NEED IT. RECORD IT IN MORE → BODY.
            </p>
            <p className="status-note">SETS LOGGED WITHOUT A BODYWEIGHT STAY UNRATED.</p>
          </div>
        )}

        {summary && (
          <>
            <h3 className="status-sub">PILLARS</h3>
            <ul className="status-list">
              {(Object.keys(PILLARS) as Pillar[]).map((pillar) => {
                const info = summary.gate.pillars[pillar]
                const [a, b] = PILLARS[pillar]
                return (
                  <li key={pillar} className="status-item">
                    <span className="status-item-head">
                      <span className="status-item-name">{PILLAR_LABELS[pillar]}</span>
                    </span>
                    <span className="status-line">
                      {info.fromLift === null
                        ? `UNPROVEN. LOG ${liftName(a)} OR ${liftName(b)} WITH A BODYWEIGHT RECORDED.`
                        : `${ratedLine(info.rating)} · FROM ${liftName(info.fromLift)}`}
                    </span>
                  </li>
                )
              })}
            </ul>

            <Collapsible
              id="status.main-lifts"
              title="MAIN LIFTS"
              summary={mainLiftsSummary(summary.lifts)}
              summaryAlert={notCountedSets(summary.lifts) > 0}
            >
              <ul className="status-list">
                {MAIN_LIFTS.map((lift) => (
                  <li key={lift} className="status-item">
                    <span className="status-item-head">
                      <span className="status-item-name">{liftName(lift)}</span>
                      <span className="status-tag">{BASIS_LABELS.published}</span>
                    </span>
                    <ItemLines lines={liftLines(lift, summary.lifts[lift])} />
                  </li>
                ))}
              </ul>
            </Collapsible>

            {summary.others.length > 0 && (
              <Collapsible
                id="status.other-exercises"
                title={`OTHER EXERCISES (${summary.others.length})`}
              >
                <p className="status-note">
                  THESE NEVER CHANGE YOUR RANK. ONLY PUBLISHED STANDARDS CAN.
                </p>
                <ul className="status-list">
                  {summary.others.map((line) => (
                    <li key={line.exerciseId} className="status-item">
                      <span className="status-item-head">
                        <span className="status-item-name">{line.name.toUpperCase()}</span>
                        <span className="status-tag">{BASIS_LABELS[line.basis]}</span>
                      </span>
                      <ItemLines lines={otherLines(line)} />
                    </li>
                  ))}
                </ul>
              </Collapsible>
            )}

            <Collapsible
              id="status.about-ratings"
              title="ABOUT THESE RATINGS"
              summary="SOURCES AND GAME TIERS"
            >
              <p className="status-credit">{STANDARDS_CREDIT}</p>
              <p className="status-credit">{GAME_TIERS_NOTE}</p>
            </Collapsible>
          </>
        )}
      </section>
    </>
  )
}

export default Status
