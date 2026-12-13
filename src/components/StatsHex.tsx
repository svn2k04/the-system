import './StatsHex.css'
import { STAT_MAX, STAT_ORDER, isLockedStat, statsLabel } from '../engine/stats'
import type { StatValue } from '../engine/stats'

// Character-sheet hexagon: six stats, clockwise from the top (STAT_ORDER).
// Display only: the values come from src/engine/stats.ts (Status.tsx reads
// the data). stats = null draws the empty grid only (loading or not readable).
//
// variant 'mini' (Hunter card): the grid, polygon and dots only, cropped to
//   the hexagon; role="img" with the stats as its label.
// variant 'full' (STATS panel): adds names, values and lock dashes. It is
//   aria-hidden: the list under it carries the same stats as real text, so a
//   screen reader never reads them twice in a row.

const CX = 50
const CY = 50
const RADIUS = 28 // the 100 ring
const RINGS = [0.25, 0.5, 0.75, 1]
const LOCK_HALF = 1.5 // half the length of a locked axis's dash

// Full variant: each name + value block is centred at LABEL_RADIUS, about
// 14.6 x 11.4 units, so it stays at least about 3 units clear of the shape
// (at most RADIUS + the 1.8 dot) and inside the 100 x 100 box.
const LABEL_RADIUS = 42
const NAME_DY = -3.2
const VALUE_DY = 3.8

// Mini: the hexagon (x 25.75..74.25, y 22..78) plus room for strokes and dots.
const MINI_VIEWBOX = '19 19 62 62'
const FULL_VIEWBOX = '0 0 100 100'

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
  variant?: 'mini' | 'full'
}

function StatsHex({ stats, variant = 'mini' }: StatsHexProps) {
  const full = variant === 'full'
  const label = stats ? statsLabel(stats) : 'Stats: not available yet'
  const shares = stats ? stats.map((stat) => (stat.locked ? 0 : stat.value / STAT_MAX)) : null

  const a11y = full ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label }

  return (
    <div className={full ? 'stats-hex stats-hex-full' : 'stats-hex stats-hex-mini'} {...a11y}>
      <svg viewBox={full ? FULL_VIEWBOX : MINI_VIEWBOX} aria-hidden="true">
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

        {full &&
          STAT_ORDER.map((stat, i) => {
            const locked = isLockedStat(stat.id)
            const a = angle(i)
            const lx = CX + LABEL_RADIUS * Math.cos(a)
            const ly = CY + LABEL_RADIUS * Math.sin(a)
            const [vx, vy] = point(i, 1)
            // The dash runs across the axis (perpendicular to the spoke).
            const tx = -Math.sin(a) * LOCK_HALF
            const ty = Math.cos(a) * LOCK_HALF
            const value = stats ? stats[i] : null
            return (
              <g key={stat.id}>
                <text
                  className={locked ? 'stats-label stats-label-locked' : 'stats-label'}
                  x={lx}
                  y={ly + NAME_DY}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {stat.short}
                </text>
                {value && (
                  <text
                    className={locked ? 'stats-value stats-value-locked' : 'stats-value'}
                    x={lx}
                    y={ly + VALUE_DY}
                    textAnchor="middle"
                    dominantBaseline="central"
                  >
                    {locked ? '—' : value.value}
                  </text>
                )}
                {locked && <line className="stats-lock" x1={vx - tx} y1={vy - ty} x2={vx + tx} y2={vy + ty} />}
              </g>
            )
          })}
      </svg>
    </div>
  )
}

export default StatsHex
