import { create } from 'zustand'
import { getRankTheme, type RankId } from '../data/rankThemes'

// Applies a rank's colours by setting CSS variables on <html>.
// Only colour variables are set: no transform, filter or similar property is
// ever touched, so the fixed dock's positioning is unaffected.

function hexToRgb(hex: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!match) return '46, 155, 255' // rank E blue as a safe fallback
  const n = parseInt(match[1], 16)
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`
}

// Dev slider colours (Developer Mode only).
// Ranks with a trim: gold handle on the normal accent-soft -> accent fill.
// Other ranks: handle = the bright accent; fill = deeper shades of the accent,
// darkest next to the handle so the handle stands out where they meet.
const FILL_FAR = 0.45 // share of the page colour in the fill's left end
const FILL_NEAR = 0.55 // share of the page colour next to the handle
const PAGE_BG = '#02040a'

function hexChannels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function mixHex(hex: string, toward: string, amount: number): string {
  const a = hexChannels(hex)
  const b = hexChannels(toward)
  return (
    '#' +
    a
      .map((c, i) => Math.round(c * (1 - amount) + b[i] * amount))
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  )
}

interface SliderColours {
  handle: string
  fillFrom: string
  fillTo: string
}

function sliderColours(accent: string, rgb: string, trimColor: string | undefined): SliderColours {
  if (trimColor) {
    return { handle: trimColor, fillFrom: `rgba(${rgb}, 0.5)`, fillTo: accent }
  }
  return {
    handle: accent,
    fillFrom: mixHex(accent, PAGE_BG, FILL_FAR),
    fillTo: mixHex(accent, PAGE_BG, FILL_NEAR),
  }
}

// A thin trim line just inside a panel's 16px diagonal corner cut. Used as two
// background layers (top right, bottom left); see .panel in App.css.
// `double` adds a second, 1px line a little further inside.
function cornerLine(direction: string, color: string, double: boolean): string {
  const first = `transparent 50%, ${color} 50%, ${color} calc(50% + 2px), transparent calc(50% + 2px)`
  const second = double
    ? `, transparent calc(50% + 4px), ${color} calc(50% + 4px), ${color} calc(50% + 5px), transparent calc(50% + 5px)`
    : ''
  return `linear-gradient(${direction}, ${first}${second})`
}

// Sets a CSS variable, or removes it so the CSS fallback applies.
function setOrRemove(style: CSSStyleDeclaration, name: string, value: string | null): void {
  if (value === null) style.removeProperty(name)
  else style.setProperty(name, value)
}

export function applyRankTheme(id: RankId): void {
  const theme = getRankTheme(id)
  const style = document.documentElement.style
  const rgb = hexToRgb(theme.accent)
  const trim = theme.trim?.color ?? theme.accent
  const trimRgb = hexToRgb(trim)
  // Without a trim, lines keep the normal border opacity (0.35).
  const trimLineAlpha = theme.trim?.line ?? 0.35

  style.setProperty('--accent', theme.accent)
  style.setProperty('--accent-rgb', rgb)
  style.setProperty('--accent-soft', `rgba(${rgb}, 0.5)`)
  style.setProperty('--accent-glow', `rgba(${rgb}, ${theme.glowAlpha})`)
  style.setProperty('--border', `rgba(${rgb}, 0.35)`)
  style.setProperty('--trim', trim)
  style.setProperty('--trim-rgb', trimRgb)
  style.setProperty('--trim-line-alpha', String(trimLineAlpha))

  // Dev slider colours: always set for every rank, so they are never stale.
  const slider = sliderColours(theme.accent, rgb, theme.trim?.color)
  style.setProperty('--slider-handle', slider.handle)
  style.setProperty('--slider-handle-glow', `rgba(${hexToRgb(slider.handle)}, 0.55)`)
  style.setProperty('--slider-fill-from', slider.fillFrom)
  style.setProperty('--slider-fill-to', slider.fillTo)

  // Extra glow layers: they start with a comma because they are appended to
  // an existing shadow. Removed (not set to transparent) for ranks without
  // them, so the CSS fallback adds nothing at all.
  const auraLayer = theme.aura
    ? `, 0 0 ${theme.aura.blur}px rgba(${rgb}, ${theme.aura.alpha})`
    : ''
  const goldGlow = theme.trim?.goldGlow
  const goldLayer = goldGlow
    ? `, 0 0 ${goldGlow.blur}px rgba(${trimRgb}, ${goldGlow.alpha})`
    : ''
  setOrRemove(style, '--aura-text', auraLayer + goldLayer || null)
  setOrRemove(style, '--aura-box', auraLayer || null)

  // Gold details only for ranks with a trim colour.
  const t = theme.trim
  if (t) {
    const line = `rgba(${trimRgb}, ${t.corner})`
    style.setProperty(
      '--panel-corners',
      `${cornerLine('to bottom left', line, t.double)}, ${cornerLine('to top right', line, t.double)}`,
    )
  } else {
    style.removeProperty('--panel-corners')
  }
  setOrRemove(
    style,
    '--panel-border',
    t?.panelBorder != null ? `rgba(${trimRgb}, ${t.panelBorder})` : null,
  )
  setOrRemove(style, '--tab-edge', t?.tabEdge != null ? `rgba(${trimRgb}, ${t.tabEdge})` : null)
}

// Developer Mode preview only. Kept in memory: never written to IndexedDB or
// localStorage, and a reload always returns to the real rank.
// previewXp shows simulated XP in the header (level and XP line).
interface RankPreviewState {
  previewRank: RankId | null
  previewXp: number | null
  setPreview: (id: RankId) => void
  setPreviewXp: (xp: number) => void
  clearPreview: () => void
}

export const useRankPreview = create<RankPreviewState>()((set) => ({
  previewRank: null,
  previewXp: null,
  setPreview: (id) => set({ previewRank: id }),
  setPreviewXp: (xp) => set({ previewXp: xp }),
  clearPreview: () => set({ previewRank: null, previewXp: null }),
}))
