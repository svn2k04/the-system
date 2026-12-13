import { useRef, type MouseEvent } from 'react'
import './AppInfo.css'
import { toggleViewportDebug } from './viewportProbe'

// Hidden gesture: 5 taps within 3 seconds turns the viewport readout on or off.
const TAPS_NEEDED = 5
const TAP_WINDOW_MS = 3000

// Shows which build is installed. Both values are fixed when the app is built
// (see define in vite.config.ts); nothing here reads the clock.
function AppInfo() {
  const taps = useRef<number[]>([])

  function handleTap(event: MouseEvent<HTMLParagraphElement>) {
    const now = event.timeStamp
    const recent = [...taps.current.filter((t) => now - t < TAP_WINDOW_MS), now]
    if (recent.length >= TAPS_NEEDED) {
      taps.current = []
      toggleViewportDebug()
    } else {
      taps.current = recent
    }
  }

  return (
    <p className="app-info" onClick={handleTap}>
      THE SYSTEM v{__APP_VERSION__} · built {__BUILD_DATE__}
    </p>
  )
}

export default AppInfo
