import { chartPoints } from '../engine/body'
import type { WeighIn } from '../engine/body'
import './WeightChart.css'

// Weight history as a plain SVG line (no library, no animation).
// The SVG stretches to the panel width; line and dot sizes stay in screen
// pixels through vector-effect: non-scaling-stroke. All text is normal HTML
// under the chart, never inside the SVG.

const VIEW_WIDTH = 300
const VIEW_HEIGHT = 120
const PAD = 6 // keeps the round dots inside the box

interface WeightChartProps {
  entries: readonly WeighIn[] // oldest first
}

function kg(value: number): string {
  return value.toFixed(1)
}

export default function WeightChart({ entries }: WeightChartProps) {
  if (entries.length === 0) {
    return <p className="weight-chart-empty">NO WEIGH-INS YET</p>
  }

  // chartPoints works in the inner box; shift every point by the padding.
  const points = chartPoints(entries, VIEW_WIDTH - 2 * PAD, VIEW_HEIGHT - 2 * PAD)
    .split(' ')
    .filter((pair) => pair !== '')
    .map((pair) => {
      const [x, y] = pair.split(',').map(Number)
      return { x: x + PAD, y: y + PAD }
    })
  const line = points.map((p) => `${p.x},${p.y}`).join(' ')
  // A zero-length stroke with round caps draws a round dot at any SVG size.
  const dots = points.map((p) => `M${p.x} ${p.y}h0`).join(' ')

  const weights = entries.map((e) => e.weightKg)
  const min = Math.min(...weights)
  const max = Math.max(...weights)
  const first = entries[0]
  const last = entries[entries.length - 1]
  const label =
    `Weight chart: ${entries.length} weigh-in${entries.length === 1 ? '' : 's'} ` +
    `from ${first.localDate} to ${last.localDate}, ` +
    `range ${kg(min)} to ${kg(max)} kg, latest ${kg(last.weightKg)} kg.`

  return (
    <div className="weight-chart">
      <svg
        className="weight-chart-svg"
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={label}
      >
        {points.length > 1 && <polyline className="weight-chart-line" points={line} />}
        <path className="weight-chart-dot" d={dots} />
      </svg>
      <p className="weight-chart-range">
        MIN {kg(min)} KG · MAX {kg(max)} KG
      </p>
      <p className="weight-chart-dates">
        {first.localDate === last.localDate ? first.localDate : `${first.localDate} → ${last.localDate}`}
      </p>
    </div>
  )
}
