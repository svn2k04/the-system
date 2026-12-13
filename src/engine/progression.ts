// Level and rank rules. PURE functions: no React, no database.
// XP is only ever read here. Nothing in this file deducts XP.
// Level and rank are calculated from raw XP every time, never stored.
// Numbers are provisional and may be tuned.

import { RANK_LADDER, lowestRank } from './ranks'
import type { RankId } from './ranks'

export const MAX_LEVEL = 200

// Total XP for level L = XP_FACTOR x (L - 1)^2.
// ONLY EVER EASE THIS CURVE. A lower factor never lowers anyone's level
// (the same XP then reaches the same level or higher). A higher factor WOULD
// lower levels for XP already earned, which feels like losing progress.
export const XP_FACTOR = 7

export interface LevelProgress {
  level: number
  xpIntoLevel: number
  xpForNext: number | null // null at max level
  fraction: number // 0 to 1, for the XP bar
}

// Total XP needed to reach a given level (clamped to 1..MAX_LEVEL).
export function xpRequiredForLevel(level: number): number {
  const l = Number.isFinite(level) ? Math.min(Math.max(Math.floor(level), 1), MAX_LEVEL) : 1
  return XP_FACTOR * (l - 1) * (l - 1)
}

// Any whole number >= 0 gives a level from 1 to MAX_LEVEL. Negative, NaN or
// Infinity count as 0 XP (level 1), so a bad value can never crash the app.
// At MAX_LEVEL the bar is full; XP keeps adding up and is never lost.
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

// ---- Level to rank (the ONE table) ----
// Each rank starts at minLevel and lasts until the next rank's minLevel.
// E 1-9, D 10-29, C 30-59, B 60-99, A 100-139, S 140-169,
// NATIONAL 170-194, MONARCH 195-200.
export const LEVEL_RANKS: readonly { rank: RankId; minLevel: number }[] = [
  { rank: 'E', minLevel: 1 },
  { rank: 'D', minLevel: 10 },
  { rank: 'C', minLevel: 30 },
  { rank: 'B', minLevel: 60 },
  { rank: 'A', minLevel: 100 },
  { rank: 'S', minLevel: 140 },
  { rank: 'NATIONAL', minLevel: 170 },
  { rank: 'MONARCH', minLevel: 195 },
]

// The rank the LEVEL alone qualifies for. An invalid level gives E.
export function levelToRank(level: number): RankId {
  if (!Number.isFinite(level)) {
    return RANK_LADDER[0]
  }
  let rank: RankId = RANK_LADDER[0]
  for (const step of LEVEL_RANKS) {
    if (level >= step.minLevel) {
      rank = step.rank
    }
  }
  return rank
}

// ---- Combined Hunter rank ----

// Boss trials arrive in batch 3. Until then no trial can be cleared, so the
// real rank is held at E. Batch 3 replaces this with the highest trial cleared.
export const TRIAL_CEILING_THIS_BATCH: RankId = 'E'

export interface RankInput {
  level: number
  gateRank: RankId // what proven strength qualifies for (engine/strength.ts physicalGate)
  trialCeiling: RankId // the highest boss trial cleared
}

export type Requirement = 'level' | 'strength' | 'trial'

export interface RankRequirements {
  levelRank: RankId // what the level qualifies for
  gateRank: RankId // what strength qualifies for
  trialCeiling: RankId // what trials allow
  rank: RankId // the real rank: the lowest of the three
  heldBy: Requirement[] // the requirement(s) at that lowest rank
}

// What each requirement currently qualifies for, and which one holds the rank.
// For the STATUS explanation block.
export function rankRequirements(input: RankInput): RankRequirements {
  const levelRank = levelToRank(input.level)
  const rank = lowestRank(levelRank, input.gateRank, input.trialCeiling)
  const heldBy: Requirement[] = []
  if (levelRank === rank) heldBy.push('level')
  if (input.gateRank === rank) heldBy.push('strength')
  if (input.trialCeiling === rank) heldBy.push('trial')
  return { levelRank, gateRank: input.gateRank, trialCeiling: input.trialCeiling, rank, heldBy }
}

// The real Hunter rank: the LOWEST of level rank, strength gate and trial ceiling.
export function hunterRank(input: RankInput): RankId {
  return lowestRank(levelToRank(input.level), input.gateRank, input.trialCeiling)
}
