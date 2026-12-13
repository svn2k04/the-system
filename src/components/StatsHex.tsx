import './StatsHex.css'
import { STAT_MAX, STAT_ORDER, isLockedStat, statsLabel } from '../engine/stats'
import type { StatValue } from '../engine/stats'

// Character-sheet hexagon: six stats, clockwise from the top (STAT_ORDER).
// Display only: the values come from src/engine/stats.ts (Status.tsx reads
// the data). stats = null draws the empty grid only (loading or not readable).

const CX = 50
const CY = 52
const RADIUS = 28 // the 100 ring
const LABEL_RADIUS = 41
const RINGS = [0.25, 0.5, 0.75, 1]
const LOCK_HALF = 1.5 // half the length of a locked axis's dash

// Angle of axis i: the first at the top, then every 60 degrees clockwise.
function angle(index: number): number {
  return ((-90 + index * 60) * Math.PI) / 180
}

function point(index: number, share: number): [number, number] {
  const a = angle(index)
  return [CX + RADIUS * share * Math.cos(a), CY + RADIUS * share * Math.sin(a)]
}

function polygon(shares: readonly number[]): string {
  return shares.map((share, i) => point(i, share).map((n) => n.toFixed(2)).join(',')).join(' ')
}

interface StatsHexProps {
  stats: readonly StatValue[] | null
}

function StatsHex({ stats }: StatsHexProps) {
  const label = stats ? statsLabel(stats) : 'Stats: not available yet'
  const shares = stats ? stats.map((stat) => (stat.locked ? 0 : stat.value / STAT_MAX)) : null

  return (
    <div className="stats-hex" role="img" aria-label={label}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {RINGS.map((ring) => (
          <polygon key={ring} className="stats-ring" points={polygon(STAT_ORDER.map(() => ring))} />
        ))}
        {STAT_ORDER.map((stat, i) => {
          const [x, y] = point(i, 1)
          return <line key={stat.id} className="stats-spoke" x1={CX} y1={CY} x2={x} y2={y} />
        })}

        {stats && shares && (
          <>
            <polygon className="stats-shape" points={polygon(shares)} />
            {stats.map((stat, i) => {
              if (stat.locked) {
                return null
              }
              const [x, y] = point(i, shares[i])
              return <circle key={stat.id} className="stats-dot" cx={x} cy={y} r={1.8} />
            })}
          </>
        )}

        {STAT_ORDER.map((stat, i) => {
          const locked = isLockedStat(stat.id)
          const a = angle(i)
          const lx = CX + LABEL_RADIUS * Math.cos(a)
          const ly = CY + LABEL_RADIUS * Math.sin(a)
          const [vx, vy] = point(i, 1)
          // The dash runs across the axis (perpendicular to the spoke).
          const tx = -Math.sin(a) * LOCK_HALF
          const ty = Math.cos(a) * LOCK_HALF
          return (
            <g key={stat.id}>
              <text
                className={locked ? 'stats-label stats-label-locked' : 'stats-label'}
                x={lx}
                y={ly}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {stat.short}
              </text>
              {locked && <line className="stats-lock" x1={vx - tx} y1={vy - ty} x2={vx + tx} y2={vy + ty} />}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export default StatsHex
