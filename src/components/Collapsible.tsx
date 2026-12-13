import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import './Collapsible.css'

// One shared collapsible section: a real heading containing a button
// (aria-expanded, aria-controls) and a region that is `hidden` when closed
// (not shown, not focusable, not announced). Children stay mounted while
// closed, so typed values and pending previews are never lost.
//
// Open/closed is remembered per `id` on this device (localStorage), as a
// '1' or '0' only: never any data. If storage is unavailable the section
// still works, it just starts at its default next time.
//
// Errors and warnings must NOT be placed inside: keep them after the
// section, so closing it can never hide a problem.

const KEY_PREFIX = 'the-system.panel.'

function readOpen(id: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(KEY_PREFIX + id)
    if (value === '1') {
      return true
    }
    if (value === '0') {
      return false
    }
  } catch {
    // Storage unavailable: use the default.
  }
  return fallback
}

function writeOpen(id: string, open: boolean): void {
  try {
    localStorage.setItem(KEY_PREFIX + id, open ? '1' : '0')
  } catch {
    // Storage unavailable: the section still works, it is just not remembered.
  }
}

// Transition length of an element in ms, from the CSS (0 under reduced motion
// or when --anim-collapse is 0s).
function transitionMs(element: HTMLElement): number {
  const first = getComputedStyle(element).transitionDuration.split(',')[0].trim()
  const value = parseFloat(first)
  if (!Number.isFinite(value)) {
    return 0
  }
  return first.endsWith('ms') ? value : value * 1000
}

// Height of the pinned header, from html scroll-padding-top (index.css). That
// computes to plain px ("86px") in current browsers; if a browser ever reports
// it unresolved (NaN) or 0, measure the header itself, so the glide can never
// land under it.
function pinnedHeaderOffset(): number {
  const padding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)
  if (Number.isFinite(padding) && padding > 0) {
    return padding
  }
  const header = document.querySelector('.sys-header')
  return header ? header.getBoundingClientRect().bottom : 0
}

// Where a section's top should land: below the pinned header plus the
// section's own gap (scroll-margin-top), the same two values scrollIntoView
// adds up itself.
function topGapOf(element: HTMLElement): number {
  return pinnedHeaderOffset() + (parseFloat(getComputedStyle(element).scrollMarginTop) || 0)
}

// After an open: where (px from the screen top) the section's top should land,
// or null for "do not scroll". `top` and `bottom` are the section's edges on
// screen once fully open. The band runs from topGap (below the pinned header)
// to bottomLimit (scroll-margin-bottom above the screen bottom: clear of the
// dock, with a small gap).
//   1. header already at or above topGap: do not scroll
//   2. the opened section already ends above bottomLimit: do not scroll
//   3. it fits in the band: scroll the minimum, its bottom lands at bottomLimit
//   4. too tall: its header lands at topGap
function landingTop(element: HTMLElement, top: number, bottom: number): number | null {
  const topGap = topGapOf(element)
  const bottomLimit =
    window.innerHeight - (parseFloat(getComputedStyle(element).scrollMarginBottom) || 0)
  if (top <= topGap || bottom <= bottomLimit) {
    return null
  }
  const finalHeight = bottom - top
  return finalHeight <= bottomLimit - topGap ? bottomLimit - finalHeight : topGap
}

// CSS 'ease' = cubic-bezier(0.25, 0.1, 0.25, 1), so the scroll moves exactly
// like the height. KEEP IN SYNC with the 'ease' of .collapsible-body in Collapsible.css.
function cssEase(t: number): number {
  if (t <= 0) {
    return 0
  }
  if (t >= 1) {
    return 1
  }
  const curve = (p1: number, p2: number, s: number) =>
    3 * p1 * s * (1 - s) * (1 - s) + 3 * p2 * s * s * (1 - s) + s * s * s
  // Find the curve point whose x is t (x only rises): 20 halvings, error < 0.000001.
  let low = 0
  let high = 1
  let s = t
  for (let i = 0; i < 20; i++) {
    s = (low + high) / 2
    if (curve(0.25, 0.25, s) < t) {
      low = s
    } else {
      high = s
    }
  }
  return curve(0.1, 1, s)
}

