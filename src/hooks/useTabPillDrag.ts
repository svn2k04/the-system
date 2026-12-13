import { useEffect, useRef } from 'react'
import type { MouseEvent, PointerEvent } from 'react'

// Press-and-drag for the dock's sliding pill (.tab-pill in App.css).
//
// The pill is positioned by --tab-index on .tab-bar. While dragging, this
// hook writes a FRACTIONAL index there directly and toggles plain classes on
// the buttons, so React does NOT re-render while the finger moves. The tab
// switch is committed once, on release.
//
// The dock is measured from the real CSS (border, padding, gap) and the tab
// count, so no layout numbers are duplicated here; only .tab-pill's calc()
// in App.css must match .tab-bar.
//
// Pointer-only enhancement: taps and keyboard use the buttons as before.

const DRAG_THRESHOLD_PX = 6 // below this it is a tap, never a drag
const SWALLOW_CLICK_MS = 400 // the click a browser may fire after a drag

interface Geometry {
  innerLeft: number // x of the first column's left edge
  col: number // column width
  step: number // column width + gap
}

interface DragState {
  pointerId: number
  startX: number
  grab: number // pointer x minus the pill's left edge at press
  geo: Geometry
  pos: number // fractional column index while dragging
  dragging: boolean
  preview: number // column whose label is lit, or -1
}

function measure(nav: HTMLElement, count: number): Geometry {
  const rect = nav.getBoundingClientRect()
  const cs = getComputedStyle(nav)
  const padL = parseFloat(cs.paddingLeft) || 0
  const padR = parseFloat(cs.paddingRight) || 0
  const gap = parseFloat(cs.columnGap) || 0
  const col = (nav.clientWidth - padL - padR - gap * (count - 1)) / count
  return { innerLeft: rect.left + nav.clientLeft + padL, col, step: col + gap }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function tabButtons(nav: HTMLElement): HTMLElement[] {
  return Array.from(nav.querySelectorAll<HTMLElement>('button.tab'))
}

// Removes every preview class (called on each finish and cancel).
function clearPreview(nav: HTMLElement): void {
  for (const button of tabButtons(nav)) {
    button.classList.remove('preview-on', 'preview-off')
  }
}

// Lights the label of column 'nearest'; dims the real active tab while the
// pill is over another column.
function showPreview(nav: HTMLElement, nearest: number, activeIndex: number): void {
  tabButtons(nav).forEach((button, i) => {
    button.classList.toggle('preview-on', i === nearest && i !== activeIndex)
    button.classList.toggle('preview-off', i === activeIndex && nearest !== activeIndex)
  })
}

export function useTabPillDrag(options: {
  count: number
  activeIndex: number
  onCommit: (index: number) => void
}) {
  const { count, activeIndex, onCommit } = options
  const navRef = useRef<HTMLElement | null>(null)
  const drag = useRef<DragState | null>(null)
  const swallowClick = useRef(false)
  const swallowTimer = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (swallowTimer.current !== null) window.clearTimeout(swallowTimer.current)
    }
  }, [])

  function setSwallow(on: boolean): void {
    if (swallowTimer.current !== null) {
      window.clearTimeout(swallowTimer.current)
      swallowTimer.current = null
    }
    swallowClick.current = on
    if (on) {
      // Never swallow a much later click (or a keyboard Enter/Space).
      swallowTimer.current = window.setTimeout(() => {
        swallowClick.current = false
        swallowTimer.current = null
      }, SWALLOW_CLICK_MS)
    }
  }

  function finish(target: number, commit: boolean): void {
    const nav = navRef.current
    const state = drag.current
    drag.current = null
    if (!nav || !state) return
    if (state.dragging) setSwallow(true)
    clearPreview(nav) // before React re-renders the buttons
    delete nav.dataset.drag // transition back on: the pill glides to 'target'
    nav.style.setProperty('--tab-index', String(target))
    if (commit && target !== activeIndex) onCommit(target)
  }

  function onPointerDown(e: PointerEvent<HTMLElement>): void {
    const nav = navRef.current
    if (!nav || drag.current) return // a second finger is ignored
    if (e.pointerType === 'mouse' && e.button !== 0) return
    setSwallow(false)
    const geo = measure(nav, count)
    const pillLeft = geo.innerLeft + activeIndex * geo.step
    if (e.clientX < pillLeft || e.clientX > pillLeft + geo.col) return // a normal tap
    drag.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      grab: e.clientX - pillLeft,
      geo,
      pos: activeIndex,
      dragging: false,
      preview: -1,
    }
    nav.dataset.drag = 'held'
  }

  function onPointerMove(e: PointerEvent<HTMLElement>): void {
    const nav = navRef.current
    const state = drag.current
    if (!nav || !state || e.pointerId !== state.pointerId) return
    if (!state.dragging) {
      if (Math.abs(e.clientX - state.startX) < DRAG_THRESHOLD_PX) return
      state.dragging = true
      nav.setPointerCapture(e.pointerId)
      nav.dataset.drag = 'dragging'
    }
    const { innerLeft, step } = state.geo
    state.pos = clamp((e.clientX - state.grab - innerLeft) / step, 0, count - 1)
    nav.style.setProperty('--tab-index', state.pos.toFixed(4))
    const nearest = Math.round(state.pos)
    if (nearest !== state.preview) {
      state.preview = nearest
      showPreview(nav, nearest, activeIndex)
    }
  }

  function onPointerUp(e: PointerEvent<HTMLElement>): void {
    const state = drag.current
    if (!state || e.pointerId !== state.pointerId) return
    if (state.dragging) finish(Math.round(state.pos), true)
    else finish(activeIndex, false) // a tap: the button's own click handles it
  }

  // pointercancel: the browser/iOS took the pointer. Snap back, no switch.
  function onPointerCancel(e: PointerEvent<HTMLElement>): void {
    const state = drag.current
    if (state && e.pointerId === state.pointerId) finish(activeIndex, false)
  }

  // lostpointercapture: only when the NAV itself lost capture mid-drag.
  // On touch the pressed <button> holds implicit capture; our
  // nav.setPointerCapture() makes the button lose it, and that event bubbles
  // here. It must be ignored, or it would end the drag as it starts.
  // After pointerup the drag is already finished, so this is a no-op.
  function onLostPointerCapture(e: PointerEvent<HTMLElement>): void {
    if (e.target !== e.currentTarget) return
    const state = drag.current
    if (state && state.dragging && e.pointerId === state.pointerId) {
      finish(activeIndex, false)
    }
  }

  function onClickCapture(e: MouseEvent<HTMLElement>): void {
    if (!swallowClick.current) return
    setSwallow(false)
    e.preventDefault()
    e.stopPropagation()
  }

  return {
    navRef,
    navHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onLostPointerCapture,
      onClickCapture,
    },
  }
}
