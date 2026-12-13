// Hunter stats for the STATUS hexagon. PURE: no React, no database, no writes.
//
// PROVISIONAL GAME DESIGN (like the XP rules): these formulas and constants
// are a first proposal and may be tuned. Tune them here only, and record every
// change in the project docs (PROJECT_STATE.md, progression design).
//
// Nothing decays: END and DIS follow lifetime totals, STR follows the strength
// summary. Locked stats have no data yet: their value is 0 and they are shown
// as locked, never as an invented number.

export const STAT_MAX = 100
export const END_FULL_MINUTES = 6000 // 100 hours of cardio = 100
export const DIS_FULL_DAYS = 730 // 730 days with a logged set = 100
const MAX_PILLAR_RATING = 7 // MONARCH

export type StatId = 'str' | 'end' | 'dis' | 'vit' | 'foc' | 'wis'

export interface StatValue {
  id: StatId
  short: string
  name: string
  value: number // 0 to 100, whole number
  locked: boolean
}

export interface PillarRatings {
  push: number
  pull: number
  legs: number
}

export interface StatsInput {
  pillars: PillarRatings | null // null = no strength summary yet (counts as 0)
  cardioMinutes: number // lifetime minutes of all cardio sets
  trainingDays: number // distinct days with a logged set (award ledger)
}

export interface StatInfo {
  short: string
  name: string
  explain: string // one plain line: what raises it, or what unlocks it
  locked: boolean // no data source yet
}

// THE single source for every stat's names, explanation and locked flag.
export const STAT_INFO: Readonly<Record<StatId, StatInfo>> = {
  str: { short: 'STR', name: 'Strength', explain: 'Average of your push, pull and legs ratings', locked: false },
  end: { short: 'END', name: 'Endurance', explain: 'Total cardio minutes', locked: false },
  dis: { short: 'DIS', name: 'Discipline', explain: 'Days you showed up', locked: false },
  vit: { short: 'VIT', name: 'Vitality', explain: 'Unlocks with the sleep log (batch 4)', locked: true },
  foc: { short: 'FOC', name: 'Focus', explain: 'Unlocks with meditation and mood (batch 4)', locked: true },
  wis: { short: 'WIS', name: 'Wisdom', explain: 'Unlocks with study (v2)', locked: true },
}

// Clockwise from the top. The three locked stats sit together (bottom-left).
const ORDER: readonly StatId[] = ['str', 'end', 'dis', 'vit', 'foc', 'wis']

export const STAT_ORDER: readonly { id: StatId; short: string; name: string }[] = ORDER.map((id) => ({
  id,
  short: STAT_INFO[id].short,
  name: STAT_INFO[id].name,
}))

const LOCKED: ReadonlySet<StatId> = new Set<StatId>(ORDER.filter((id) => STAT_INFO[id].locked))

// True for stats with no data source yet (shown dim, never with a number).
export function isLockedStat(id: StatId): boolean {
  return LOCKED.has(id)
}

// Positive finite number, else 0 (negative, NaN and Infinity never count).
function finite(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0
}

// A fraction 0..1 as a whole 0..100, rounded DOWN: never shows more than earned.
function floorPct(fraction: number): number {
  const f = Math.min(Math.max(Number.isFinite(fraction) ? fraction : 0, 0), 1)
  return Math.floor(f * STAT_MAX + 1e-9)
}

// STR: the average of the PUSH, PULL and LEGS pillar ratings (0 to 7 each,
// unproven = 0) as a share of 7.
export function strengthStat(pillars: PillarRatings | null): number {
  if (pillars === null) {
    return 0
  }
  const rating = (value: number) => Math.min(finite(value), MAX_PILLAR_RATING)
  return floorPct(
    (rating(pillars.push) + rating(pillars.pull) + rating(pillars.legs)) / 3 / MAX_PILLAR_RATING,
  )
}

// END: square-root curve over lifetime cardio minutes, 100 at END_FULL_MINUTES.
export function enduranceStat(minutes: number): number {
  return floorPct(Math.sqrt(Math.min(finite(minutes), END_FULL_MINUTES) / END_FULL_MINUTES))
}

// DIS: square-root curve over distinct days with a logged set, 100 at DIS_FULL_DAYS.
export function disciplineStat(days: number): number {
  return floorPct(Math.sqrt(Math.min(finite(days), DIS_FULL_DAYS) / DIS_FULL_DAYS))
}

// Lifetime cardio minutes: only cardio sets have minutes (logRules).
export function sumCardioMinutes(sets: readonly { minutes?: number | null }[]): number {
  return sets.reduce((sum, set) => sum + (typeof set.minutes === 'number' ? finite(set.minutes) : 0), 0)
}

export function computeStats(input: StatsInput): StatValue[] {
  const values: Record<StatId, number> = {
    str: strengthStat(input.pillars),
    end: enduranceStat(input.cardioMinutes),
    dis: disciplineStat(input.trainingDays),
    vit: 0,
    foc: 0,
    wis: 0,
  }
  return STAT_ORDER.map((stat) => ({ ...stat, value: values[stat.id], locked: LOCKED.has(stat.id) }))
}

// Screen reader text, e.g. "Stats: Strength 16 of 100, ...; Vitality locked, ...".
export function statsLabel(stats: readonly StatValue[]): string {
  const open = stats.filter((s) => !s.locked).map((s) => `${s.name} ${s.value} of ${STAT_MAX}`)
  const locked = stats.filter((s) => s.locked).map((s) => `${s.name} locked`)
  return `Stats: ${open.join(', ')}${locked.length > 0 ? '; ' + locked.join(', ') : ''}`
}

// One stat's value for the STATS list: "16/100", or "LOCKED" (never a number).
export function statValueText(stat: StatValue): string {
  return stat.locked ? 'LOCKED' : `${stat.value}/${STAT_MAX}`
}

// Closed STATS section summary, unlocked stats only: "STR 16 · END 31 · DIS 20".
export function statsSummary(stats: readonly StatValue[]): string {
  return stats
    .filter((s) => !s.locked)
    .map((s) => `${s.short} ${s.value}`)
    .join(' · ')
}