// Keys that scroll the page: pressing one during a glide hands control back.
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])

// One glide at a time on the whole page: the newest open takes over.
let stopActiveGlide: (() => void) | null = null

// Scrolls so `root`'s top ends `landTop` px below the screen top, in step with
// its own section growing by `growBy` px over `ms`. Never fights the user:
// any touch, wheel, pointer press, scroll key or outside scroll stops it.
function glideWithGrowth(root: HTMLElement, landTop: number, growBy: number, ms: number): () => void {
  stopActiveGlide?.()
  const page = document.documentElement
  const startY = window.scrollY
  // Clamp with the FINAL page height (now + what the section will still grow).
  const maxY = Math.max(startY, page.scrollHeight + growBy - window.innerHeight)
  let lastSet = startY
  let startTime = -1
  let frame = 0

  function stop() {
    cancelAnimationFrame(frame)
    window.removeEventListener('wheel', stop)
    window.removeEventListener('touchstart', stop)
    window.removeEventListener('pointerdown', stop)
    window.removeEventListener('keydown', onKey)
    if (stopActiveGlide === stop) {
      stopActiveGlide = null
    }
  }

  function onKey(event: KeyboardEvent) {
    if (SCROLL_KEYS.has(event.key)) {
      stop()
    }
  }

  function step(now: number) {
    // Moved by something else (scrollbar drag, momentum): let go.
    const reachable = Math.min(lastSet, page.scrollHeight - window.innerHeight)
    if (Math.abs(window.scrollY - reachable) > 2) {
      stop()
      return
    }
    if (startTime < 0) {
      startTime = now
    }
    const progress = Math.min(1, (now - startTime) / ms)
    // The header's place on the page, read each frame (a section above may move too).
    const target = Math.min(maxY, window.scrollY + root.getBoundingClientRect().top - landTop)
    const y = startY + (target - startY) * cssEase(progress)
    window.scrollTo(0, y)
    lastSet = window.scrollY // where the browser actually put the page (it may hold back while the page grows)
    if (progress < 1) {
      frame = requestAnimationFrame(step)
    } else {
      stop()
    }
  }

  window.addEventListener('wheel', stop, { passive: true })
  window.addEventListener('touchstart', stop, { passive: true })
  window.addEventListener('pointerdown', stop)
  window.addEventListener('keydown', onKey)
  stopActiveGlide = stop
  frame = requestAnimationFrame(step)
  return stop
}

interface CollapsibleProps {
  id: string // stable storage key, e.g. 'more.body'
  title: string
  summary?: string // shown only while closed
  summaryAlert?: boolean // the summary carries a warning: shown brighter
  defaultOpen?: boolean
  headingLevel?: 2 | 3 // h2 for MORE panels, h3 for sections inside a panel
  children: ReactNode
}

