import { useSyncExternalStore } from 'react'
import {
  getViewportDebugState,
  subscribeViewportDebug,
  type ViewportSample,
} from './viewportProbe'
import './ViewportDebug.css'

// Hidden readout for the iPhone dock bug. Shows nothing unless it was turned
// on with 5 quick taps on the version line in MORE. Screen numbers only.

function formatSample(label: string, s: ViewportSample): string {
  const vv = s.vvHeight === null ? 'n/a' : `${s.vvHeight}/${s.vvOffsetTop}`
  const dock = s.dockBottom === null ? '—' : String(s.dockBottom)
  const count = s.count > 1 ? ` x${s.count}` : ''
  return (
    `${label}${count} t=${s.timeMs} ih=${s.innerHeight} vv=${vv} ch=${s.clientHeight} ` +
    `scr=${s.screenHeight} safe=${s.safeTop}/${s.safeBottom} dock=${dock} ${s.verdict}`
  )
}

function ViewportDebug() {
  const state = useSyncExternalStore(subscribeViewportDebug, getViewportDebugState)
  if (!state) return null

  const rows: { text: string; off: boolean }[] = [
    { text: formatSample('first:', state.first), off: false },
    state.dockFirst
      ? {
          text: formatSample('dock-first:', state.dockFirst),
          off: state.dockFirst.verdict.startsWith('OFF'),
        }
      : { text: 'dock-first: waiting for the dock…', off: false },
    ...state.recent.map((s) => ({
      text: formatSample(`${s.event}:`, s),
      off: s.verdict.startsWith('OFF'),
    })),
  ]

  return (
    <div className="vp-debug">
      <p className="vp-debug-title">VIEWPORT DEBUG · 5 taps on version line to hide</p>
      <p className="vp-debug-legend">
        ih=innerHeight vv=visualViewport height/offsetTop ch=clientHeight scr=screen.height
        safe=top/bottom dock=dock bottom
      </p>
      {rows.map((row, index) => (
        <p key={index} className={row.off ? 'vp-off' : undefined}>
          {row.text}
        </p>
      ))}
    </div>
  )
}

export default ViewportDebug
