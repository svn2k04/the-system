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

// ---- Liquid shape while dragging (tune here) ----
// Written as --pill-sx / --pill-sy on the pill only while dragging; at rest
// both are unset (scale 1). Off entirely with prefers-reduced-motion.
// The pill only ever gets THINNER (scaleX <= 1) and a little taller:
// scaleX 0.95 (slow, over a tab) down to ~0.77 (fast, midway between tabs);
// scaleY 1.0 up to ~1.08 (44px pill -> ~47.6px, inside the 4px padding).
const GRAB_THIN = 0.05 // fraction of width lost when picked up (0.05 = 5 % thinner), eased in
const PINCH = 0.1 // fraction of width lost at the midpoint between two tabs (0 over a tab)
const SQUEEZE_PER_SPEED = 0.08 // fraction of width lost per 1 px/ms of drag speed (1 px/ms = 1000 px/s)
const MAX_SQUEEZE = 0.1 // cap on the speed squeeze (fraction of width, 0.1 = 10 % thinner)
const FATTEN = 0.4 // height gained per unit of squeeze (fraction; 0.1 squeeze gives +4 % height)
const LIFT_Y = 0.04 // fraction of height gained when picked up (0.04 = +4 %), eased in
const SPEED_SMOOTHING = 0.25 // per 60 Hz frame, share of the new speed taken in (0..1; lower = softer)
const LIFT_SMOOTHING = 0.2 // per 60 Hz frame, share of the remaining lift added (0..1)
const FRAME_MS = 1000 / 60 // reference frame for the smoothing factors
const MAX_FRAME_MS = 50 // a late frame (or a background tab) counts as at most 50 ms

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
  // Liquid shape (only used while the morph loop runs):
  pill: HTMLElement | null
  lastPos: number // pos at the previous frame (tab units)
  lastTime: number | null // timestamp of the previous frame (ms); null = first frame
  speed: number // smoothed speed in px/ms (signed)
  lift: number // 0 -> 1 as the "picked up" shape eases in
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

// Frame-rate independent smoothing: the same feel at 60 and 120 Hz.
function smoothing(perFrame: number, dt: number): number {
  return 1 - Math.pow(1 - perFrame, dt / FRAME_MS)
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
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
  const frameId = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (swallowTimer.current !== null) window.clearTimeout(swallowTimer.current)
      if (frameId.current !== null) cancelAnimationFrame(frameId.current)
      const pill = drag.current?.pill
      pill?.style.removeProperty('--pill-sx')
      pill?.style.removeProperty('--pill-sy')
    }
  }, [])

  // One frame of the liquid shape. Runs only while dragging; writes two
  // variables on the pill (no React state, so no re-render).
  function tick(now: number): void {
    const state = drag.current
    if (!state || !state.dragging || !state.pill) {
      frameId.current = null
      return
    }
    frameId.current = requestAnimationFrame(tick)

    if (state.lastTime === null) {
      // First frame: only remember where we are (no speed spike).
      state.lastTime = now
      state.lastPos = state.pos
      return
    }
    const rawDt = now - state.lastTime
    if (rawDt <= 0) return
    const dt = Math.min(rawDt, MAX_FRAME_MS)
    state.lastTime = now

    // Speed: pos is in tab units; x geo.step converts to px, / dt to px/ms.
    const instantSpeed = ((state.pos - state.lastPos) * state.geo.step) / dt
    state.lastPos = state.pos
    state.speed += (instantSpeed - state.speed) * smoothing(SPEED_SMOOTHING, dt)
    state.lift += (1 - state.lift) * smoothing(LIFT_SMOOTHING, dt)

    const frac = state.pos - Math.round(state.pos) // -0.5 .. 0.5
    const pinch = (1 - Math.cos(2 * Math.PI * frac)) / 2 // 0 over a tab, 1 midway
    const squeeze = Math.min(MAX_SQUEEZE, Math.abs(state.speed) * SQUEEZE_PER_SPEED)
    const sx = (1 - GRAB_THIN * state.lift) * (1 - PINCH * pinch) * (1 - squeeze)
    const sy = (1 + LIFT_Y * state.lift) * (1 + FATTEN * squeeze)
    state.pill.style.setProperty('--pill-sx', sx.toFixed(4))
    state.pill.style.setProperty('--pill-sy', sy.toFixed(4))
  }

  function startMorph(nav: HTMLElement, state: DragState): void {
    if (prefersReducedMotion()) return
    state.pill = nav.querySelector<HTMLElement>('.tab-pill')
    if (!state.pill || frameId.current !== null) return
    frameId.current = requestAnimationFrame(tick)
  }

  function stopMorph(state: DragState): void {
    if (frameId.current !== null) {
      cancelAnimationFrame(frameId.current)
      frameId.current = null
    }
    state.pill?.style.removeProperty('--pill-sx')
    state.pill?.style.removeProperty('--pill-sy')
  }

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
    // Shape back to 1 in the same frame as the index: the 0.4s transform
    // transition animates position and shape back together.
    stopMorph(state)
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
      pill: null,
      lastPos: activeIndex,
      lastTime: null,
      speed: 0,
      lift: 0,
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
      startMorph(nav, state)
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
