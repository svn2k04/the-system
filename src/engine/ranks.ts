// The Hunter rank ladder ORDER, lowest first. Pure data and helpers:
// no React, no database.
//
// Display names and colours live only in src/data/rankThemes.ts
// (RANK_THEMES). Rename a tier there, never here: these ids are internal.

export const RANK_LADDER = ['E', 'D', 'C', 'B', 'A', 'S', 'NATIONAL', 'MONARCH'] as const

export type RankId = (typeof RANK_LADDER)[number]

// Position on the ladder: E = 0 ... MONARCH = 7.
export function rankIndex(rank: RankId): number {
  return RANK_LADDER.indexOf(rank)
}

// The lowest of the given ranks (the one that holds the others back).
// With no ranks given, returns E.
export function lowestRank(...ranks: RankId[]): RankId {
  let lowest: RankId = RANK_LADDER[RANK_LADDER.length - 1]
  if (ranks.length === 0) {
    return RANK_LADDER[0]
  }
  for (const rank of ranks) {
    if (rankIndex(rank) < rankIndex(lowest)) {
      lowest = rank
    }
  }
  return lowest
}
