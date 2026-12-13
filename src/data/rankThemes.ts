// The Hunter rank ladder and each rank's colour theme: one royal ladder from
// the System's cold blue (E) through violet and crimson to an intense royal
// red with a gold trim (NATIONAL, MONARCH). Colours are original choices.
//
// Tier names live ONLY in this list: rename a tier by changing its `name`.
// Retune the look here only; src/theme/rankTheme.ts turns these values into
// CSS variables:
//   accent     main colour (hex). Text use: at least 4.5 : 1 contrast on both
//              the page (#02040a) and panel (#070d1a) backgrounds.
//   glowAlpha  strength of every glow (accent at this opacity). E = 0.45.
//   aura       optional second, wider glow on a few key elements
//              (alpha and blur in px). null = no extra layer.
//   trim       optional second colour (gold) for a few details. Never used
//              for body text. null = use the accent at the normal 0.35 line
//              opacity. Fields:
//                color        hex; also the STATUS rank label colour
//                line         opacity of the STATUS XP bar frame
//                (the header's title corner marks also use this colour)
//                corner       opacity of the panel corner-cut lines (2px)
//                double       true = a second, 1px corner line inside it
//                panelBorder  opacity of gold panel borders (null = accent)
//                tabEdge      opacity of a gold ring on the active tab
//                             (null = accent)
//                goldGlow     extra gold glow layer on the header title,
//                             level and rank label (null = none)
// Soft tone (50 %) and borders (35 %) are calculated from the accent.
// The top ranks are red, like the error colour: errors are therefore also
// marked by shape (a left bar and a "!"; see index.css), not colour alone.
//
// The real rank still comes from engine/progression.ts (currently E to A).
// S, NATIONAL and MONARCH exist here so they can be previewed in Developer Mode.
//
// The ladder ORDER and the RankId type live in src/engine/ranks.ts.
// RankId is re-exported here so existing imports keep working.

import type { RankId } from '../engine/ranks'

export type { RankId }

export interface RankAura {
  alpha: number
  blur: number // px
}

export interface RankTrim {
  color: string // hex
  line: number
  corner: number
  double: boolean
  panelBorder: number | null
  tabEdge: number | null
  goldGlow: RankAura | null
}

export interface RankTheme {
  id: RankId
  name: string // display name
  accent: string // main colour (hex)
  glowAlpha: number
  aura: RankAura | null
  trim: RankTrim | null
}

export const RANK_THEMES: readonly RankTheme[] = [
  // electric blue (the original look, unchanged)
  { id: 'E', name: 'E', accent: '#2e9bff', glowAlpha: 0.45, aura: null, trim: null },
  // cobalt
  { id: 'D', name: 'D', accent: '#4d82ff', glowAlpha: 0.48, aura: null, trim: null },
  // indigo
  {
    id: 'C',
    name: 'C',
    accent: '#6b6bff',
    glowAlpha: 0.5,
    aura: { alpha: 0.12, blur: 22 },
    trim: null,
  },
  // blue-violet
  {
    id: 'B',
    name: 'B',
    accent: '#8470ff',
    glowAlpha: 0.52,
    aura: { alpha: 0.15, blur: 24 },
    trim: null,
  },
  // violet (bluer than S, deeper than B)
  {
    id: 'A',
    name: 'A',
    accent: '#9a55ff',
    glowAlpha: 0.55,
    aura: { alpha: 0.18, blur: 26 },
    trim: null,
  },
  // deep crimson (purple undertone)
  {
    id: 'S',
    name: 'S',
    accent: '#e6337a',
    glowAlpha: 0.58,
    aura: { alpha: 0.22, blur: 28 },
    trim: null,
  },
  // deep crimson, a small amount of gold
  {
    id: 'NATIONAL',
    name: 'NATIONAL',
    accent: '#f0284a',
    glowAlpha: 0.58,
    aura: { alpha: 0.24, blur: 30 },
    trim: {
      color: '#e8c15a',
      line: 0.45,
      corner: 0.8,
      double: false,
      panelBorder: null,
      tabEdge: null,
      goldGlow: null,
    },
  },
  // hot royal red, strongest glow, full gold: clearly the top tier
  {
    id: 'MONARCH',
    name: 'MONARCH',
    accent: '#ff4530',
    glowAlpha: 0.75,
    aura: { alpha: 0.42, blur: 40 },
    trim: {
      color: '#ffd86b',
      line: 0.9,
      corner: 1,
      double: true,
      panelBorder: 0.4,
      tabEdge: 0.7,
      goldGlow: { alpha: 0.3, blur: 48 },
    },
  },
]

const THEMES_BY_ID = new Map<RankId, RankTheme>(RANK_THEMES.map((theme) => [theme.id, theme]))

// Unknown ids fall back to rank E, so the app never loses its colours.
export function getRankTheme(id: RankId): RankTheme {
  return THEMES_BY_ID.get(id) ?? RANK_THEMES[0]
}
