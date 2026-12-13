// Hidden viewport diagnostics, a developer aid for the iPhone dock bug.
//
// Turned on and off by tapping the version line in MORE 5 times within
// 3 seconds. The only thing ever stored is the on/off flag in localStorage.
// When the flag is off this module does nothing: no listeners, no elements.
//
// main.tsx imports this file FIRST, so the 'start' sample is taken before
// React or the app has loaded.

const FLAG_KEY = 'the-system-debug'
const RING_SIZE = 8
const DOCK_WAIT_MS = 10_000
const DOCK_GAP_PX = 12 // must match the 12px in .tab-bar's bottom (App.css)

export interface ViewportSample {
  event: string
  count: number
  timeMs: number
  innerHeight: number
  vvHeight: number | null
  vvOffsetTop: number | null
  clientHeight: number
  screenHeight: number
  safeTop: number
  safeBottom: number
  dockBottom: number | null
  verdict: string
}

export interface ViewportDebugState {
  first: ViewportSample
  dockFirst: ViewportSample | null
  recent: ViewportSample[] // newest first
}

let state: ViewportDebugState | null = null
const subscribers = new Set<() => void>()
let probeTop: HTMLElement | null = null
let probeBottom: HTMLElement | null = null
let cleanup: (() => void) | null = null

function readFlag(): boolean {
  try {
    return localStorage.getItem(FLAG_KEY) === '1'
  } catch {
    return false
  }
}

function writeFlag(on: boolean): void {
  try {
    if (on) localStorage.setItem(FLAG_KEY, '1')
    else localStorage.removeItem(FLAG_KEY)
  } catch {
    // Storage unavailable: the readout simply won't survive a relaunch.
  }
}

function notify(): void {
  for (const callback of subscribers) callback()
}

// A hidden, zero-sized element whose padding is the real safe-area inset.
function makeProbe(side: 'top' | 'bottom'): HTMLElement {
  const el = document.createElement('div')
  el.setAttribute('aria-hidden', 'true')
  el.style.cssText =
    'position:absolute;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
    (side === 'top'
      ? 'padding-top:env(safe-area-inset-top);'
      : 'padding-bottom:env(safe-area-inset-bottom);')
  document.body.appendChild(el)
  return el
}

function round(n: number): number {
  return Math.round(n * 10) / 10
}

function px(value: string): number {
  const n = parseFloat(value)
  return Number.isFinite(n) ? round(n) : 0
}

function sample(event: string): ViewportSample {
  const vv = window.visualViewport
  const safeTop = probeTop ? px(getComputedStyle(probeTop).paddingTop) : 0
  const safeBottom = probeBottom ? px(getComputedStyle(probeBottom).paddingBottom) : 0
  const dock = document.querySelector('.tab-bar')
  const dockBottom = dock ? round(dock.getBoundingClientRect().bottom) : null

  let verdict = 'no dock yet'
  if (dockBottom !== null) {
    const diff = dockBottom - (window.innerHeight - DOCK_GAP_PX - safeBottom)
    verdict =
      Math.abs(diff) <= 1
        ? 'OK'
        : `OFF by ${Math.round(diff)} (${diff < 0 ? 'too high' : 'too low'})`
  }

  return {
    event,
    count: 1,
    timeMs: Math.round(performance.now()),
    innerHeight: window.innerHeight,
    vvHeight: vv ? round(vv.height) : null,
    vvOffsetTop: vv ? round(vv.offsetTop) : null,
    clientHeight: document.documentElement.clientHeight,
    screenHeight: window.screen.height,
    safeTop,
    safeBottom,
    dockBottom,
    verdict,
  }
}

// Repeated events of the same kind (scrolling fires many) update the newest
// line with a count, so the launch events are not pushed out of the list.
function record(event: string): void {
  if (!state) return
  const next = sample(event)
  const [latest, ...older] = state.recent
  const recent =
    latest && latest.event === event
      ? [{ ...next, count: latest.count + 1 }, ...older]
      : [next, ...state.recent].slice(0, RING_SIZE)
  state = { ...state, recent }
  notify()
}

function start(firstEvent: string): void {
  if (state) return
  probeTop = makeProbe('top')
  probeBottom = makeProbe('bottom')
  state = { first: sample(firstEvent), dockFirst: null, recent: [] }

  // The dock appears only after the profile has loaded. Check every frame
  // (up to 10 s) and record its very first position, before any scroll.
  const waitStart = performance.now()
  let frame = 0
  const waitForDock = () => {
    if (!state) return
    if (document.querySelector('.tab-bar')) {
      state = { ...state, dockFirst: sample('dock-first') }
      notify()
      return
    }
    if (performance.now() - waitStart < DOCK_WAIT_MS) {
      frame = requestAnimationFrame(waitForDock)
    }
  }
  frame = requestAnimationFrame(waitForDock)

  const removers: (() => void)[] = []
  const listen = (target: EventTarget, type: string, label: (() => string) | string) => {
    const handler = () => record(typeof label === 'string' ? label : label())
    target.addEventListener(type, handler, { passive: true })
    removers.push(() => target.removeEventListener(type, handler))
  }
  listen(window, 'resize', 'resize')
  listen(window, 'scroll', 'scroll')
  listen(window, 'pageshow', 'pageshow')
  listen(window, 'orientationchange', 'orientationchange')
  listen(document, 'visibilitychange', () => `visibility:${document.visibilityState}`)
  const vv = window.visualViewport
  if (vv) {
    listen(vv, 'resize', 'vv-resize')
    listen(vv, 'scroll', 'vv-scroll')
  }

  cleanup = () => {
    cancelAnimationFrame(frame)
    for (const remove of removers) remove()
  }
  notify()
}

function stop(): void {
  cleanup?.()
  cleanup = null
  probeTop?.remove()
  probeBottom?.remove()
  probeTop = null
  probeBottom = null
  state = null
  notify()
}

export function subscribeViewportDebug(callback: () => void): () => void {
  subscribers.add(callback)
  return () => {
    subscribers.delete(callback)
  }
}

export function getViewportDebugState(): ViewportDebugState | null {
  return state
}

// Called by the 5-tap gesture. Returns true when the readout is now on.
export function toggleViewportDebug(): boolean {
  if (state) {
    writeFlag(false)
    stop()
    return false
  }
  writeFlag(true)
  start('enabled')
  return true
}

// At app start: only if the flag is on.
if (readFlag()) {
  start('start')
}