function Collapsible({
  id,
  title,
  summary,
  summaryAlert = false,
  defaultOpen = false,
  headingLevel = 3,
  children,
}: CollapsibleProps) {
  // Read once at mount (tabs remount on every visit).
  // open:     the logical state (aria-expanded, chevron, storage).
  // expanded: what the CSS height aims for (1fr).
  // settled:  no open/close animation is running.
  const [open, setOpen] = useState(() => readOpen(id, defaultOpen))
  const [expanded, setExpanded] = useState(open)
  const [settled, setSettled] = useState(true)
  const domId = useId()
  const buttonId = domId + '-button'
  const regionId = domId + '-region'
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  const rootRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  // Set ONLY by a real tap or key press that opens the section: never on
  // mount, never for a restored open state, never on close.
  const scrollOnOpenRef = useRef(false)

  function toggle() {
    const next = !open
    scrollOnOpenRef.current = next // a close (even mid-open) cancels a pending scroll
    setOpen(next)
    writeOpen(id, next)
    setSettled(false)
    if (!next) {
      setExpanded(false) // close: start shrinking now (content stays shown, but inert)
    }
  }

  // OPEN: the region was display:none. Show it at 0fr for one frame, then grow.
  useEffect(() => {
    if (!open || expanded) {
      return
    }
    const frame = requestAnimationFrame(() => {
      void bodyRef.current?.offsetHeight // fixes the 0fr starting point so the transition runs
      setExpanded(true)
    })
    return () => cancelAnimationFrame(frame)
  }, [open, expanded])

  // GLIDE: a user OPEN scrolls ONLY WHEN NEEDED, WHILE the section grows (same
  // duration and easing), so opening reads as one motion. See landingTop.
  useEffect(() => {
    if (!open || !expanded || !scrollOnOpenRef.current) {
      return
    }
    const root = rootRef.current
    const body = bodyRef.current
    const inner = innerRef.current
    if (!root || !body || !inner) {
      return
    }
    const ms = transitionMs(body)
    if (ms <= 0) {
      return // instant (reduced motion or 0s): the SCROLL effect jumps after settling
    }
    scrollOnOpenRef.current = false
    const rect = root.getBoundingClientRect()
    // .collapsible-inner clips while opening, so its scrollHeight is the full
    // content height: what the section will still grow by is that minus now.
    const growBy = Math.max(0, inner.scrollHeight - body.getBoundingClientRect().height)
    const landTop = landingTop(root, rect.top, rect.bottom + growBy)
    if (landTop === null) {
      return
    }
    return glideWithGrowth(root, landTop, growBy, ms)
  }, [open, expanded])

  // SETTLE: when the height transition ends; a timeout as fallback; at once if 0 s.
  useEffect(() => {
    if (settled || open !== expanded) {
      return
    }
    const body = bodyRef.current
    if (!body) {
      return
    }
    const ms = transitionMs(body)
    const finish = () => setSettled(true)
    const onEnd = (event: TransitionEvent) => {
      if (event.target === body && event.propertyName === 'grid-template-rows') {
        finish()
      }
    }
    body.addEventListener('transitionend', onEnd)
    const timer = setTimeout(finish, ms > 0 ? ms + 120 : 0)
    return () => {
      body.removeEventListener('transitionend', onEnd)
      clearTimeout(timer)
    }
  }, [settled, open, expanded])

  // SCROLL: instant opens only (reduced motion or --anim-collapse 0s): GLIDE
  // handles animated ones. After the open has settled (the page has its final
  // height), scroll ONLY WHEN NEEDED, by the same rule (landingTop).
  useEffect(() => {
    if (!settled || !open || !scrollOnOpenRef.current) {
      return
    }
    scrollOnOpenRef.current = false
    const frame = requestAnimationFrame(() => {
      const element = rootRef.current
      if (!element) {
        return
      }
      const rect = element.getBoundingClientRect()
      const landTop = landingTop(element, rect.top, rect.bottom)
      if (landTop === null) {
        return
      }
      // If the page is too short, the browser scrolls as far as it can.
      window.scrollBy({
        top: rect.top - landTop,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [settled, open])

  return (
    <div
      ref={rootRef}
      className={
        'collapsible collapsible-h' +
        headingLevel +
        (open ? ' collapsible-open' : '') +
        (expanded ? ' collapsible-expanded' : '') +
        (settled ? ' collapsible-settled' : '')
      }
    >
      <Heading className="collapsible-heading">
        <button
          type="button"
          id={buttonId}
          className="collapsible-toggle"
          aria-expanded={open}
          aria-controls={regionId}
          onClick={toggle}
        >
          <span className="collapsible-text">
            <span className="collapsible-title">{title}</span>
            {!open && summary && (
              <span
                className={summaryAlert ? 'collapsible-summary collapsible-alert' : 'collapsible-summary'}
              >
                {summary}
              </span>
            )}
          </span>
          <span className="collapsible-chevron" aria-hidden="true" />
        </button>
      </Heading>
      {/* Closing: inert at once (nothing inside can be focused or read while it
          shrinks), then hidden (display: none) once the close has settled. */}
      <div
        ref={bodyRef}
        id={regionId}
        role="region"
        aria-labelledby={buttonId}
        className="collapsible-body"
        hidden={!open && settled}
        inert={!open}
      >
        <div ref={innerRef} className="collapsible-inner">
          <div className="collapsible-content">{children}</div>
        </div>
      </div>
    </div>
  )
}

export default Collapsible
