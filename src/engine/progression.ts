// PROVISIONAL progression rules. Numbers are placeholders to be tuned.
// XP is only ever read here. Nothing in this file deducts XP.

export const MAX_LEVEL = 100
const XP_FACTOR = 100

export type HunterRank = 'E' | 'D' | 'C' | 'B' | 'A'

export interface LevelProgress {
  level: number
  xpIntoLevel: number
  xpForNext: number | null // null at max level
  fraction: number // 0 to 1, for the XP bar
}

// Total XP needed to reach a given level.
export function xpRequiredForLevel(level: number): number {
  const l = Math.min(Math.max(Math.floor(level), 1), MAX_LEVEL)
  return XP_FACTOR * (l - 1) * (l - 1)
}

export function getLevelProgress(totalXp: number): LevelProgress {
  const xp = Number.isFinite(totalXp) && totalXp > 0 ? Math.floor(totalXp) : 0

  let level = Math.min(Math.floor(Math.sqrt(xp / XP_FACTOR)) + 1, MAX_LEVEL)
  // Guard against rounding errors from the square root.
  while (level < MAX_LEVEL && xp >= xpRequiredForLevel(level + 1)) {
    level += 1
  }
  while (level > 1 && xp < xpRequiredForLevel(level)) {
    level -= 1
  }

  const start = xpRequiredForLevel(level)
  const xpIntoLevel = xp - start

  if (level >= MAX_LEVEL) {
    return { level, xpIntoLevel, xpForNext: null, fraction: 1 }
  }

  const xpForNext = xpRequiredForLevel(level + 1) - start
  return { level, xpIntoLevel, xpForNext, fraction: xpIntoLevel / xpForNext }
}

// Provisional ladder. The top rank (S) is intentionally absent:
// it will require physical milestones, not XP alone.
export function getHunterRank(level: number): HunterRank {
  if (level >= 60) return 'A'
  if (level >= 40) return 'B'
  if (level >= 25) return 'C'
  if (level >= 10) return 'D'
  return 'E'
}