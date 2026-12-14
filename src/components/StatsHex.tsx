import { useId } from 'react'
import './StatsHex.css'
import { STAT_MAX, STAT_ORDER, isLockedStat, statsLabel } from '../engine/stats'
import type { StatValue } from '../engine/stats'

// Character-sheet hexagon: six stats, clockwise from the top (STAT_ORDER).
// Display only: the values come from src/engine/stats.ts (Status.tsx reads
// the data). stats = null draws the empty grid only (loading or not readable).
//
// variant 'mini' (Hunter card): the grid and polygon only, cropped to the
//   hexagon; role="img" with the stats as its label.
// variant 'full' (STATS panel): adds names and values ("—" when locked). It is
//   aria-hidden: the list under it carries the same stats as real text, so a
//   screen reader never reads them twice in a row.

const CX = 50
const CY = 50
const RADIUS = 28 // the 100 ring
const INNER_RINGS = [0.25, 0.5, 0.75] // the outer (100) ring is drawn on its own

// Full variant: each name + value block is centred at LABEL_RADIUS, about
// 14.6 x 11.4 units, so it stays clear of the shape (at most RADIUS plus its
// outline) and inside the 100 x 100 box.
const LABEL_RADIUS = 42
const NAME_DY = -3.2
const VALUE_DY = 3.8

// Mini: the hexagon (x 25.75..74.25, y 22..78) plus room for the strokes.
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

// How far out one stat is drawn: exactly value / 100, so 0 (and every locked
// stat) sits at the centre and 100 exactly on the outer ring. Clamped, and a
// non-number draws as 0, so the shape can never reach past the ring.
function drawShare(value: number, locked: boolean): number {
  if (locked || !Number.isFinite(value)) {
    return 0
  }
  return Math.min(Math.max(value / STAT_MAX, 0), 1)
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
  const shares = stats ? stats.map((stat) => drawShare(stat.value, stat.locked)) : null
  // No stat above 0: no shape at all. One: a hairline from the centre. Two: a
  // sliver. Accepted: it simply grows as stats rise.
  const hasShape = shares !== null && shares.some((share) => share > 0)
  // Unique per instance (the mini and full hex can both be on screen); only
  // letters, digits, - and _ so url(#...) is always valid.
  const clipId = `stats-clip-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const outer = polygon(STAT_ORDER.map(() => 1))

  const a11y = full ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label }

  return (
    <div className={full ? 'stats-hex stats-hex-full' : 'stats-hex stats-hex-mini'} {...a11y}>
      <svg viewBox={full ? FULL_VIEWBOX : MINI_VIEWBOX} aria-hidden="true">
        {/* The shape is clipped to the outer ring, so neither its fill nor
            the outer half of its outline can ever reach past it. */}
        <defs>
          <clipPath id={clipId}>
            <polygon points={outer} />
          </clipPath>
        </defs>
        {INNER_RINGS.map((ring) => (
          <polygon key={ring} className="stats-ring" points={polygon(STAT_ORDER.map(() => ring))} />
        ))}
        <polygon className="stats-ring stats-ring-outer" points={outer} />
        {STAT_ORDER.map((stat, i) => {
          const [x, y] = point(i, 1)
          return <line key={stat.id} className="stats-spoke" x1={CX} y1={CY} x2={x} y2={y} />
        })}

        {hasShape && shares && (
          <polygon className="stats-shape" points={polygon(shares)} clipPath={`url(#${clipId})`} />
        )}

        {full &&
          STAT_ORDER.map((stat, i) => {
            const locked = isLockedStat(stat.id)
            const a = angle(i)
            const lx = CX + LABEL_RADIUS * Math.cos(a)
            const ly = CY + LABEL_RADIUS * Math.sin(a)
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
              </g>
            )
          })}
      </svg>
    </div>
  )
}

export default StatsHex
